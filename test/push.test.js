import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createGitMosaicService } from '../lib/git-service.js'
import { createRegistry, git, initRepo, makeRoot, write } from './helpers.js'

function serviceFor(root, limits = {}) {
  return createGitMosaicService({
    workspaceRegistry: createRegistry([{ id: 'ws-test', title: 'Test workspace', path: root }]),
    limits: { statusCacheMs: 0, ...limits },
  })
}
function ref(entry) { return { group: entry.kind, key: entry.key } }
function findEntry(view, kind, path) {
  const entry = view.status.entries.find((candidate) => candidate.kind === kind && candidate.path === path)
  assert.ok(entry, `missing ${kind} entry for path ${path}`)
  return entry
}
async function viewFor(service, repoId) {
  const scan = await service.scan('ws-test', { fresh: true })
  return scan.repositories.find((repo) => repo.id === repoId)
}
async function initBare(path) {
  await mkdir(path, { recursive: true })
  await git(path, ['init', '-q', '--bare'])
}
async function setupPushedRepo(t, files = { 'a.txt': 'base\n', 'b.txt': 'base\n', 'c.txt': 'base\n' }) {
  const root = await makeRoot(t)
  const remote = join(root, 'origin.git')
  const repo = join(root, 'repo')
  await initBare(remote)
  await initRepo(repo, files)
  await git(repo, ['remote', 'add', 'origin', remote])
  await git(repo, ['push', '-q', '-u', 'origin', 'main'])
  await git(remote, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  return { root, remote, repo, service, repoId }
}
async function commitAndPushFor(service, repoId, message, selected, pushChoice, options = {}) {
  const view = await viewFor(service, repoId)
  return service.commitAndPush('ws-test', repoId, message, view.status.branch.oid, view.status.stagedSnapshot, selected, pushChoice, options)
}

test('pushInfo stays URL-free and commitAndPush pushes a fixed new commit with existing ahead commits to the configured upstream', async (t) => {
  const { root, remote, repo, service, repoId } = await setupPushedRepo(t)
  // Two commits already ahead of the last pushed upstream tip.
  await write(join(repo, 'ahead-one.txt'), 'ahead one\n')
  await git(repo, ['add', '--', 'ahead-one.txt'])
  await git(repo, ['commit', '-q', '-m', 'ahead commit one'])
  await write(join(repo, 'ahead-two.txt'), 'ahead two\n')
  await git(repo, ['add', '--', 'ahead-two.txt'])
  await git(repo, ['commit', '-q', '-m', 'ahead commit two'])
  const beforeAhead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  const countBefore = Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())
  await write(join(repo, 'a.txt'), 'base\nstaged a\n')
  await git(repo, ['add', '--', 'a.txt'])
  await write(join(repo, 'b.txt'), 'base\nworktree b\n')
  await write(join(repo, 'new.txt'), 'new untracked\n')

  const info = await service.pushInfo('ws-test', repoId)
  assert.equal(info.branch.name, 'main')
  assert.equal(info.branch.ref, 'refs/heads/main')
  assert.equal(info.upstream.usable, true)
  assert.equal(info.upstream.remote, 'origin')
  assert.equal(info.upstream.ref, 'refs/heads/main')
  assert.equal(info.aheadKnown, true)
  assert.equal(info.ahead, 2)
  assert.equal(info.aheadCommits.length, 2)
  assert.equal(info.pushAvailable, true)
  assert.match(info.upstreamTarget.confirmation, /^[0-9a-f]{64}$/)
  const serializedInfo = JSON.stringify(info)
  assert.equal(serializedInfo.includes(root), false, 'pushInfo must never include URL or filesystem paths')
  assert.equal(serializedInfo.includes(remote), false)

  const view = await viewFor(service, repoId)
  const result = await commitAndPushFor(service, repoId, 'commit and push with old ahead', [
    ref(findEntry(view, 'staged', 'a.txt')),
    ref(findEntry(view, 'unstaged', 'b.txt')),
    ref(findEntry(view, 'untracked', 'new.txt')),
  ], { mode: 'upstream', confirmation: info.upstreamTarget.confirmation })
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.push.ok, true)
  assert.equal(result.push.upstreamConfigured, true)
  assert.equal(result.push.target.remote, 'origin')
  assert.equal(result.push.target.ref, 'refs/heads/main')
  assert.equal(result.push.aheadKnown, true)
  assert.equal(result.push.ahead, 3)
  assert.equal(result.push.existingAhead, 2)
  assert.equal(result.push.aheadCommits.length, 3)
  const newHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.notEqual(newHead, beforeAhead)
  assert.equal(result.committed.oid, newHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), newHead)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBefore + 1)
  await git(remote, ['cat-file', '-e', `${beforeAhead}^{commit}`])
  assert.equal(await readFile(join(repo, 'a.txt'), 'utf8'), 'base\nstaged a\n')
  assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'new untracked\n')
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  assert.equal((await git(repo, ['rev-list', '--count', '@{upstream}..HEAD'])).stdout.trim(), '0')
  assert.equal((await git(repo, ['config', '--get', 'branch.main.remote'])).stdout.trim(), 'origin')
  assert.equal((await git(repo, ['config', '--get', 'branch.main.merge'])).stdout.trim(), 'refs/heads/main')
  assert.equal((await git(repo, ['config', '--get', 'remote.origin.mirror']).catch(() => ({ stdout: '' }))).stdout.trim(), '')
})

