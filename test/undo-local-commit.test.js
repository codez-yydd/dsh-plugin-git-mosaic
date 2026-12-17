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
async function setupPushedRepo(t, files = { 'a.txt': 'base-a\n', 'b.txt': 'base-b\n', 'd.txt': 'base-d\n' }) {
  const root = await makeRoot(t, 'gm-undo-')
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
async function advanceRemote(t, remote) {
  const other = await makeRoot(t, 'gm-undo-other-')
  await git(other, ['clone', '-q', remote, '.'])
  await git(other, ['config', 'user.name', 'Other Tester'])
  await git(other, ['config', 'user.email', 'other@example.invalid'])
  await write(join(other, 'remote-only.txt'), 'remote advance\n')
  await git(other, ['add', '--', 'remote-only.txt'])
  await git(other, ['commit', '-q', '-m', 'remote advance'])
  await git(other, ['push', '-q', 'origin', 'main'])
  return (await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim()
}
async function stageAndRejectNonFastForward(service, repoId, repo, remote, t) {
  const remoteTip = await advanceRemote(t, remote)
  const before = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  await write(join(repo, 'a.txt'), 'local-a\n')
  await git(repo, ['add', '--', 'a.txt'])
  await write(join(repo, 'b.txt'), 'local-b\n')
  await write(join(repo, 'c.txt'), 'new-c\n')
  await write(join(repo, 'd.txt'), 'local-d\n')
  const info = await service.pushInfo('ws-test', repoId)
  const choice = { mode: 'upstream', confirmation: info.upstreamTarget.confirmation }
  const view = await viewFor(service, repoId)
  const result = await service.commitAndPush(
    'ws-test', repoId, 'local commit rejected by non-fast-forward', view.status.branch.oid, view.status.stagedSnapshot,
    [ref(findEntry(view, 'staged', 'a.txt')), ref(findEntry(view, 'unstaged', 'b.txt')), ref(findEntry(view, 'untracked', 'c.txt'))],
    choice,
  )
  assert.equal(result.push.code, 'PUSH_NON_FAST_FORWARD')
  assert.ok(result.push.undo, 'explicit rejection must issue an in-session undo ticket')
  assert.match(result.push.undo.confirmation, /^[0-9a-f]{64}$/)
  assert.equal(result.push.undo.commit, result.committed.oid)
  assert.equal(result.push.undo.branchName, 'main')
  assert.equal(result.push.undo.branchRef, 'refs/heads/main')
  return { before, remoteTip, view, result, head: result.committed.oid, undo: result.push.undo }
}
async function snapshot(repo, paths) {
  const index = await readFile(join(repo, '.git', 'index'))
  const files = {}
  for (const path of paths) files[path] = await readFile(join(repo, path))
  return { index, files }
}
function assertSnapshotEqual(after, before) {
  assert.deepEqual(after.index, before.index, 'real index bytes must be preserved')
  assert.deepEqual(after.files, before.files, 'worktree file bytes must be preserved')
}

test('undo of an explicit rejected push performs an atomic branch-only soft reset and keeps worktree and index bytes', async (t) => {
  const { root, remote, repo, service, repoId } = await setupPushedRepo(t)
  const { before, remoteTip, result, head, undo } = await stageAndRejectNonFastForward(service, repoId, repo, remote, t)
  assert.equal((await git(repo, ['rev-list', '--parents', '-n', '1', head])).stdout.trim(), `${head} ${before}`)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip)
  const beforeUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  assert.equal(JSON.stringify(result.push).includes(root), false, 'undo offer must not leak repository paths')
  assert.equal(JSON.stringify(result.push).includes(remote), false)

  // Wrong ticket, wrong OID, and a ticket replayed into a fresh service
  // instance are all refused without touching the repository.
  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, '0'.repeat(64)), (error) => error.code === 'UNDO_NOT_AVAILABLE')
  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, before, undo.confirmation), (error) => error.code === 'UNDO_NOT_AVAILABLE')
  const reopenedService = serviceFor(root)
  await assert.rejects(() => reopenedService.undoLocalCommit('ws-test', repoId, head, undo.confirmation), (error) => error.code === 'UNDO_NOT_AVAILABLE')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), head)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), head)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeUndo)

  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, ''), (error) => error.code === 'INVALID_CONFIRMATION')
  const undone = await service.undoLocalCommit('ws-test', repoId, head, undo.confirmation)
  assert.equal(undone.undone.commit, head)
  assert.equal(undone.undone.parent, before)
  assert.equal(undone.undone.branchName, 'main')
  assert.equal(undone.undone.policy, 'rejected')
  assert.equal(undone.status.status.branch.oid, before)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), before)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), before)
  assert.equal((await git(repo, ['rev-parse', 'refs/remotes/origin/main'])).stdout.trim(), before)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip)
  assert.equal((await git(repo, ['cat-file', '-t', head])).stdout.trim(), 'commit', 'undo must not rewrite or delete history objects')
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeUndo)

  // Soft-reset equivalence: all committed content stays in the index, while
  // the previously unselected worktree edit remains unstaged. The user can
  // unstage an excluded file and commit only the remaining selected files.
  const statusLines = (await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout.trim().split('\n').sort()
  assert.deepEqual(statusLines, [' M d.txt', 'A  c.txt', 'M  a.txt', 'M  b.txt'].sort())
  assert.deepEqual((await git(repo, ['diff', '--cached', '--name-only'])).stdout.trim().split('\n').sort(), ['a.txt', 'b.txt', 'c.txt'])
  assert.deepEqual((await git(repo, ['diff', '--name-only'])).stdout.trim().split('\n'), ['d.txt'])

  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, undo.confirmation), (error) => error.code === 'UNDO_NOT_AVAILABLE')
  const cEntry = findEntry(undone.status, 'staged', 'c.txt')
  const unstagedC = await service.unstageFile('ws-test', repoId, 'staged', cEntry.key)
  assert.ok(unstagedC.status.status.entries.some((entry) => entry.kind === 'untracked' && entry.path === 'c.txt'))
  assert.equal(await readFile(join(repo, 'c.txt'), 'utf8'), 'new-c\n', 'unstage must keep the excluded file on disk')
  const afterUndo = await viewFor(service, repoId)
  const selected = [ref(findEntry(afterUndo, 'staged', 'a.txt')), ref(findEntry(afterUndo, 'staged', 'b.txt'))]
  const recommit = await service.commitSelected(
    'ws-test', repoId, 'selective commit after undo', afterUndo.status.branch.oid, afterUndo.status.stagedSnapshot, selected,
  )
  assert.equal(recommit.committed.oid, (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim())
  assert.deepEqual((await git(repo, ['show', '--name-only', '--format=', 'HEAD'])).stdout.trim().split('\n').sort(), ['a.txt', 'b.txt'])
  assert.equal(await readFile(join(repo, 'c.txt'), 'utf8'), 'new-c\n')
  assert.equal(await readFile(join(repo, 'd.txt'), 'utf8'), 'local-d\n')
})

