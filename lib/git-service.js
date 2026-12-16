import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { MosaicError, conflictError, notFoundError, validationError } from './errors.js'
import {
  parseCommitDetail,
  parseCommitLog,
  parseNameStatus,
  parsePorcelainV2,
  parseRefs,
} from './porcelain.js'
import { Semaphore, findGitExecutable, runGit } from './runner.js'

const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const MAX_COMMIT_MESSAGE = 10_000
const REF_FORMAT =
  '%(refname)%00%(refname:short)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)%00%(upstream:short)%00%(upstream:track)%00%(HEAD)%00%(symref)'
const COMMIT_DETAIL_FORMAT =
  '%H%x00%h%x00%P%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B'
const LOG_FORMAT = '%H%x00%h%x00%P%x00%an%x00%aI%x00%s'

export const LIMITS = Object.freeze({
  concurrency: 4,
  statusTimeoutMs: 8_000,
  diffTimeoutMs: 8_000,
  logTimeoutMs: 8_000,
  writeTimeoutMs: 30_000,
  statusMaxOutputBytes: 2 * 1024 * 1024,
  diffMaxBytes: 384 * 1024,
  untrackedMaxBytes: 256 * 1024,
  logMaxOutputBytes: 1024 * 1024,
  refsMaxOutputBytes: 512 * 1024,
  statusCacheMs: 750,
  logLimit: 80,
  maxRepositories: 100,
})

const IN_PROGRESS_MARKERS = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
  ['sequencer', 'sequencer'],
]

async function lstatOrNull(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw error
  }
}

async function exists(path) {
  return (await lstatOrNull(path)) !== null
}

async function readSmallHead(path, bytes = 4096) {
  const handle = await open(path, fsConstants.O_RDONLY)
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

function publicError(error) {
  if (error instanceof MosaicError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    }
  }
  return { code: 'INTERNAL', message: 'Internal error while reading repository data.' }
}

function sanitizeChangedFile(file) {
  return {
    key: file.key,
    path: file.path,
    oldPath: file.oldPath ?? null,
    status: file.status,
    score: file.score ?? '',
  }
}

function decodeUntrackedText(buffer) {
  if (buffer.subarray(0, 8192).includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return null
  }
}

function classifyDiffBuffer(buffer) {
  if (buffer.length === 0) return { kind: 'empty' }
  if (buffer.includes(0)) return { kind: 'binary' }
  const patch = buffer.toString('utf8')
  if (/^Binary files .* differ\s*$/m.test(patch) || /^GIT binary patch\s*$/m.test(patch)) {
    return { kind: 'binary' }
  }
  return { kind: 'text', patch }
}

function isCommitLookupFailure(error) {
  return (
    error instanceof MosaicError &&
    error.code === 'GIT_FAILED' &&
    /bad object|unknown revision|does not exist|bad revision|invalid object name|not a valid object|ambiguous argument/i.test(error.message)
  )
}

function relativeParts(path) {
  if (typeof path !== 'string' || path === '' || path.includes('\0') || isAbsolute(path)) return null
  if (process.platform === 'win32' && (path.includes('\\') || /^[A-Za-z]:/.test(path))) return null
  const parts = path.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part === '.git')) return null
  return parts
}

function stripTrailingNewline(text) {
  return text.replace(/\r?\n$/, '')
}

function samePath(left, right) {
  if (left === right) return true
  return process.platform === 'win32' && left.toLowerCase() === right.toLowerCase()
}

/**
 * Fingerprint exactly what the UI showed as staged: HEAD, every staged path,
 * its staged status/mode/blob id, and rename origin. Worktree edits do not
 * change it; staging or unstaging anything does.
 */
function stagedSnapshot(entries, headOid) {
  const rows = entries
    .filter((entry) => entry.kind === 'staged')
    .map((entry) =>
      [entry.status, entry.path, entry.oldPath ?? '', entry.indexMode ?? '', entry.indexOid ?? ''].join('\0'),
    )
    .sort()
  return createHash('sha256')
    .update(['v1', headOid ?? 'initial', ...rows].join('\0'))
    .digest('hex')
}