test('without upstream, explicit remote selection pushes only that remote and configures verified upstream after the fixed-OID push', async (t) => {
  const root = await makeRoot(t)
  const origin = join(root, 'origin.git')
  const backup = join(root, 'backup.git')
  const repo = join(root, 'repo')
  await initBare(origin)
  await initBare(backup)
  await initRepo(repo, { 'a.txt': 'base\n' })
  await git(repo, ['remote', 'add', 'origin', origin])
  await git(repo, ['remote', 'add', 'backup', backup])
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  let info = await service.pushInfo('ws-test', repoId)
  assert.equal(info.upstream.configured, false)
  assert.equal(info.upstreamTarget, null)
  assert.equal(info.aheadKnown, false)
  assert.equal(info.remoteTargets.length, 2)
  assert.deepEqual(info.remoteTargets.map((item) => item.remote).sort(), ['backup', 'origin'])
  const backupTarget = info.remoteTargets.find((item) => item.remote === 'backup')
  assert.match(backupTarget.confirmation, /^[0-9a-f]{64}$/)
  assert.equal(backupTarget.setUpstream, true)
  assert.equal(JSON.stringify(info).includes(origin), false)
  assert.equal(JSON.stringify(info).includes(backup), false)

  await write(join(repo, 'a.txt'), 'base\nnew no-upstream\n')
  const missingConfirmation = { mode: 'remote', remote: 'backup', confirmation: '0'.repeat(64) }
  const view = await viewFor(service, repoId)
  const headBefore = view.status.branch.oid
  await assert.rejects(
    () => commitAndPushFor(service, repoId, 'wrong confirmation', [ref(findEntry(view, 'unstaged', 'a.txt'))], missingConfirmation),
    (error) => error.code === 'STALE_PUSH_TARGET' || error.code === 'PUSH_TARGET_INVALID',
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), headBefore, 'invalid target must fail before local commit')

  const result = await commitAndPushFor(service, repoId, 'commit and push to selected remote', [ref(findEntry(view, 'unstaged', 'a.txt'))], { mode: 'remote', remote: 'backup', confirmation: backupTarget.confirmation })
  assert.equal(result.push.ok, true)
  assert.equal(result.push.target.remote, 'backup')
  assert.equal(result.push.upstreamConfigured, true)
  const newHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, newHead)
  assert.equal((await git(backup, ['rev-parse', 'refs/heads/main'])).stdout.trim(), newHead)
  await assert.rejects(() => git(origin, ['rev-parse', '--verify', 'refs/heads/main']))
  assert.equal((await git(repo, ['config', '--get', 'branch.main.remote'])).stdout.trim(), 'backup')
  assert.equal((await git(repo, ['config', '--get', 'branch.main.merge'])).stdout.trim(), 'refs/heads/main')
  assert.equal((await git(repo, ['rev-parse', '--symbolic-full-name', '@{upstream}'])).stdout.trim(), 'refs/remotes/backup/main')
  info = await service.pushInfo('ws-test', repoId)
  assert.equal(info.upstream.usable, true)
  assert.equal(info.upstream.remote, 'backup')
  assert.equal(info.aheadKnown, true)
  assert.equal(info.ahead, 0)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
})