test('rejected-push undo refuses a workflow, a changed branch, and a moved HEAD without changing worktree or index', async (t) => {
  const { remote, repo, service, repoId } = await setupPushedRepo(t)
  const { head, undo } = await stageAndRejectNonFastForward(service, repoId, repo, remote, t)
  const beforeUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt'])

  // Pending special Git operation marker blocks the undo.
  await write(join(repo, '.git', 'MERGE_HEAD'), head + '\n')
  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, undo.confirmation), (error) => error.code === 'UNDO_BLOCKED_WORKFLOW')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), head)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeUndo)
  await rm(join(repo, '.git', 'MERGE_HEAD'))

  // A named branch change at the same OID is not the recorded branch.
  await git(repo, ['checkout', '-q', '-b', 'other'])
  const beforeBranchUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, undo.confirmation), (error) => error.code === 'UNDO_STATE_CHANGED')
  assert.equal((await git(repo, ['symbolic-ref', '--short', 'HEAD'])).stdout.trim(), 'other')
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), head)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/other'])).stdout.trim(), head)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeBranchUndo)
  await git(repo, ['checkout', '-q', 'main'])

  // A new external commit changes the original OID; the old ticket is refused.
  await git(repo, ['commit', '--allow-empty', '-q', '-m', 'external head move'])
  const externalHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  const beforeStaleUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  await assert.rejects(() => service.undoLocalCommit('ws-test', repoId, head, undo.confirmation), (error) => error.code === 'UNDO_STATE_CHANGED')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), externalHead)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), externalHead)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeStaleUndo)
})

