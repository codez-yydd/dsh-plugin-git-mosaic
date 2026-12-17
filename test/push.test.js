import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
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
  assert.equal('undo' in result.push, false, 'successful push must not issue an undo offer')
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
  assert.equal('undo' in result.push, false, 'successful push must not issue an undo offer')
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
  assert.equal(result.push.code, 'PUSH_NON_FAST_FORWARD')
  assert.match(result.push.message, /local commit succeeded/i)
  assert.match(result.push.message, /non-fast-forward/i)
  assert.equal('guidance' in result.push, false, 'push result keeps only controlled reason text')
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
  assert.equal(retry.push.code, 'PUSH_NON_FAST_FORWARD')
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
  assert.equal('undo' in result.push, false, 'timeout result is unknown and must not offer undo')
  assert.match(result.push.message, /local commit succeeded/i)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, localHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBefore + 1)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')

  await rm(hookPath)
  const retried = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retried.push.ok, true)
  assert.equal('undo' in retried.push, false)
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
  assert.equal('undo' in warningResult.push, false, 'commit warning must not offer undo')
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
  assert.equal('undo' in raceResult.push, false, 'index sync failure must not offer undo')
  assert.equal(raceResult.push.needsRefresh, true)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.notEqual(raceResult.committed.oid, headAfterWarning)
  assert.equal(raceResult.committed.oid, (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim())
  await assert.rejects(() => readFile(prePushMarker), 'push must not be attempted when index sync failed')
})


test('protected-branch and remote-hook rejections are separated while keeping the local commit and redacting raw output', async (t) => {
  const { root, remote, repo, service, repoId } = await setupPushedRepo(t)
  const hook = join(remote, 'hooks', 'pre-receive')
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  const remoteBefore = (await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim()
  const countBefore = Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())

  // A real remote pre-receive hook reports branch protection. Git reports the
  // same hook-declined porcelain reason as any hook, so the trusted remote
  // policy wording must win without turning GH007 into a protection signal.
  await write(hook, "#!/bin/sh\ncat >/dev/null\necho 'remote: GitLab: You are not allowed to push code to protected branches on this project.' >&2\nexit 1\n")
  await chmod(hook, 0o755)
  await write(join(repo, 'a.txt'), 'base\nprotected branch attempt\n')
  const protectedView = await viewFor(service, repoId)
  const protectedResult = await commitAndPushFor(service, repoId, 'commit rejected by protected branch', [ref(findEntry(protectedView, 'unstaged', 'a.txt'))], choice)
  assert.equal(protectedResult.push.ok, false)
  assert.equal(protectedResult.push.code, 'PUSH_PROTECTED_BRANCH')
  assert.ok(protectedResult.push.undo, 'explicit protected-branch rejection must offer undo')
  assert.equal(protectedResult.push.undo.commit, protectedResult.committed.oid)
  assert.match(protectedResult.push.undo.confirmation, /^[0-9a-f]{64}$/)
  assert.equal(protectedResult.push.retryable, true)
  assert.match(protectedResult.push.message, /branch protection|repository policy/i)
  assert.equal(protectedResult.indexSynchronized, true)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(protectedResult.committed.oid, localHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBefore + 1)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  const serializedProtected = JSON.stringify(protectedResult.push)
  assert.equal(serializedProtected.includes(root), false)
  assert.equal(serializedProtected.includes(remote), false)
  assert.equal(serializedProtected.includes('GitLab'), false, 'raw remote hook text must be redacted')
  assert.equal(serializedProtected.includes('pre-receive'), false, 'raw hook text must be redacted')
  const retry = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retry.push.code, 'PUSH_PROTECTED_BRANCH')
  assert.ok(retry.push.undo, 'explicit retry rejection must issue a fresh undo confirmation')
  assert.notEqual(retry.push.undo.confirmation, protectedResult.push.undo.confirmation)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead, 'retry must not create another commit')
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)

  // GH007 is an email-privacy rejection from a remote hook, not branch
  // protection; it must stay in the controlled remote-hook category.
  await write(hook, "#!/bin/sh\ncat >/dev/null\necho 'remote: error: GH007: Your push would publish a private email address.' >&2\nexit 1\n")
  await chmod(hook, 0o755)
  await write(join(repo, 'a.txt'), 'base\nhook rejection attempt\n')
  const hookView = await viewFor(service, repoId)
  const hookResult = await commitAndPushFor(service, repoId, 'commit rejected by remote hook', [ref(findEntry(hookView, 'unstaged', 'a.txt'))], choice)
  assert.equal(hookResult.push.ok, false)
  assert.equal(hookResult.push.code, 'PUSH_REMOTE_HOOK')
  assert.ok(hookResult.push.undo, 'explicit remote-hook rejection must offer undo')
  assert.equal(hookResult.push.undo.commit, hookResult.committed.oid)
  assert.match(hookResult.push.message, /remote Git hook rejected/i)
  const hookHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(hookResult.committed.oid, hookHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  const serializedHook = JSON.stringify(hookResult.push)
  assert.equal(serializedHook.includes(root), false)
  assert.equal(serializedHook.includes(remote), false)
  assert.equal(serializedHook.includes('GH007'), false, 'raw remote hook reason must be redacted')
  assert.equal(serializedHook.includes('private email'), false)
  const hookRetry = await service.retryPush('ws-test', repoId, hookHead, choice)
  assert.equal(hookRetry.push.code, 'PUSH_REMOTE_HOOK')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), hookHead)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
})

