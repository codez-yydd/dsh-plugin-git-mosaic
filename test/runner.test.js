import assert from 'node:assert/strict'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { MosaicError } from '../lib/errors.js'
import { Semaphore, runGit } from '../lib/runner.js'
import { makeRoot, write } from './helpers.js'

const fakeGitSource = `#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
const mode = process.argv.at(-1)
const log = (event) => {
  if (process.env.FAKE_GIT_LOG) appendFileSync(process.env.FAKE_GIT_LOG, JSON.stringify({ event, pid: process.pid, t: Date.now() }) + '\\n')
}
if (mode === 'logargs') {
  writeFileSync(process.env.FAKE_GIT_ARGS, JSON.stringify(process.argv.slice(2)))
  process.stdout.write('ok')
  process.exit(0)
}
if (mode === 'hang') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' })
  if (process.env.FAKE_GIT_PIDFILE) writeFileSync(process.env.FAKE_GIT_PIDFILE, String(child.pid))
  setInterval(() => {}, 1000)
}
if (mode === 'flood') {
  process.stdout.write('x'.repeat(65536))
  setInterval(() => {}, 1000)
}
if (mode === 'slow') {
  log('start')
  setTimeout(() => {
    log('end')
    process.stdout.write('ok')
    process.exit(0)
  }, 120)
}
if (mode === 'quick') {
  process.stdout.write('ok')
  process.exit(0)
}
`

async function fakeGit(t, prefix = 'gm-fake-') {
  const root = await makeRoot(t, prefix)
  const path = join(root, 'fake-git.mjs')
  await writeFile(path, fakeGitSource)
  await chmod(path, 0o755)
  return { root, path }
}