test('undo failure from reference-transaction rejection preserves HEAD, index, and worktree and can be retried safely', async (t) => {
  const { remote, repo, service, repoId } = await setupPushedRepo(t)
  const { head, before, undo } = await stageAndRejectNonFastForward(service, repoId, repo, remote, t)
  const beforeUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  const hook = join(repo, '.git', 'hooks', 'reference-transaction')
  await write(hook, '#!/bin/sh\nif [ "$1" = "prepared" ]; then exit 1; fi\nexit 0\n')
  await chmod(hook, 0o755)
  await assert.rejects(
    () => service.undoLocalCommit('ws-test', repoId, head, undo.confirmation),
    (error) => error.code === 'UNDO_UPDATE_REJECTED' && /ref|permission/i.test(error.message),
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), head)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), head)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeUndo)
  await rm(hook)
  const undone = await service.undoLocalCommit('ws-test', repoId, head, undo.confirmation)
  assert.equal(undone.undone.parent, before)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), before)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt']), beforeUndo)
})

test('history undo reissues a fresh server ticket after service reopen, checks local tracking refs, and performs no fetch or push', async (t) => {
  const { root, remote, repo, service: firstService, repoId } = await setupPushedRepo(t, { 'a.txt': 'base-a\n', 'b.txt': 'base-b\n', 'c.txt': 'base-c\n', 'd.txt': 'base-d\n' })
  const base = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  const localTrackingRef = 'refs/remotes/origin/main'
  const remoteTip = await advanceRemote(t, remote)

  // A local single-parent commit ahead of the stale local tracking ref,
  // plus staged and unstaged edits layered on top of it.
  await write(join(repo, 'a.txt'), 'local-a-committed\n')
  await git(repo, ['add', '--', 'a.txt'])
  await git(repo, ['commit', '-q', '-m', 'local ahead commit'])
  const localHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal((await git(repo, ['rev-list', '--parents', '-n', '1', localHead])).stdout.trim(), `${localHead} ${base}`)
  await write(join(repo, 'b.txt'), 'local-b-staged\n')
  await git(repo, ['add', '--', 'b.txt'])
  await write(join(repo, 'c.txt'), 'local-c-unstaged\n')
  await write(join(repo, 'new.txt'), 'untracked-preserved\n')
  const beforeUndo = await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'new.txt'])

  // A push attempt would run this marker; history undo must not attempt one.
  const pushMarker = join(root, 'pre-push-ran')
  const prePush = join(repo, '.git', 'hooks', 'pre-push')
  await write(prePush, `#!/bin/sh\necho ran > '${pushMarker}'\nexit 1\n`)
  await chmod(prePush, 0o755)

  const firstLog = await firstService.log('ws-test', repoId)
  assert.equal(firstLog.headUndo.eligible, true)
  assert.equal(firstLog.headUndo.reason, null)
  assert.equal(firstLog.headUndo.commit, localHead)
  assert.equal(firstLog.headUndo.branchName, 'main')
  assert.equal(firstLog.headUndo.parentShortOid, base.slice(0, 7))
  assert.match(firstLog.headUndo.confirmation, /^[0-9a-f]{64}$/)
  assert.equal(JSON.stringify(firstLog.headUndo).includes(root), false)
  assert.equal((await git(repo, ['rev-parse', localTrackingRef])).stdout.trim(), base)
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip)
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'new.txt']), beforeUndo)

  // A brand-new service session cannot reuse the previous ticket; it reads a
  // fresh history ticket and accepts that fresh ticket instead.
  const reopenedService = serviceFor(root)
  await assert.rejects(
    () => reopenedService.undoLocalCommit('ws-test', repoId, localHead, firstLog.headUndo.confirmation),
    (error) => error.code === 'UNDO_NOT_AVAILABLE',
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), localHead)
  const freshLog = await reopenedService.log('ws-test', repoId)
  assert.equal(freshLog.headUndo.eligible, true)
  assert.notEqual(freshLog.headUndo.confirmation, firstLog.headUndo.confirmation)
  const undone = await reopenedService.undoLocalCommit('ws-test', repoId, localHead, freshLog.headUndo.confirmation)
  assert.equal(undone.undone.policy, 'history')
  assert.equal(undone.undone.commit, localHead)
  assert.equal(undone.undone.parent, base)
  assert.equal(undone.undone.branchName, 'main')
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), base)
  assert.equal((await git(repo, ['rev-parse', 'refs/heads/main'])).stdout.trim(), base)
  assert.equal((await git(repo, ['rev-parse', localTrackingRef])).stdout.trim(), base, 'history undo must not fetch the remote advance')
  assert.equal((await git(remote, ['rev-parse', 'refs/heads/main'])).stdout.trim(), remoteTip, 'history undo must not push')
  await assert.rejects(() => readFile(pushMarker), 'history undo must not invoke a push hook')
  assertSnapshotEqual(await snapshot(repo, ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'new.txt']), beforeUndo)
  const statusLines = (await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout.trim().split('\n').sort()
  assert.deepEqual(statusLines, [' M c.txt', '?? new.txt', 'M  a.txt', 'M  b.txt'].sort())
  const afterLog = await reopenedService.log('ws-test', repoId)
  assert.equal(afterLog.headUndo.eligible, false)
  assert.equal(afterLog.headUndo.reason, 'not-ahead')
  assert.equal('confirmation' in afterLog.headUndo, false)
})

