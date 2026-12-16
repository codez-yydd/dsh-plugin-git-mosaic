import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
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
  assert.ok(entry, `missing ${kind} entry for ${path}; got ${view.status.entries.map((item) => `${item.kind}:${item.path}`).join(',')}`)
  return entry
}
async function viewFor(service, root, repoId) {
  return (await service.scan('ws-test', { fresh: true })).repositories.find((repo) => repo.id === repoId)
}
async function head(repo) { return (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim() }
async function status(repo) { return (await git(repo, ['status', '--porcelain=v1', '--untracked-files=all'])).stdout }

test('commitSelected commits staged, tracked worktree, deletion and untracked snapshots while preserving unselected index and worktree layers', async (t) => {
  const root = await makeRoot(t)
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  await initRepo(alpha, {
    'staged.txt': 'base\n', 'unstaged.txt': 'base\n', 'mixed.txt': 'base\n',
    'delete.txt': 'remove me\n', 'keep-staged.txt': 'base\n', 'keep-unstaged.txt': 'base\n',
  })
  await initRepo(beta, { 'beta.txt': 'base\n' })
  const service = serviceFor(root)
  const scan = await service.scan('ws-test', { fresh: true })
  const alphaId = scan.repositories.find((repo) => repo.name === 'alpha').id
  const betaId = scan.repositories.find((repo) => repo.name === 'beta').id
  await write(join(alpha, 'staged.txt'), 'base\nstaged snapshot\n')
  await write(join(alpha, 'keep-staged.txt'), 'base\nkept staged\n')
  await git(alpha, ['add', '--', 'staged.txt', 'keep-staged.txt'])
  await write(join(alpha, 'mixed.txt'), 'base\nstaged part\n')
  await git(alpha, ['add', '--', 'mixed.txt'])
  await write(join(alpha, 'mixed.txt'), 'base\nstaged part\nworktree layer\n')
  await write(join(alpha, 'unstaged.txt'), 'base\nfull worktree version\n')
  await rm(join(alpha, 'delete.txt'))
  await write(join(alpha, 'keep-unstaged.txt'), 'base\nkept unstaged\n')
  await write(join(alpha, 'new file.txt'), 'untracked snapshot\n')
  await write(join(beta, 'beta.txt'), 'base\nother repo change\n')
  const betaHeadBefore = await head(beta)

  const view = await viewFor(service, root, alphaId)
  const selected = [
    ref(findEntry(view, 'staged', 'staged.txt')),
    ref(findEntry(view, 'staged', 'mixed.txt')),
    ref(findEntry(view, 'unstaged', 'unstaged.txt')),
    ref(findEntry(view, 'unstaged', 'delete.txt')),
    ref(findEntry(view, 'untracked', 'new file.txt')),
  ]
  const before = await head(alpha)
  const result = await service.commitSelected('ws-test', alphaId, 'direct mixed snapshot commit', before, view.status.stagedSnapshot, selected)
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.committed.oid, await head(alpha))
  assert.notEqual(result.committed.oid, before)
  assert.equal(result.committed.fileCount, 5)
  assert.deepEqual((await git(alpha, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n').sort(), ['delete.txt', 'mixed.txt', 'new file.txt', 'staged.txt', 'unstaged.txt'])
  assert.equal((await git(alpha, ['show', 'HEAD:staged.txt'])).stdout, 'base\nstaged snapshot\n')
  assert.equal((await git(alpha, ['show', 'HEAD:mixed.txt'])).stdout, 'base\nstaged part\n')
  assert.equal((await git(alpha, ['show', 'HEAD:unstaged.txt'])).stdout, 'base\nfull worktree version\n')
  assert.equal((await git(alpha, ['show', 'HEAD:new file.txt'])).stdout, 'untracked snapshot\n')
  await assert.rejects(() => git(alpha, ['show', 'HEAD:delete.txt']))
  assert.equal(await status(alpha), 'M  keep-staged.txt\n M keep-unstaged.txt\n M mixed.txt\n')
  assert.equal(await readFile(join(alpha, 'mixed.txt'), 'utf8'), 'base\nstaged part\nworktree layer\n')
  assert.equal((await git(alpha, ['ls-files', '--stage', '--', 'staged.txt', 'unstaged.txt', 'delete.txt', 'new file.txt'])).stdout.split('\n').filter(Boolean).length, 3)
  assert.equal((await git(alpha, ['diff', '--cached', '--name-only'])).stdout.trim(), 'keep-staged.txt')
  assert.equal((await git(alpha, ['diff', '--name-only'])).stdout.trim().split('\n').sort().join(','), 'keep-unstaged.txt,mixed.txt')
  assert.equal(await head(beta), betaHeadBefore)
  assert.match(await status(beta), /beta\.txt/)
  assert.deepEqual((await service.pushInfo('ws-test', alphaId)).remotes, [])
})

test('commitSelected worktree row commits complete current content of a mixed rm+edited file and clears only that path from real index', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'mixed.txt': 'base\n', 'keep-staged.txt': 'base\n', 'keep-unstaged.txt': 'base\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'mixed.txt'), 'base\nstaged layer\n')
  await git(repo, ['add', '--', 'mixed.txt'])
  await write(join(repo, 'mixed.txt'), 'base\nstaged layer\nworktree layer\n')
  await write(join(repo, 'keep-staged.txt'), 'base\nkept staged\n')
  await git(repo, ['add', '--', 'keep-staged.txt'])
  await write(join(repo, 'keep-unstaged.txt'), 'base\nkept unstaged\n')
  const view = await viewFor(service, root, repoId)
  const result = await service.commitSelected('ws-test', repoId, 'commit complete worktree file', view.status.branch.oid, view.status.stagedSnapshot, [ref(findEntry(view, 'unstaged', 'mixed.txt'))])
  assert.equal(result.indexSynchronized, true)
  assert.equal((await git(repo, ['show', 'HEAD:mixed.txt'])).stdout, 'base\nstaged layer\nworktree layer\n')
  assert.equal(await readFile(join(repo, 'mixed.txt'), 'utf8'), 'base\nstaged layer\nworktree layer\n')
  assert.equal(await status(repo), 'M  keep-staged.txt\n M keep-unstaged.txt\n')
})

test('porcelain RM worktree rename selection includes rename origin, updates real index, and rejects conflicting selections', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'old.txt': 'base line\nsecond\n', 'keep-staged.txt': 'base\n', 'keep-unstaged.txt': 'base\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await git(repo, ['mv', '--', 'old.txt', 'new.txt'])
  await write(join(repo, 'new.txt'), 'base line\nsecond edited in worktree\n')
  await write(join(repo, 'keep-staged.txt'), 'base\nkept staged\n')
  await git(repo, ['add', '--', 'keep-staged.txt'])
  await write(join(repo, 'keep-unstaged.txt'), 'base\nkept unstaged\n')
  let view = await viewFor(service, root, repoId)
  assert.ok(view.status.entries.some((entry) => entry.kind === 'staged' && entry.path === 'new.txt' && entry.oldPath === 'old.txt'))
  const unstagedRename = findEntry(view, 'unstaged', 'new.txt')
  assert.equal(unstagedRename.oldPath, 'old.txt')

  // A recreated old path is a distinct untracked selection, but selecting it
  // together with this worktree rename is ambiguous and must be refused.
  await write(join(repo, 'old.txt'), 'recreated at old path\n')
  view = await viewFor(service, root, repoId)
  const renamedUnstaged = findEntry(view, 'unstaged', 'new.txt')
  const untrackedOld = findEntry(view, 'untracked', 'old.txt')
  await assert.rejects(
    () => service.commitSelected('ws-test', repoId, 'conflict', view.status.branch.oid, view.status.stagedSnapshot, [ref(renamedUnstaged), ref(untrackedOld)]),
    (error) => error.code === 'SELECTION_CONFLICT',
  )
  await rm(join(repo, 'old.txt'))

  view = await viewFor(service, root, repoId)
  const result = await service.commitSelected('ws-test', repoId, 'commit worktree rename', view.status.branch.oid, view.status.stagedSnapshot, [ref(findEntry(view, 'unstaged', 'new.txt'))])
  assert.equal(result.indexSynchronized, true)
  assert.equal((await git(repo, ['show', 'HEAD:new.txt'])).stdout, 'base line\nsecond edited in worktree\n')
  await assert.rejects(() => git(repo, ['show', 'HEAD:old.txt']))
  assert.deepEqual((await git(repo, ['ls-files', '--', 'old.txt', 'new.txt'])).stdout.trim(), 'new.txt')
  assert.equal(await status(repo), 'M  keep-staged.txt\n M keep-unstaged.txt\n')
})

test('staged rename snapshot leaves worktree edits layered after direct commit', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'old.txt': 'base line\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await git(repo, ['mv', '--', 'old.txt', 'new.txt'])
  await write(join(repo, 'new.txt'), 'base line\nunstaged worktree edit\n')
  const view = await viewFor(service, root, repoId)
  const result = await service.commitSelected('ws-test', repoId, 'commit staged rename only', view.status.branch.oid, view.status.stagedSnapshot, [ref(findEntry(view, 'staged', 'new.txt'))])
  assert.equal(result.indexSynchronized, true)
  assert.equal((await git(repo, ['show', 'HEAD:new.txt'])).stdout, 'base line\n')
  assert.equal((await git(repo, ['show', '--format=', '--name-status', 'HEAD'])).stdout.trim(), 'R100\told.txt\tnew.txt')
  assert.equal(await status(repo), ' M new.txt\n')
  assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'base line\nunstaged worktree edit\n')
})