test('mirror remotes and multiple push URLs are rejected before commit with no URL leakage', async (t) => {
  const root = await makeRoot(t)
  const one = join(root, 'one.git')
  const two = join(root, 'two.git')
  await initBare(one)
  await initBare(two)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'a.txt': 'base\n' })
  await git(repo, ['remote', 'add', 'origin', one])
  await git(repo, ['config', 'remote.origin.mirror', 'true'])
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  let info = await service.pushInfo('ws-test', repoId)
  assert.equal(info.remotes[0].usable, false)
  assert.equal(info.remotes[0].reason, 'mirror-remote')
  assert.equal(info.pushAvailable, false)
  assert.equal(JSON.stringify(info).includes(one), false)
  await write(join(repo, 'a.txt'), 'base\nchange\n')
  let view = await viewFor(service, repoId)
  await assert.rejects(
    () => commitAndPushFor(service, repoId, 'must not commit with mirror remote', [ref(findEntry(view, 'unstaged', 'a.txt'))], { mode: 'remote', remote: 'origin', confirmation: 'a'.repeat(64) }),
    (error) => error.code === 'PUSH_TARGET_INVALID' || error.code === 'STALE_PUSH_TARGET',
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), view.status.branch.oid)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, ' M a.txt\n')

  await git(repo, ['config', '--unset', 'remote.origin.mirror'])
  await git(repo, ['remote', 'set-url', '--add', '--push', 'origin', two])
  await git(repo, ['remote', 'set-url', '--add', '--push', 'origin', one])
  info = await service.pushInfo('ws-test', repoId)
  assert.equal(info.remotes[0].usable, false)
  assert.equal(info.remotes[0].reason, 'multiple-push-urls')
  assert.equal(info.pushAvailable, false)
  assert.equal(JSON.stringify(info).includes(one), false)
  assert.equal(JSON.stringify(info).includes(two), false)
})

test('changing an upstream push URL during commit prevents the automatic push and retains the local commit', async (t) => {
  const { root, remote, repo, service, repoId } = await setupPushedRepo(t)
  const otherRemote = join(root, 'other.git')
  await initBare(otherRemote)
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  const hookPath = join(repo, '.git', 'hooks', 'pre-commit')
  await mkdir(join(repo, '.git', 'hooks'), { recursive: true })
  await write(hookPath, `#!/bin/sh\ngit -C '${repo}' config remote.origin.pushurl '${otherRemote}'\nexit 0\n`)
  await chmod(hookPath, 0o755)
  await write(join(repo, 'a.txt'), 'base\nchange before hook config race\n')
  const view = await viewFor(service, repoId)
  const result = await commitAndPushFor(service, repoId, 'config changed during hooks', [ref(findEntry(view, 'unstaged', 'a.txt'))], choice)
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.push.ok, false)
  assert.equal(result.push.code, 'PUSH_TARGET_CHANGED')
  assert.equal(result.push.needsRefresh, undefined)
  assert.equal(result.committed.oid, (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim())
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), view.status.branch.oid)
  await assert.rejects(() => git(otherRemote, ['rev-parse', '--verify', 'refs/heads/main']))
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  await assert.rejects(() => readFile(join(repo, '.git', 'index.lock')))
})

test('non-fast-forward push failure keeps the local commit; retrying the same commit does not create another commit or overwrite the remote', async (t) => {
  const { root, remote, repo, service, repoId } = await setupPushedRepo(t)
  const other = join(root, 'other-clone')
  await git(root, ['clone', '-q', remote, other])
  await git(other, ['config', 'user.name', 'Other Tester'])
  await git(other, ['config', 'user.email', 'other@example.invalid'])
  await write(join(other, 'remote-change.txt'), 'advanced remotely\n')
  await git(other, ['add', '--', 'remote-change.txt'])
  await git(other, ['commit', '-q', '-m', 'remote advance'])
  await git(other, ['push', '-q', 'origin', 'main'])
  const remoteTip = (await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim()
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  await write(join(repo, 'local.txt'), 'local change\n')
  const view = await viewFor(service, repoId)
  const beforeCount = Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())
  const result = await commitAndPushFor(service, repoId, 'local commit rejected remotely', [ref(findEntry(view, 'untracked', 'local.txt'))], choice)
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.push.ok, false)
  assert.equal(result.push.code, 'PUSH_REJECTED')
  assert.match(result.push.message, /local commit succeeded/i)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, localHead)
  assert.notEqual(localHead, view.status.branch.oid)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), beforeCount + 1)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  const serializedPush = JSON.stringify(result.push)
  assert.equal(serializedPush.includes(root), false, 'push failure must not leak repository or remote URL paths')
  assert.equal(serializedPush.includes(remote), false)

  const retry = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retry.push.ok, false)
  assert.equal(retry.push.code, 'PUSH_REJECTED')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), beforeCount + 1, 'retry must not create a commit')
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip)
})

test('push timeout keeps the local commit and retryPush after the timeout succeeds on the same commit without duplication', async (t) => {
  const { repo, remote, service: baseService, repoId } = await setupPushedRepo(t)
  const service = createGitMosaicService({
    workspaceRegistry: createRegistry([{ id: 'ws-test', title: 'Test workspace', path: (await import('node:path')).dirname(repo) }]),
    limits: { statusCacheMs: 0, pushTimeoutMs: 500 },
  })
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  const hookPath = join(repo, '.git', 'hooks', 'pre-push')
  await write(hookPath, '#!/bin/sh\nsleep 3\nexit 0\n')
  await chmod(hookPath, 0o755)
  await write(join(repo, 'a.txt'), 'base\ntimeout push change\n')
  const view = await viewFor(service, repoId)
  const countBefore = Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())
  const remoteBefore = (await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim()
  const result = await commitAndPushFor(service, repoId, 'commit before push timeout', [ref(findEntry(view, 'unstaged', 'a.txt'))], choice)
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.push.ok, false)
  assert.equal(result.push.code, 'PUSH_TIMEOUT')
  assert.match(result.push.message, /local commit succeeded/i)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, localHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBefore + 1)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')

  await rm(hookPath)
  const retried = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retried.push.ok, true)
  assert.equal(retried.push.commit, localHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), localHead)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBefore + 1, 'retry must not add a commit')
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  assert.equal(baseService !== undefined, true)
})