/**
 * Create the stateful Git Mosaic service. All repository paths come from the
 * Host's workspace registry; callers only supply opaque workspace/repository
 * ids and entry keys that must match freshly recomputed Git status.
 */
export function createGitMosaicService({
  workspaceRegistry,
  gitPath = findGitExecutable(),
  limits = {},
  onDebug = undefined,
} = {}) {
  if (!workspaceRegistry || typeof workspaceRegistry.get !== 'function') {
    throw new TypeError('createGitMosaicService requires workspaceRegistry.get()')
  }
  const config = { ...LIMITS, ...limits }
  const semaphore = new Semaphore(config.concurrency)
  const statusCache = new Map()
  const activeWrites = new Set()

  function debug(event) {
    try {
      onDebug?.(event)
    } catch {
      // Logging must never break Git operations.
    }
  }

  function rememberStatus(key, view) {
    if (statusCache.size > 1500) {
      const now = Date.now()
      for (const [cacheKey, cached] of statusCache) {
        if (cached.expires <= now) statusCache.delete(cacheKey)
      }
      if (statusCache.size > 1500) statusCache.clear()
    }
    statusCache.set(key, { expires: Date.now() + config.statusCacheMs, view })
  }

  async function resolveWorkspace(workspaceId) {
    const workspace = workspaceRegistry.get(workspaceId)
    if (!workspace) throw notFoundError('The DSH workspace is not registered.', 'WORKSPACE_NOT_FOUND')
    if (typeof workspace.path !== 'string' || !isAbsolute(workspace.path)) {
      throw new MosaicError('WORKSPACE_INVALID', 'The registered workspace path is invalid.', { status: 409 })
    }
    let canonical
    try {
      canonical = await realpath(workspace.path)
    } catch {
      throw new MosaicError('WORKSPACE_UNAVAILABLE', 'The registered workspace directory is unavailable.', { status: 409 })
    }
    // The registry stores a canonical path at creation. A later symlink swap
    // at that exact name must not redirect Git to somewhere else.
    if (canonical !== workspace.path) {
      throw new MosaicError('WORKSPACE_CHANGED', 'The registered workspace path no longer resolves to itself.', { status: 409 })
    }
    const details = await stat(canonical).catch(() => null)
    if (!details?.isDirectory()) {
      throw new MosaicError('WORKSPACE_UNAVAILABLE', 'The registered workspace is not a directory.', { status: 409 })
    }
    return { id: String(workspace.id), title: String(workspace.title ?? basename(canonical)), path: canonical }
  }

  function repositoryMeta(workspace, relativePath, kind = 'child', name = undefined) {
    const id = createHash('sha256')
      .update(`${workspace.id}\0${relativePath}`)
      .digest('hex')
      .slice(0, 24)
    return {
      id,
      name: name ?? (relativePath === '.' ? basename(workspace.path) || workspace.path : relativePath),
      relativePath,
      path: relativePath === '.' ? workspace.path : join(workspace.path, relativePath),
      kind,
      validated: false,
      gitDir: null,
    }
  }

  /**
   * Discover the workspace root when it is itself a Git checkout, otherwise
   * only its immediate, real child directories that carry a `.git` entry.
   * No recursive scan and no symlink descent.
   */
  async function discoverWorkspace(workspace) {
    const rootDotGit = await lstatOrNull(join(workspace.path, '.git')).catch(() => null)
    if (rootDotGit) {
      return { repositories: [repositoryMeta(workspace, '.', 'root', basename(workspace.path) || workspace.path)], truncated: false }
    }
    let entries
    try {
      entries = await readdir(workspace.path, { withFileTypes: true })
    } catch {
      throw new MosaicError('WORKSPACE_UNAVAILABLE', 'The registered workspace directory could not be read.', { status: 409 })
    }
    const candidates = []
    for (const entry of entries) {
      if (entry.name === '.git' || !entry.isDirectory()) continue
      const childPath = join(workspace.path, entry.name)
      const child = await lstatOrNull(childPath).catch(() => null)
      if (!child?.isDirectory() || child.isSymbolicLink()) continue
      const childDotGit = await lstatOrNull(join(childPath, '.git')).catch(() => null)
      if (!childDotGit) continue
      candidates.push(repositoryMeta(workspace, entry.name, 'child', entry.name))
    }
    candidates.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return {
      repositories: candidates.slice(0, config.maxRepositories),
      truncated: candidates.length > config.maxRepositories,
    }
  }

  async function resolveRepoTarget(workspaceId, repoId) {
    const workspace = await resolveWorkspace(workspaceId)
    const discovery = await discoverWorkspace(workspace)
    const repo = discovery.repositories.find((candidate) => candidate.id === repoId)
    if (!repo) throw notFoundError('The repository is not part of this DSH workspace.', 'REPOSITORY_NOT_FOUND')
    return { workspace, repo: await validateRepository(workspace, repo), discovery }
  }

  async function run(workspace, repo, args, options) {
    return runGit({
      gitPath,
      repoPath: repo.path,
      workspaceRoot: workspace.path,
      gitDir: repo.gitDir ?? undefined,
      args,
      semaphore,
      ...options,
    })
  }

  function untrustedGitDir(cause = undefined) {
    return new MosaicError(
      'UNTRUSTED_GITDIR',
      'Repository uses a .git link that is not a verified linked worktree.',
      { status: 409, cause },
    )
  }

  /**
   * A `.git` directory is used directly (never via a symlink). A `.git` file
   * is only accepted when it is a normal linked-worktree pointer whose
   * worktree gitdir lives under `<commondir>/worktrees/<id>` and whose
   * `gitdir` backlink resolves to this exact worktree's `.git` file.
   * Submodule/nonstandard gitfile layouts are safely refused.
   */
  async function inspectDotGit(repoPath) {
    const dotGit = join(repoPath, '.git')
    const entry = await lstatOrNull(dotGit).catch(() => null)
    if (!entry || entry.isSymbolicLink()) throw untrustedGitDir()
    if (entry.isDirectory()) {
      return { gitDir: await realpath(dotGit), commonDir: await realpath(dotGit), linkedWorktree: false }
    }
    if (!entry.isFile()) throw untrustedGitDir()
    try {
      const text = await readSmallHead(dotGit, 4096)
      const match = /^gitdir: ([^\r\n]+)\r?\n?$/.exec(text)
      if (!match) throw untrustedGitDir()
      const gitDir = await realpath(resolve(repoPath, match[1]))
      if (!(await stat(gitDir)).isDirectory()) throw untrustedGitDir()

      const worktreesDir = dirname(gitDir)
      if (basename(worktreesDir) !== 'worktrees') throw untrustedGitDir()
      const commonRel = stripTrailingNewline(await readSmallHead(join(gitDir, 'commondir'), 4096))
      if (commonRel === '') throw untrustedGitDir()
      const commonDir = await realpath(resolve(gitDir, commonRel))
      if (!(await stat(commonDir)).isDirectory()) throw untrustedGitDir()
      const realWorktreesDir = await realpath(join(commonDir, 'worktrees'))
      if (!samePath(await realpath(worktreesDir), realWorktreesDir)) throw untrustedGitDir()
      if (!samePath(gitDir, join(realWorktreesDir, basename(gitDir)))) throw untrustedGitDir()

      const backlink = stripTrailingNewline(await readSmallHead(join(gitDir, 'gitdir'), 4096))
      if (backlink === '') throw untrustedGitDir()
      const backlinkReal = await realpath(resolve(gitDir, backlink))
      if (!samePath(backlinkReal, await realpath(dotGit))) throw untrustedGitDir()
      if (!(await exists(join(gitDir, 'HEAD')))) throw untrustedGitDir()
      return { gitDir, commonDir, linkedWorktree: true }
    } catch (error) {
      if (error instanceof MosaicError) throw error
      throw untrustedGitDir(error)
    }
  }

  async function validateRepository(workspace, repo) {
    if (repo.validated) return repo
    const canonicalRepo = await realpath(repo.path).catch(() => null)
    if (!canonicalRepo || !samePath(canonicalRepo, repo.path)) throw untrustedGitDir()
    const { gitDir, commonDir, linkedWorktree } = await inspectDotGit(repo.path)
    const target = { ...repo, gitDir, commonDir, linkedWorktree, validated: true }
    let stdout
    try {
      const result = await run(workspace, target, ['rev-parse', '--show-toplevel', '--absolute-git-dir'], {
        timeoutMs: config.statusTimeoutMs,
        maxOutputBytes: 4096,
        readOnly: true,
        optionalLocks: true,
        allowedExitCodes: [0],
      })
      stdout = result.stdout.toString('utf8')
    } catch (error) {
      if (error instanceof MosaicError && ['GIT_TIMEOUT', 'ABORTED', 'OUTPUT_LIMIT', 'GIT_UNAVAILABLE'].includes(error.code)) {
        throw error
      }
      throw new MosaicError('INVALID_REPOSITORY', 'Git did not accept this directory as a repository root.', {
        status: 409,
        cause: error,
      })
    }
    const lines = stdout.trim().split(/\r?\n/)
    if (lines.length !== 2) {
      throw new MosaicError('INVALID_REPOSITORY', 'Git did not return a repository root for this directory.', { status: 409 })
    }
    const [top, absoluteGitDir] = await Promise.all([
      realpath(lines[0]).catch(() => null),
      realpath(lines[1]).catch(() => null),
    ])
    if (!top || !absoluteGitDir || !samePath(top, repo.path) || !samePath(absoluteGitDir, gitDir)) {
      throw untrustedGitDir()
    }
    return target
  }

  function writeLockKey(repo) {
    // Same canonical working tree + Git dir + index means same write target,
    // even when registered through two different DSH workspaces.
    return createHash('sha256')
      .update([repo.path, repo.gitDir, join(repo.gitDir, 'index')].join('\0'))
      .digest('hex')
  }

  async function detectInProgress(gitDir) {
    const found = new Set()
    await Promise.all(
      IN_PROGRESS_MARKERS.map(async ([marker, label]) => {
        if (await exists(join(gitDir, marker))) {
          if (label === 'rebase' && marker === 'rebase-apply' && (await exists(join(gitDir, 'rebase-apply', 'applying')))) {
            found.add('am')
          } else {
            found.add(label)
          }
        }
      }),
    )
    return [...found].sort()
  }

  async function loadStatus(workspace, repo, { fresh = false, signal = undefined } = {}) {
    const cacheKey = `${workspace.id}\0${repo.id}`
    if (!fresh) {
      const cached = statusCache.get(cacheKey)
      if (cached && cached.expires > Date.now()) return { view: cached.view, entries: null }
    }
    const target = repo.validated ? repo : await validateRepository(workspace, repo)
    const started = Date.now()
    const { stdout } = await run(
      workspace,
      target,
      ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all'],
      {
        timeoutMs: config.statusTimeoutMs,
        maxOutputBytes: config.statusMaxOutputBytes,
        signal,
        readOnly: true,
        optionalLocks: true,
        allowedExitCodes: [0],
      },
    )
    const parsed = parsePorcelainV2(stdout)
    const inProgress = await detectInProgress(target.gitDir)
    const branch = parsed.branch
    const view = {
      id: target.id,
      name: target.name,
      relativePath: target.relativePath,
      status: {
        branch: {
          name: branch.name,
          detached: branch.detached,
          unborn: branch.unborn,
          oid: branch.oid,
          shortOid: branch.oid ? branch.oid.slice(0, 7) : null,
          upstream: branch.upstream,
          ahead: branch.ahead,
          behind: branch.behind,
        },
        entries: parsed.entries.map(({ kind, key, path, oldPath, status }) => ({
          kind,
          key,
          path,
          oldPath: oldPath ?? null,
          status,
        })),
        counts: parsed.counts,
        inProgress,
        stagedSnapshot: stagedSnapshot(parsed.entries, branch.oid),
      },
      error: null,
    }
    rememberStatus(cacheKey, view)
    debug({ event: 'status', repo: target.relativePath, ms: Date.now() - started })
    return { view, entries: parsed.entries }
  }

  async function loadStatusView(workspace, repo, options = {}) {
    const loaded = await loadStatus(workspace, repo, options)
    return loaded.view
  }

  async function scan(workspaceId, { fresh = false, signal = undefined } = {}) {
    const workspace = await resolveWorkspace(workspaceId)
    const discovery = await discoverWorkspace(workspace)
    const repositories = await Promise.all(
      discovery.repositories.map(async (repo) => {
        try {
          return await loadStatusView(workspace, repo, { fresh, signal })
        } catch (error) {
          if (error?.code === 'ABORTED') throw error
          debug({ event: 'status-error', repo: repo.relativePath, code: error?.code })
          return {
            id: repo.id,
            name: repo.name,
            relativePath: repo.relativePath,
            status: null,
            error: publicError(error),
          }
        }
      }),
    )
    return {
      workspace: { id: workspace.id, title: workspace.title },
      repositories,
      truncated: discovery.truncated,
    }
  }

  async function withWriteTarget(workspaceId, repoId, operation) {
    let target = await resolveRepoTarget(workspaceId, repoId)
    const key = writeLockKey(target.repo)
    if (activeWrites.has(key)) {
      throw conflictError('REPO_BUSY', 'Another write operation is already running in this repository.')
    }
    activeWrites.add(key)
    try {
      // Re-resolve after taking the per-repository lock: the directory or a
      // symlink could have changed while the first discovery was in flight.
      const confirmed = await resolveRepoTarget(workspaceId, repoId)
      if (writeLockKey(confirmed.repo) !== key) {
        throw conflictError('TARGET_CHANGED', 'The repository target changed while the write was being prepared. Refresh and try again.')
      }
      target = confirmed
      return await operation(target.workspace, target.repo)
    } finally {
      activeWrites.delete(key)
    }
  }

  async function afterWrite(workspace, repo, signal) {
    try {
      const status = await loadStatusView(workspace, repo, { fresh: true, signal })
      return { status }
    } catch (error) {
      return { status: null, refreshError: publicError(error) }
    }
  }

  function findEntry(loadedEntries, kind, key) {
    const entry = loadedEntries.find((candidate) => candidate.kind === kind && candidate.key === key)
    if (!entry) {
      throw conflictError('ENTRY_MISSING', 'This file is no longer in the requested group. Refresh and try again.')
    }
    return entry
  }

  async function stageFile(workspaceId, repoId, group, key, { signal = undefined } = {}) {
    if (!['unstaged', 'untracked', 'conflict'].includes(group)) {
      throw validationError('Only unstaged, untracked or conflicted files can be staged.')
    }
    return withWriteTarget(workspaceId, repoId, async (workspace, repo) => {
      const loaded = await loadStatus(workspace, repo, { fresh: true, signal })
      const entry = findEntry(loaded.entries, group, key)
      await run(workspace, repo, ['add', '-A', '--', ...entry.paths], {
        timeoutMs: config.writeTimeoutMs,
        maxOutputBytes: 64 * 1024,
        signal,
        optionalLocks: false,
      })
      return afterWrite(workspace, repo, signal)
    })
  }

  async function unstageFile(workspaceId, repoId, group, key, { signal = undefined } = {}) {
    if (group !== 'staged') throw validationError('Only staged files can be unstaged.')
    return withWriteTarget(workspaceId, repoId, async (workspace, repo) => {
      const loaded = await loadStatus(workspace, repo, { fresh: true, signal })
      const entry = findEntry(loaded.entries, group, key)
      await run(workspace, repo, ['reset', '-q', '--', ...entry.paths], {
        timeoutMs: config.writeTimeoutMs,
        maxOutputBytes: 64 * 1024,
        signal,
        optionalLocks: false,
      })
      return afterWrite(workspace, repo, signal)
    })
  }

  async function stageAll(workspaceId, repoId, { signal = undefined } = {}) {
    return withWriteTarget(workspaceId, repoId, async (workspace, repo) => {
      await run(workspace, repo, ['add', '-A', '--', '.'], {
        timeoutMs: config.writeTimeoutMs,
        maxOutputBytes: 128 * 1024,
        signal,
        optionalLocks: false,
      })
      return afterWrite(workspace, repo, signal)
    })
  }

  async function unstageAll(workspaceId, repoId, { signal = undefined } = {}) {
    return withWriteTarget(workspaceId, repoId, async (workspace, repo) => {
      await run(workspace, repo, ['reset', '-q', '--', '.'], {
        timeoutMs: config.writeTimeoutMs,
        maxOutputBytes: 128 * 1024,
        signal,
        optionalLocks: false,
      })
      return afterWrite(workspace, repo, signal)
    })
  }

  async function commit(workspaceId, repoId, message, expectedHead, expectedSnapshot, { signal = undefined } = {}) {
    if (typeof message !== 'string' || message.trim() === '') {
      throw validationError('Enter a commit message first.', 'MESSAGE_REQUIRED')
    }
    if (message.length > MAX_COMMIT_MESSAGE) {
      throw validationError(`Commit message exceeds ${MAX_COMMIT_MESSAGE} characters.`, 'MESSAGE_TOO_LONG')
    }
    if (message.includes('\0')) throw validationError('Commit message contains an invalid character.')
    if (expectedHead !== null && (typeof expectedHead !== 'string' || !OID.test(expectedHead))) {
      throw validationError('expectedHead must be a commit id or null for an unborn branch.')
    }
    if (typeof expectedSnapshot !== 'string' || !/^[0-9a-f]{64}$/.test(expectedSnapshot)) {
      throw validationError('expectedSnapshot must be the staged snapshot returned with the status.')
    }
    const normalizedMessage = message.replace(/\r\n?/g, '\n')
    return withWriteTarget(workspaceId, repoId, async (workspace, repo) => {
      const loaded = await loadStatus(workspace, repo, { fresh: true, signal })
      const { view, entries } = loaded
      const { branch, counts, inProgress } = view.status
      if (inProgress.length > 0) {
        throw conflictError(
          'WORKFLOW_IN_PROGRESS',
          `Commit is locked while this workflow is in progress: ${inProgress.join(', ')}. Finish or abort it in Git first.`,
          { operations: inProgress },
        )
      }
      if (counts.conflicts > 0) {
        throw conflictError('UNRESOLVED_CONFLICTS', 'Resolve all conflicted files before committing.', {
          conflicts: counts.conflicts,
        })
      }
      if (branch.oid !== expectedHead) {
        throw conflictError('STALE_HEAD', 'HEAD changed since the status was loaded. Refresh before committing.')
      }
      if (view.status.stagedSnapshot !== expectedSnapshot) {
        throw conflictError(
          'STALE_INDEX',
          'Staged changes changed since they were loaded. Refresh and confirm what will be committed.',
        )
      }
      if (entries.filter((entry) => entry.kind === 'staged').length === 0) {
        throw conflictError('NOTHING_STAGED', 'There are no staged changes to commit in this repository.')
      }
      await run(workspace, repo, ['commit', '--cleanup=verbatim', '-F', '-'], {
        timeoutMs: config.writeTimeoutMs,
        maxOutputBytes: 256 * 1024,
        signal,
        input: normalizedMessage,
        optionalLocks: false,
      })
      const after = await afterWrite(workspace, repo, signal)
      return {
        ...after,
        committed: {
          oid: after.status?.status?.branch?.oid ?? null,
          subject: normalizedMessage.trim().split('\n', 1)[0] ?? '',
        },
      }
    })
  }

  async function readUntrackedFile(workspace, repo, path, signal) {
    const parts = relativeParts(path)
    if (!parts) return { kind: 'unsupported' }
    let current = repo.path
    for (const part of parts.slice(0, -1)) {
      current = join(current, part)
      const info = await lstatOrNull(current).catch(() => null)
      if (!info) return { kind: 'unsupported' }
      if (info.isSymbolicLink()) return { kind: 'symlink' }
      if (!info.isDirectory()) return { kind: 'unsupported' }
    }
    const fullPath = join(current, parts.at(-1))
    const info = await lstatOrNull(fullPath).catch(() => null)
    if (!info) throw conflictError('ENTRY_MISSING', 'The file no longer exists. Refresh and try again.')
    if (info.isSymbolicLink()) return { kind: 'symlink' }
    if (!info.isFile()) return { kind: 'unsupported' }
    const resolved = resolve(fullPath)
    const rel = relative(repo.path, resolved)
    if (rel === '' || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) {
      return { kind: 'unsupported' }
    }
    let handle
    try {
      const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0)
      handle = await open(fullPath, flags)
      const opened = await handle.stat()
      if (!opened.isFile()) return { kind: 'unsupported' }
      if (opened.size > config.untrackedMaxBytes) return { kind: 'too-large' }
      const buffer = Buffer.alloc(Math.min(opened.size + 1, config.untrackedMaxBytes + 1))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      if (signal?.aborted) throw new MosaicError('ABORTED', 'The request was cancelled.', { status: 499 })
      if (bytesRead > config.untrackedMaxBytes) return { kind: 'too-large' }
      const data = buffer.subarray(0, bytesRead)
      if (data.length === 0) return { kind: 'empty' }
      const text = decodeUntrackedText(data)
      if (text === null) return { kind: 'binary' }
      return { kind: 'untracked-text', content: text }
    } catch (error) {
      if (error?.code === 'ELOOP' || error?.code === 'ENOENT') return { kind: 'symlink' }
      throw error
    } finally {
      await handle?.close().catch(() => {})
    }
  }

  async function diffForEntry(entry, workspace, repo, signal) {
    if (entry.kind === 'untracked') return readUntrackedFile(workspace, repo, entry.path, signal)
    const args =
      entry.kind === 'staged'
        ? ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', '-M', '-C', '--', ...entry.diffPaths]
        : ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', '-M', '-C', '--', ...entry.diffPaths]
    try {
      const { stdout } = await run(workspace, repo, args, {
        timeoutMs: config.diffTimeoutMs,
        maxOutputBytes: config.diffMaxBytes,
        signal,
        readOnly: true,
        optionalLocks: true,
        allowedExitCodes: [0],
      })
      return classifyDiffBuffer(stdout)
    } catch (error) {
      if (error?.code === 'OUTPUT_LIMIT') return { kind: 'too-large' }
      throw error
    }
  }

  async function diffEntry(workspaceId, repoId, group, key, { signal = undefined } = {}) {
    const { workspace, repo } = await resolveRepoTarget(workspaceId, repoId)
    const loaded = await loadStatus(workspace, repo, { fresh: true, signal })
    const entry = findEntry(loaded.entries, group, key)
    return diffForEntry(entry, workspace, repo, signal)
  }

  function assertOid(commit, code = 'INVALID_COMMIT') {
    if (typeof commit !== 'string' || !OID.test(commit)) {
      throw validationError('Commit must be a full hexadecimal commit id.', code)
    }
  }

  async function readRefs(workspace, repo, signal) {
    const { stdout } = await run(
      workspace,
      repo,
      ['for-each-ref', `--format=${REF_FORMAT}`, 'refs/heads', 'refs/remotes', 'refs/tags'],
      {
        timeoutMs: config.logTimeoutMs,
        maxOutputBytes: config.refsMaxOutputBytes,
        signal,
        readOnly: true,
        optionalLocks: true,
        allowedExitCodes: [0],
      },
    )
    return parseRefs(stdout)
  }

  async function readLog(workspace, repo, signal) {
    const { stdout } = await run(
      workspace,
      repo,
      [
        'log',
        '--all',
        '--topo-order',
        '-z',
        `--max-count=${config.logLimit + 1}`,
        '--no-show-signature',
        // tformat plus -z terminates each commit with NUL. `format:` would
        // insert newlines between commits and corrupt the streaming parse.
        `--pretty=tformat:${LOG_FORMAT}`,
      ],
      {
        timeoutMs: config.logTimeoutMs,
        maxOutputBytes: config.logMaxOutputBytes,
        signal,
        readOnly: true,
        optionalLocks: true,
        allowedExitCodes: [0],
      },
    )
    const parsed = parseCommitLog(stdout)
    const truncated = parsed.length > config.logLimit
    return { commits: truncated ? parsed.slice(0, config.logLimit) : parsed, truncated }
  }

  async function log(workspaceId, repoId, { signal = undefined } = {}) {
    const { workspace, repo } = await resolveRepoTarget(workspaceId, repoId)
    const [history, refs] = await Promise.all([readLog(workspace, repo, signal), readRefs(workspace, repo, signal)])
    return { ...history, refs, limit: config.logLimit }
  }

  async function branches(workspaceId, repoId, { signal = undefined } = {}) {
    const { workspace, repo } = await resolveRepoTarget(workspaceId, repoId)
    return readRefs(workspace, repo, signal)
  }

  async function readCommitFiles(workspace, repo, commit, signal) {
    try {
      const { stdout } = await run(
        workspace,
        repo,
        ['show', '--first-parent', '--format=', '--name-status', '-z', '-M', commit],
        {
          timeoutMs: config.logTimeoutMs,
          maxOutputBytes: config.statusMaxOutputBytes,
          signal,
          readOnly: true,
          optionalLocks: true,
          allowedExitCodes: [0],
        },
      )
      return parseNameStatus(stdout)
    } catch (error) {
      if (isCommitLookupFailure(error)) throw notFoundError('Commit not found in this repository.', 'COMMIT_NOT_FOUND')
      throw error
    }
  }

  async function commitDetail(workspaceId, repoId, commit, { signal = undefined } = {}) {
    assertOid(commit)
    const { workspace, repo } = await resolveRepoTarget(workspaceId, repoId)
    let detailBuffer
    try {
      const result = await run(
        workspace,
        repo,
        ['show', '-s', `--pretty=format:${COMMIT_DETAIL_FORMAT}`, commit],
        {
          timeoutMs: config.logTimeoutMs,
          maxOutputBytes: 512 * 1024,
          signal,
          readOnly: true,
          optionalLocks: true,
          allowedExitCodes: [0],
        },
      )
      detailBuffer = result.stdout
    } catch (error) {
      if (isCommitLookupFailure(error)) throw notFoundError('Commit not found in this repository.', 'COMMIT_NOT_FOUND')
      throw error
    }
    const files = await readCommitFiles(workspace, repo, commit, signal)
    return {
      commit: parseCommitDetail(detailBuffer),
      files: files.map(sanitizeChangedFile),
    }
  }

  async function commitDiff(workspaceId, repoId, commit, key, { signal = undefined } = {}) {
    assertOid(commit)
    if (typeof key !== 'string') throw validationError('File key must be a string.')
    const { workspace, repo } = await resolveRepoTarget(workspaceId, repoId)
    const files = await readCommitFiles(workspace, repo, commit, signal)
    const file = files.find((candidate) => candidate.key === key)
    if (!file) {
      throw conflictError('ENTRY_MISSING', 'This file is not part of the selected commit.')
    }
    const paths = file.oldPath ? [file.path, file.oldPath] : [file.path]
    try {
      const { stdout } = await run(
        workspace,
        repo,
        [
          'show',
          '--first-parent',
          '--format=',
          '--no-ext-diff',
          '--no-textconv',
          '--no-color',
          '--unified=3',
          '-M',
          '-C',
          commit,
          '--',
          ...paths,
        ],
        {
          timeoutMs: config.diffTimeoutMs,
          maxOutputBytes: config.diffMaxBytes,
          signal,
          readOnly: true,
          optionalLocks: true,
          allowedExitCodes: [0],
        },
      )
      return classifyDiffBuffer(stdout)
    } catch (error) {
      if (error?.code === 'OUTPUT_LIMIT') return { kind: 'too-large' }
      if (isCommitLookupFailure(error)) throw notFoundError('Commit not found in this repository.', 'COMMIT_NOT_FOUND')
      throw error
    }
  }

  async function readWorkspace(workspaceId, { signal = undefined } = {}) {
    const workspace = await resolveWorkspace(workspaceId)
    return { workspace: { id: workspace.id, title: workspace.title } }
  }

  return {
    scan,
    stageFile,
    unstageFile,
    stageAll,
    unstageAll,
    commit,
    diffEntry,
    log,
    branches,
    commitDetail,
    commitDiff,
    readWorkspace,
    // Exposed for focused tests and diagnostics, not registered as API actions.
    internals: { discoverWorkspace, loadStatus, resolveRepoTarget, LIMITS: config },
  }
}