function withEnv(t, values) {
  const previous = {}
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

async function waitForFile(path, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      return await readFile(path, 'utf8')
    } catch {
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${path}`)
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
  }
}

async function processGone(pid, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if (error.code === 'ESRCH') return true
      throw error
    }
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

test('read-only Git commands pin --git-dir/--work-tree and disable fsmonitor; literal pathspecs stay global', async (t) => {
  const { root, path } = await fakeGit(t)
  const argsFile = join(root, 'args.json')
  withEnv(t, { FAKE_GIT_ARGS: argsFile })
  const semaphore = new Semaphore(2)
  const result = await runGit({
    gitPath: path,
    repoPath: root,
    workspaceRoot: root,
    gitDir: '/validated/gitdir',
    args: ['status', '--porcelain=v2', 'logargs'],
    semaphore,
    timeoutMs: 8000,
    maxOutputBytes: 1024,
    readOnly: true,
    optionalLocks: true,
  })
  assert.equal(result.stdout.toString(), 'ok')
  const argv = JSON.parse(await readFile(argsFile, 'utf8'))
  assert.deepEqual(argv, [
    '--literal-pathspecs',
    '--git-dir=/validated/gitdir',
    `--work-tree=${root}`,
    '-c',
    'core.fsmonitor=false',
    'status',
    '--porcelain=v2',
    'logargs',
  ])
})

test('runGit does not expose diff external programs', async () => {
  const source = await readFile(new URL('../lib/git-service.js', import.meta.url), 'utf8')
  // Change diffs (staged + worktree) and commit diffs each pass both flags.
  assert.ok((source.match(/'--no-ext-diff'/g) ?? []).length >= 3)
  assert.ok((source.match(/'--no-textconv'/g) ?? []).length >= 3)
})

test('timeout, abort and output-limit wait for the process group to terminate before releasing capacity', async (t) => {
  const { root, path } = await fakeGit(t)
  const semaphore = new Semaphore(1)
  const pidFile = join(root, 'grandchild.pid')
  withEnv(t, { FAKE_GIT_PIDFILE: pidFile })

  for (let round = 0; round < 3; round++) {
    const started = Date.now()
    await assert.rejects(
      () =>
        runGit({
          gitPath: path,
          repoPath: root,
          workspaceRoot: root,
          args: ['status', 'hang'],
          semaphore,
          timeoutMs: 800,
          maxOutputBytes: 1024,
        }),
      (error) => error instanceof MosaicError && error.code === 'GIT_TIMEOUT',
    )
    assert.ok(Date.now() - started < 3000, 'timeout should terminate promptly')
    assert.equal(semaphore.active, 0, 'slot must be released after termination')
    const grandchild = Number((await waitForFile(pidFile)).trim())
    assert.equal(await processGone(grandchild), true, 'grandchild must not survive cancellation')
  }

  for (let round = 0; round < 2; round++) {
    const controller = new AbortController()
    const pending = runGit({
      gitPath: path,
      repoPath: root,
      workspaceRoot: root,
      args: ['status', 'hang'],
      semaphore,
      timeoutMs: 5000,
      maxOutputBytes: 1024,
      signal: controller.signal,
    })
    const expectedRejection = assert.rejects(
      pending,
      (error) => error instanceof MosaicError && error.code === 'ABORTED',
    )
    await waitForFile(pidFile, 3000)
    controller.abort()
    await expectedRejection
    assert.equal(semaphore.active, 0)
    const grandchild = Number((await waitForFile(pidFile)).trim())
    assert.equal(await processGone(grandchild), true)
  }

  const started = Date.now()
  await assert.rejects(
    () =>
      runGit({
        gitPath: path,
        repoPath: root,
        workspaceRoot: root,
        args: ['status', 'flood'],
        semaphore,
        timeoutMs: 2500,
        maxOutputBytes: 1024,
      }),
    (error) => error instanceof MosaicError && error.code === 'OUTPUT_LIMIT',
  )
  assert.ok(Date.now() - started < 3000)
  assert.equal(semaphore.active, 0)

  // The released slot is immediately usable.
  const release = await semaphore.acquire({ deadline: Date.now() + 100 })
  release()
  assert.equal(semaphore.active, 0)
})

test('the shared semaphore never exceeds its limit across parallel Git children', async (t) => {
  const { root, path } = await fakeGit(t)
  const logFile = join(root, 'events.ndjson')
  withEnv(t, { FAKE_GIT_LOG: logFile })
  const semaphore = new Semaphore(2)
  await Promise.all(
    Array.from({ length: 6 }, () =>
      runGit({
        gitPath: path,
        repoPath: root,
        workspaceRoot: root,
        args: ['status', 'slow'],
        semaphore,
        timeoutMs: 3000,
        maxOutputBytes: 1024,
      }),
    ),
  )
  const events = (await readFile(logFile, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .sort((a, b) => a.t - b.t || (a.event === 'end' ? -1 : 1))
  let active = 0
  let maximum = 0
  for (const event of events) {
    active += event.event === 'start' ? 1 : -1
    maximum = Math.max(maximum, active)
  }
  assert.equal(maximum, 2)
  assert.equal(active, 0)
  assert.equal(semaphore.active, 0)
})

test('read-only real Git status bypasses a configured fsmonitor hook', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await write(join(repo, 'file.txt'), 'base\n')
  const { git, initRepo } = await import('./helpers.js')
  await initRepo(repo, { 'file.txt': 'base\n' })
  const sentinel = join(root, 'fsmonitor-called')
  const hook = join(root, 'fsmonitor-hook.sh')
  await write(hook, `#!/bin/sh\necho called >> '${sentinel}'\nexit 1\n`)
  await chmod(hook, 0o755)
  await git(repo, ['config', 'core.fsmonitor', hook])
  const semaphore = new Semaphore(2)
  const result = await runGit({
    gitPath: 'git',
    repoPath: repo,
    workspaceRoot: root,
    args: ['status', '--porcelain=v2', '--branch'],
    semaphore,
    timeoutMs: 3000,
    maxOutputBytes: 64 * 1024,
    readOnly: true,
    optionalLocks: true,
  })
  assert.match(result.stdout.toString(), /# branch\.head main/)
  await assert.rejects(readFile(sentinel, 'utf8'), (error) => error.code === 'ENOENT')
})