test('a remote refusal without hook or policy markers is classified as PUSH_REMOTE_REJECTED', async (t) => {
  const root = await makeRoot(t)
  const remoteRepo = join(root, 'checked-out-remote')
  const repo = join(root, 'repo')
  await initRepo(remoteRepo, { 'a.txt': 'base\n' })
  await initRepo(repo, { 'a.txt': 'base\n' })
  await git(repo, ['remote', 'add', 'origin', remoteRepo])
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories.find((item) => item.name === 'repo').id
  const info = await service.pushInfo('ws-test', repoId)
  const target = info.remoteTargets.find((item) => item.remote === 'origin')
  assert.ok(target, 'configured remote should be selectable without upstream')
  const choice = { mode: 'remote', remote: 'origin', confirmation: target.confirmation }
  const remoteBefore = (await git(remoteRepo, ['rev-parse', 'refs/heads/main'])).stdout.trim()
  await write(join(repo, 'a.txt'), 'base\nupdate to checked-out branch\n')
  const view = await viewFor(service, repoId)
  const result = await commitAndPushFor(service, repoId, 'commit refused by checked-out remote branch', [ref(findEntry(view, 'unstaged', 'a.txt'))], choice)
  assert.equal(result.push.ok, false)
  assert.equal(result.push.code, 'PUSH_REMOTE_REJECTED')
  assert.ok(result.push.undo, 'explicit remote rejection must offer undo')
  assert.equal(result.push.undo.commit, result.committed.oid)
  assert.match(result.push.message, /remote refused the branch update/i)
  assert.equal('guidance' in result.push, false)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, localHead)
  assert.equal((await git(remoteRepo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  const serialized = JSON.stringify(result.push)
  assert.equal(serialized.includes(root), false)
  assert.equal(serialized.includes(remoteRepo), false)
  const retry = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retry.push.code, 'PUSH_REMOTE_REJECTED')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
  assert.equal((await git(remoteRepo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteBefore)
})

test('HTTP authentication rejection is PUSH_AUTH with a controlled reason and keeps the local commit for retry', async (t) => {
  const server = createServer((request, response) => {
    response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="synthetic"' })
    response.end('authentication required')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections?.()
    server.close(() => resolve())
  }))
  const url = `http://127.0.0.1:${server.address().port}/synthetic.git`
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'a.txt': 'base\n' })
  await git(repo, ['remote', 'add', 'origin', url])
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  const info = await service.pushInfo('ws-test', repoId)
  const target = info.remoteTargets.find((item) => item.remote === 'origin')
  assert.ok(target)
  const choice = { mode: 'remote', remote: 'origin', confirmation: target.confirmation }
  await write(join(repo, 'a.txt'), 'base\nauth failure change\n')
  const view = await viewFor(service, repoId)
  const result = await commitAndPushFor(service, repoId, 'commit before auth rejection', [ref(findEntry(view, 'unstaged', 'a.txt'))], choice)
  assert.equal(result.push.ok, false)
  assert.equal(result.push.code, 'PUSH_AUTH')
  assert.equal('undo' in result.push, false, 'auth failure is not an eligible undo rejection')
  assert.match(result.push.message, /authentication or permission/i)
  assert.equal('guidance' in result.push, false)
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal(result.committed.oid, localHead)
  assert.equal(result.indexSynchronized, true)
  assert.equal((await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout, '')
  const serialized = JSON.stringify(result.push)
  assert.equal(serialized.includes(root), false)
  assert.equal(serialized.includes(url), false)
  assert.equal(serialized.includes('127.0.0.1'), false)
  assert.equal(serialized.includes('401'), false)
  const countBeforeRetry = Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())
  const retry = await service.retryPush('ws-test', repoId, localHead, choice)
  assert.equal(retry.push.code, 'PUSH_AUTH')
  assert.equal('undo' in retry.push, false)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
  assert.equal(Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim()), countBeforeRetry)
})