test('history explains ineligible HEADs: no tracking ref, no upstream, detached, workflow, and non-single-parent merge', async (t) => {
  const { repo, service, repoId } = await setupPushedRepo(t)
  const base = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()

  const initial = await service.log('ws-test', repoId)
  assert.equal(initial.headUndo.eligible, false)
  assert.equal(initial.headUndo.reason, 'not-ahead')
  assert.equal('confirmation' in initial.headUndo, false)

  await git(repo, ['update-ref', '-d', 'refs/remotes/origin/main'])
  const noTracking = await service.log('ws-test', repoId)
  assert.equal(noTracking.headUndo.eligible, false)
  assert.equal(noTracking.headUndo.reason, 'no-tracking-ref')
  assert.equal('confirmation' in noTracking.headUndo, false)

  await git(repo, ['fetch', '-q', 'origin'])
  assert.equal((await git(repo, ['rev-parse', 'refs/remotes/origin/main'])).stdout.trim(), base)
  await git(repo, ['branch', '--unset-upstream'])
  const noUpstream = await service.log('ws-test', repoId)
  assert.equal(noUpstream.headUndo.eligible, false)
  assert.equal(noUpstream.headUndo.reason, 'no-upstream')
  await git(repo, ['branch', '--set-upstream-to=origin/main', 'main'])

  await git(repo, ['checkout', '-q', '--detach'])
  const detached = await service.log('ws-test', repoId)
  assert.equal(detached.headUndo.eligible, false)
  assert.equal(detached.headUndo.reason, 'detached')
  await git(repo, ['checkout', '-q', 'main'])

  await write(join(repo, '.git', 'MERGE_HEAD'), base + '\n')
  const workflow = await service.log('ws-test', repoId)
  assert.equal(workflow.headUndo.eligible, false)
  assert.equal(workflow.headUndo.reason, 'workflow')
  await rm(join(repo, '.git', 'MERGE_HEAD'))

  // Make a real single-parent local commit so only the merge case is tested.
  await write(join(repo, 'a.txt'), 'local ahead for merge check\n')
  await git(repo, ['add', '--', 'a.txt'])
  await git(repo, ['commit', '-q', '-m', 'local ahead'])
  const ahead = await service.log('ws-test', repoId)
  assert.equal(ahead.headUndo.eligible, true)
  await git(repo, ['checkout', '-q', '-b', 'side', base])
  await write(join(repo, 'side.txt'), 'side branch\n')
  await git(repo, ['add', '--', 'side.txt'])
  await git(repo, ['commit', '-q', '-m', 'side commit'])
  await git(repo, ['checkout', '-q', 'main'])
  await git(repo, ['merge', '-q', '--no-ff', 'side', '-m', 'merge side'])
  const mergeHead = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  assert.equal((await git(repo, ['rev-list', '--parents', '-n', '1', mergeHead])).stdout.trim().split(' ').length, 3)
  const merge = await service.log('ws-test', repoId)
  assert.equal(merge.headUndo.eligible, false)
  assert.equal(merge.headUndo.reason, 'not-single-parent')
  assert.equal('confirmation' in merge.headUndo, false)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), mergeHead)
})
