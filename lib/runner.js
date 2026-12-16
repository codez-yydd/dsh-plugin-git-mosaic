import { accessSync, constants as fsConstants } from 'node:fs'
import { spawn } from 'node:child_process'
import { delimiter, dirname, join } from 'node:path'
import { MosaicError } from './errors.js'

const MAX_STDERR_BYTES = 32 * 1024

const UNSAFE_INHERITED_GIT_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_EXTERNAL_DIFF',
  'GIT_DIFF_OPTS',
  'GIT_PAGER',
  'GIT_EDITOR',
  'GIT_SEQUENCE_EDITOR',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_ASKPASS',
  'SSH_ASKPASS',
  'GIT_PROXY_COMMAND',
  'GIT_ATTR_SOURCE',
  'GIT_QUARANTINE_PATH',
  'GIT_REFLOG_ACTION',
]

function isExecutable(path) {
  try {
    accessSync(path, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the host's Git executable once. The browser never supplies a binary
 * or command; it can only select actions from the service's fixed allowlist.
 */
export function findGitExecutable() {
  const executable = process.platform === 'win32' ? 'git.exe' : 'git'
  const candidates = []
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (directory) candidates.push(join(directory, executable))
  }
  if (process.platform === 'win32') {
    if (process.env.ProgramFiles) candidates.push(join(process.env.ProgramFiles, 'Git', 'cmd', 'git.exe'))
    if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe'))
  } else {
    candidates.push('/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git')
  }
  return candidates.find(isExecutable) ?? null
}

/** Build a child environment without repository-redirection or command hooks. */
export function buildGitEnvironment(workspaceRoot, { optionalLocks = false } = {}) {
  const env = { ...process.env }
  for (const key of UNSAFE_INHERITED_GIT_ENV) delete env[key]
  for (const key of Object.keys(env)) {
    if (/^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(key)) delete env[key]
  }
  env.LC_ALL = 'C'
  env.LANG = 'C'
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_PAGER = 'cat'
  env.PAGER = 'cat'
  // Git never walks past the registered workspace's parent looking for a repo.
  env.GIT_CEILING_DIRECTORIES = dirname(workspaceRoot)
  env.GIT_LITERAL_PATHSPECS = '1'
  env.GIT_OPTIONAL_LOCKS = optionalLocks ? '0' : '1'
  return env
}

function abortError() {
  return new MosaicError('ABORTED', 'The request was cancelled.', { status: 499 })
}

function timeoutError() {
  return new MosaicError('GIT_TIMEOUT', 'Git operation timed out and was terminated.', { status: 504 })
}

function outputLimitError() {
  return new MosaicError('OUTPUT_LIMIT', 'Git output exceeded the allowed size and was terminated.', { status: 413 })
}

function gitFailure(args, stderr, exitCode, signal) {
  const detail = stderr.trim().replace(/\s+/g, ' ').slice(0, 900)
  const suffix = detail ? `: ${detail}` : signal ? ` (signal ${signal})` : ` (exit ${exitCode})`
  return new MosaicError('GIT_FAILED', `Git ${args[0] ?? 'command'} failed${suffix}`, {
    status: 500,
    details: { command: args[0] ?? '', exitCode, signal: signal ?? null },
  })
}

/** Bounded FIFO semaphore shared by every Git child process in one Host instance. */
export class Semaphore {
  constructor(limit) {
    this.limit = Math.max(1, Math.floor(limit))
    this.active = 0
    this.queue = []
  }

  acquire({ deadline, signal } = {}) {
    if (signal?.aborted) return Promise.reject(abortError())
    if (deadline !== undefined && deadline <= Date.now()) return Promise.reject(timeoutError())
    if (this.active < this.limit) {
      this.active++
      return Promise.resolve(this.#makeRelease())
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, signal, deadline, timer: null, onAbort: null, settled: false }
      const settle = (fn, value) => {
        if (waiter.settled) return
        waiter.settled = true
        if (waiter.timer) clearTimeout(waiter.timer)
        if (waiter.signal && waiter.onAbort) waiter.signal.removeEventListener('abort', waiter.onAbort)
        const at = this.queue.indexOf(waiter)
        if (at >= 0) this.queue.splice(at, 1)
        fn(value)
      }
      waiter.onAbort = () => settle(reject, abortError())
      waiter.signal?.addEventListener('abort', waiter.onAbort, { once: true })
      if (deadline !== undefined) {
        waiter.timer = setTimeout(() => settle(reject, timeoutError()), Math.max(1, deadline - Date.now()))
      }
      // Grant immediately if a release won the race between the fast path and
      // pushing this waiter.
      if (this.active < this.limit) {
        waiter.settled = true
        if (waiter.timer) clearTimeout(waiter.timer)
        waiter.signal?.removeEventListener('abort', waiter.onAbort)
        this.active++
        resolve(this.#makeRelease())
      } else {
        this.queue.push(waiter)
      }
    })
  }

  #makeRelease() {
    let released = false
    return () => {
      if (released) return
      released = true
      this.active--
      while (this.queue.length > 0) {
        const waiter = this.queue.shift()
        if (waiter.settled) continue
        waiter.settled = true
        if (waiter.timer) clearTimeout(waiter.timer)
        if (waiter.signal && waiter.onAbort) waiter.signal.removeEventListener('abort', waiter.onAbort)
        if (waiter.signal?.aborted) {
          waiter.reject(abortError())
          continue
        }
        this.active++
        waiter.resolve(this.#makeRelease())
        break
      }
    }
  }
}

/**
 * Run one fixed Git command without a shell. Pathspecs are literal and the
 * working directory/repository is always host-selected.
 */
export async function runGit({
  gitPath,
  repoPath,
  workspaceRoot,
  args,
  semaphore,
  timeoutMs,
  maxOutputBytes,
  signal,
  input,
  gitDir = undefined,
  readOnly = false,
  optionalLocks = false,
  allowedExitCodes = [0],
  env: envOverrides = undefined,
}) {
  if (!gitPath) {
    throw new MosaicError('GIT_UNAVAILABLE', 'Git executable was not found on this host.', { status: 503 })
  }
  const deadline = Date.now() + Math.max(1, timeoutMs)
  const release = await semaphore.acquire({ deadline, signal })
  try {
    return await new Promise((resolve, reject) => {
      let child
      try {
        // Read-only commands never consult a repository fsmonitor hook. Diff
        // commands add --no-ext-diff/--no-textconv at their call sites.
        const readOnlyArgs = readOnly ? ['-c', 'core.fsmonitor=false'] : []
        // Explicit Git dir/work tree keep a validated linked worktree pinned;
        // later edits to a `.git` file cannot redirect an in-flight command.
        const locationArgs = gitDir
          ? [`--git-dir=${gitDir}`, `--work-tree=${repoPath}`]
          : ['-C', repoPath]
        const childEnv = buildGitEnvironment(workspaceRoot, { optionalLocks })
        // Callers may only contribute fixed, Host-owned paths (currently the
        // temporary alternate index); never browser-supplied environment.
        if (envOverrides) Object.assign(childEnv, envOverrides)
        child = spawn(gitPath, ['--literal-pathspecs', ...locationArgs, ...readOnlyArgs, ...args], {
          cwd: repoPath,
          env: childEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          shell: false,
          // A dedicated process group lets timeout/cancel/output-limit kill
          // hook descendants too, instead of leaving them holding the pipes.
          detached: process.platform !== 'win32',
        })
      } catch (error) {
        reject(new MosaicError('GIT_UNAVAILABLE', 'Git could not be started.', { status: 503, cause: error }))
        return
      }

      const stdout = []
      const stderr = []
      let stdoutBytes = 0
      let stderrBytes = 0
      let settled = false
      let timer = null
      let terminationError = null

      const finish = (fn, value) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        fn(value)
      }
      const terminate = () => {
        try {
          if (process.platform !== 'win32' && child.pid) {
            process.kill(-child.pid, 'SIGKILL')
          } else {
            child.kill('SIGKILL')
          }
        } catch {
          try {
            child.kill('SIGKILL')
          } catch {
            // The process may already have exited.
          }
        }
      }
      const requestTermination = (error) => {
        if (terminationError || settled) return
        terminationError = error
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        terminate()
      }
      const onAbort = () => {
        requestTermination(abortError())
      }
      if (signal?.aborted) {
        requestTermination(abortError())
      } else {
        signal?.addEventListener('abort', onAbort, { once: true })
      }
      timer = setTimeout(() => {
        requestTermination(timeoutError())
      }, Math.max(1, deadline - Date.now()))

      child.stdout.on('data', (chunk) => {
        if (terminationError) return
        stdoutBytes += chunk.length
        if (stdoutBytes > maxOutputBytes) {
          requestTermination(outputLimitError())
          return
        }
        stdout.push(chunk)
      })
      child.stderr.on('data', (chunk) => {
        if (terminationError) return
        stderrBytes += chunk.length
        if (stderrBytes > MAX_STDERR_BYTES) {
          requestTermination(outputLimitError())
          return
        }
        stderr.push(chunk)
      })
      child.on('error', (error) => {
        // A termination-related error must not release the slot while the
        // process may still be alive; wait for its exit/close instead.
        if (terminationError) return
        finish(
          reject,
          new MosaicError(
            error.code === 'ENOENT' ? 'GIT_UNAVAILABLE' : 'GIT_FAILED',
            error.code === 'ENOENT' ? 'Git executable was not found on this host.' : 'Git could not be started.',
            { status: 503, cause: error },
          ),
        )
      })
      // A killed process is confirmed terminated at `exit`. Settling here (and
      // dropping its pipes) avoids hanging behind a descendant that escaped
      // the group, while the normal path still waits for `close` to flush all
      // stdout. The semaphore is released only after this rejection settles.
      child.on('exit', () => {
        if (!terminationError || settled) return
        child.stdout.destroy()
        child.stderr.destroy()
        child.stdin.destroy()
        finish(reject, terminationError)
      })
      child.on('close', (code, closeSignal) => {
        if (settled) return
        if (terminationError) {
          finish(reject, terminationError)
          return
        }
        if (allowedExitCodes.includes(code)) {
          finish(resolve, { stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr), exitCode: code })
        } else {
          finish(reject, gitFailure(args, Buffer.concat(stderr).toString('utf8'), code, closeSignal))
        }
      })
      child.stdin.on('error', () => {
        // EPIPE is reported by close with the real Git exit status.
      })
      if (input === undefined) child.stdin.end()
      else child.stdin.end(input)
    })
  } finally {
    release()
  }
}