test('retryPush rejects a stale HEAD or a changed target confirmation without pushing', async (t) => {
  const { root, repo, service, repoId } = await setupPushedRepo(t)
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  await write(join(repo, 'a.txt'), 'base\nchange\n')
  const view = await viewFor(service, repoId)
  const result = await commitAndPushFor(service, repoId, 'commit for stale retry test', [ref(findEntry(view, 'unstaged', 'a.txt'))], choice)
  assert.equal(result.push.ok, true)
  const localHead = result.committed.oid
  await assert.rejects(
    () => service.retryPush('ws-test', repoId, 'f'.repeat(40), choice),
    (error) => error.code === 'STALE_HEAD',
  )
  await assert.rejects(
    () => service.retryPush('ws-test', repoId, localHead, { mode: 'upstream', confirmation: 'f'.repeat(64) }),
    (error) => error.code === 'STALE_PUSH_TARGET',
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
})

test('commitAndPush does not push when the local commit has a hook warning or the real index could not be synchronized', async (t) => {
  const { root, remote, repo, repoId } = await setupPushedRepo(t)
  const service = createGitMosaicService({
    workspaceRegistry: createRegistry([{ id: 'ws-test', title: 'Test workspace', path: root }]),
    limits: { statusCacheMs: 0, writeTimeoutMs: 1200 },
  })
  const prePushMarker = join(root, 'pre-push-ran')
  const prePush = join(repo, '.git', 'hooks', 'pre-push')
  await write(prePush, `#!/bin/sh\necho ran > '${prePushMarker}'\nexit 0\n`)
  await chmod(prePush, 0o755)
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  const remoteBefore = (await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim()

  // Post-commit hook exceeds the write timeout after Git has already created the commit.
  const postCommit = join(repo, '.git', 'hooks', 'post-commit')
  await write(postCommit, '#!/bin/sh\nsleep 3\nexit 0\n')
  await chmod(postCommit, 0o755)
  await write(join(repo, 'hook-warning.txt'), 'hook warning commit\n')
  const view1 = await viewFor(service, repoId)
  const warningResult = await commitAndPushFor(service, repoId, 'commit with post hook timeout', [ref(findEntry(view1, 'untracked', 'hook-warning.txt'))], choice)
  assert.equal(warningResult.indexSynchronized, true)
  assert.equal(warningResult.committed.warning?.code, 'COMMIT_HOOK_INTERRUPTED')
  assert.equal(warningResult.push.ok, false)
  assert.equal(warningResult.push.code, 'PUSH_SKIPPED_AFTER_COMMIT_WARNING')
  assert.equal(warningResult.push.needsRefresh, true)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  await assert.rejects(() => readFile(prePushMarker), 'push must not be attempted after a hook warning')
  const headAfterWarning = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(warningResult.committed.oid, headAfterWarning)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  await rm(postCommit)

  // Simulate an external writer corrupting the real index while the commit runs:
  // the commit remains local, index sync is reported false, and no push is sent.
  const indexRace = join(repo, '.git', 'hooks', 'pre-commit')
  await write(indexRace, `#!/bin/sh\nprintf 'external-index-corruption' > '${repo}/.git/index'\nexit 0\n`)
  await chmod(indexRace, 0o755)
  await write(join(repo, 'index-race.txt'), 'index race commit\n')
  const view2 = await viewFor(service, repoId)
  const raceResult = await commitAndPushFor(service, repoId, 'commit with external index write', [ref(findEntry(view2, 'untracked', 'index-race.txt'))], choice)
  assert.equal(raceResult.indexSynchronized, false)
  assert.equal(raceResult.indexSyncError?.code, 'INDEX_CHANGED_EXTERNALLY')
  assert.equal(raceResult.push.ok, false)
  assert.equal(raceResult.push.code, 'PUSH_SKIPPED_INDEX_UNSYNCED')
  assert.equal(raceResult.push.needsRefresh, true)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.notEqual(raceResult.committed.oid, headAfterWarning)
  assert.equal(raceResult.committed.oid, (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim())
  await assert.rejects(() => readFile(prePushMarker), 'push must not be attempted when index sync failed')
})