test('commitSelected handles unborn branch and mixed staged/unstaged selections', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, {})
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'first.txt'), 'first untracked\n')
  await write(join(repo, 'second.txt'), 'second staged\n')
  await git(repo, ['add', '--', 'second.txt'])
  const view = await viewFor(service, root, repoId)
  assert.equal(view.status.branch.oid, null)
  const result = await service.commitSelected('ws-test', repoId, 'root direct commit', null, view.status.stagedSnapshot, [ref(findEntry(view, 'untracked', 'first.txt'))])
  assert.equal(result.indexSynchronized, true)
  assert.equal(result.committed.parent, null)
  assert.equal((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim(), '1')
  assert.deepEqual((await git(repo, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n').sort(), ['first.txt'])
  assert.equal(await status(repo), 'A  second.txt\n')
  assert.equal(await readFile(join(repo, 'first.txt'), 'utf8'), 'first untracked\n')
  assert.equal((await git(repo, ['ls-files', '--', 'first.txt', 'second.txt'])).stdout.trim().split('\n').sort().join(','), 'first.txt,second.txt')
})

test('commitSelected validates conflicts, hook rejection, foreign index lock, and cancellation without mutating real index or HEAD', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'a.txt': 'base\n', 'b.txt': 'base\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'a.txt'), 'base\nstaged a\n')
  await git(repo, ['add', '--', 'a.txt'])
  await write(join(repo, 'a.txt'), 'base\nstaged a\nworktree a\n')
  await write(join(repo, 'b.txt'), 'base\nworktree b\n')
  let view = await viewFor(service, root, repoId)
  const stagedA = ref(findEntry(view, 'staged', 'a.txt'))
  const unstagedB = ref(findEntry(view, 'unstaged', 'b.txt'))
  const headBefore = await head(repo)
  const indexBefore = await readFile(join(repo, '.git', 'index'))

  await assert.rejects(
    () => service.commitSelected('ws-test', repoId, 'both sources', headBefore, view.status.stagedSnapshot, [stagedA, ref(findEntry(view, 'unstaged', 'a.txt'))]),
    (error) => error.code === 'SELECTION_CONFLICT',
  )
  await assert.rejects(
    () => service.commitSelected('ws-test', repoId, 'stale snapshot', headBefore, '0'.repeat(64), [stagedA]),
    (error) => error.code === 'STALE_INDEX',
  )

  // Foreign index.lock must be preserved untouched and no commit may happen.
  const lockPath = join(repo, '.git', 'index.lock')
  await write(lockPath, 'foreign lock sentinel\n')
  await assert.rejects(
    () => service.commitSelected('ws-test', repoId, 'blocked by foreign lock', headBefore, view.status.stagedSnapshot, [stagedA]),
    (error) => error.code === 'INDEX_BUSY',
  )
  assert.equal(await readFile(lockPath, 'utf8'), 'foreign lock sentinel\n')
  assert.equal(await head(repo), headBefore)
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  await rm(lockPath)

  // A rejecting pre-commit hook leaves no commit, no changed index, and no lock.
  const hookPath = join(repo, '.git', 'hooks', 'pre-commit')
  await mkdir(join(repo, '.git', 'hooks'), { recursive: true })
  await write(hookPath, '#!/bin/sh\nexit 1\n')
  await chmod(hookPath, 0o755)
  await assert.rejects(
    () => service.commitSelected('ws-test', repoId, 'hook rejects', headBefore, view.status.stagedSnapshot, [stagedA]),
    (error) => error.code === 'GIT_FAILED',
  )
  assert.equal(await head(repo), headBefore)
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  await assert.rejects(() => readFile(lockPath))

  // Cancellation while the hook is running also leaves everything unchanged.
  const marker = join(root, 'hook-started')
  await write(hookPath, `#!/bin/sh\necho started > '${marker}'\nsleep 2\nexit 0\n`)
  await chmod(hookPath, 0o755)
  const controller = new AbortController()
  const pending = service.commitSelected('ws-test', repoId, 'cancelled commit', headBefore, view.status.stagedSnapshot, [stagedA], { signal: controller.signal })
  let sawMarker = false
  for (let i = 0; i < 40; i++) {
    try { await readFile(marker); sawMarker = true; break } catch { await new Promise((resolve) => setTimeout(resolve, 50)) }
  }
  assert.equal(sawMarker, true, 'pre-commit hook should start before cancellation')
  controller.abort()
  await assert.rejects(() => pending, (error) => error.code === 'ABORTED')
  assert.equal(await head(repo), headBefore)
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  await assert.rejects(() => readFile(lockPath))
  await rm(hookPath)

  // A file replaced by a directory commits only the selected tracked deletion,
  // never the unselected subtree that `git add -A -- path` would otherwise take.
  await rm(join(repo, 'b.txt'))
  await write(join(repo, 'a.txt'), 'base\nstaged a\nworktree a\n')
  // Restore a fresh selected deletion target in this repo.
  await rm(join(repo, 'b.txt'), { force: true })
  await git(repo, ['add', '-A', '--', 'b.txt'])
  await git(repo, ['commit', '-q', '-m', 'stage b deletion'])
  await write(join(repo, 'b.txt'), 'tracked file to become directory\n')
  await git(repo, ['add', '--', 'b.txt'])
  await git(repo, ['commit', '-q', '-m', 'restore b'])
  await rm(join(repo, 'b.txt'))
  await mkdir(join(repo, 'b.txt'))
  await write(join(repo, 'b.txt', 'unselected-child.txt'), 'must stay untracked\n')
  view = await viewFor(service, root, repoId)
  const deletion = findEntry(view, 'unstaged', 'b.txt')
  const dirCommit = await service.commitSelected('ws-test', repoId, 'delete tracked file only', view.status.branch.oid, view.status.stagedSnapshot, [ref(deletion)])
  assert.equal(dirCommit.indexSynchronized, true)
  await assert.rejects(() => git(repo, ['show', 'HEAD:b.txt']))
  await assert.rejects(() => git(repo, ['show', 'HEAD:b.txt/unselected-child.txt']))
  assert.equal((await git(repo, ['ls-files', '--', 'b.txt', 'b.txt/unselected-child.txt'])).stdout.trim(), '')
  assert.equal(await readFile(join(repo, 'b.txt', 'unselected-child.txt'), 'utf8'), 'must stay untracked\n')
  assert.equal(await status(repo), ' M a.txt\n?? b.txt/unselected-child.txt\n')
})

test('commitSelected preserves a commit that a post-commit hook already created before timeout, syncs index, and returns an explicit warning', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'repo')
  await initRepo(repo, { 'a.txt': 'base\n', 'b.txt': 'base\n' })
  const service = serviceFor(root, { writeTimeoutMs: 1200 })
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'a.txt'), 'base\nworktree change\n')
  await write(join(repo, 'keep.txt'), 'untracked keep\n')
  const view = await viewFor(service, root, repoId)
  const before = view.status.branch.oid
  const hookPath = join(repo, '.git', 'hooks', 'post-commit')
  await mkdir(join(repo, '.git', 'hooks'), { recursive: true })
  await write(hookPath, '#!/bin/sh\nsleep 3\nexit 0\n')
  await chmod(hookPath, 0o755)
  const result = await service.commitSelected('ws-test', repoId, 'commit before post hook timeout', before, view.status.stagedSnapshot, [ref(findEntry(view, 'unstaged', 'a.txt'))])
  const after = await head(repo)
  assert.notEqual(after, before)
  assert.equal(result.committed.oid, after)
  assert.equal(result.committed.warning?.code, 'COMMIT_HOOK_INTERRUPTED')
  assert.equal(result.indexSynchronized, true)
  assert.equal(await status(repo), '?? keep.txt\n')
  await assert.rejects(() => readFile(join(repo, 'repo', '.git', 'index.lock')))
})
