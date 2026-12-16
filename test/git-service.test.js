import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createGitMosaicService } from '../lib/git-service.js'
import { createRegistry, git, initRepo, makeRoot, write } from './helpers.js'

function serviceFor(workspacePath, id = 'ws-test', options = {}) {
  const workspace = { id, title: 'Test workspace', path: workspacePath }
  return createGitMosaicService({
    workspaceRegistry: createRegistry([workspace]),
    limits: { statusCacheMs: 0, ...options },
  })
}

async function commitCount(repo) {
  return Number((await git(repo, ['rev-list', '--count', 'HEAD'])).stdout.trim())
}

function stagedSelection(view) {
  return view.status.entries.filter((entry) => entry.kind === 'staged').map((entry) => ({ group: 'staged', key: entry.key }))
}

test('discovers direct child repositories in a non-Git parent, ignoring non-repos and symlinks', async (t) => {
  const root = await makeRoot(t)
  const outside = await makeRoot(t, 'gm-outside-')
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  await initRepo(alpha)
  await initRepo(beta)
  await mkdir(join(root, 'not-a-repository'))
  await write(join(root, 'plain.txt'), 'plain\n')
  const outsideRepo = join(outside, 'escaped')
  await initRepo(outsideRepo)
  await symlink(outsideRepo, join(root, 'linked-repo'))

  const service = serviceFor(root)
  const scan = await service.scan('ws-test', { fresh: true })
  assert.deepEqual(scan.repositories.map((repo) => repo.name), ['alpha', 'beta'])
  assert.equal(scan.truncated, false)
  for (const repo of scan.repositories) {
    assert.equal(repo.error, null)
    assert.equal(repo.status.branch.name, 'main')
    assert.equal(repo.status.counts.total, 0)
    assert.match(repo.status.stagedSnapshot, /^[0-9a-f]{64}$/)
    assert.equal('path' in repo, false, 'absolute repository paths must not be sent to the browser')
  }

  // A normal single-repository workspace is also supported.
  const single = serviceFor(alpha, 'ws-single')
  const singleScan = await single.scan('ws-single', { fresh: true })
  assert.equal(singleScan.repositories.length, 1)
  assert.equal(singleScan.repositories[0].relativePath, '.')
  assert.equal(singleScan.repositories[0].name, 'alpha')
})

test('porcelain v2 status, per-group diffs, untracked text, binary and symlink safety', async (t) => {
  const root = await makeRoot(t)
  const outside = await makeRoot(t, 'gm-outside-')
  const repo = join(root, 'alpha')
  await initRepo(repo, {
    'tracked.txt': 'base\n',
    'old.txt': 'old content\n',
  })
  const service = serviceFor(root, 'ws-test', { untrackedMaxBytes: 1024, diffMaxBytes: 1024 * 1024 })
  let scan = await service.scan('ws-test', { fresh: true })
  const repoId = scan.repositories[0].id

  await write(join(repo, 'tracked.txt'), 'base\nstaged line\n')
  await git(repo, ['add', '--', 'tracked.txt'])
  await write(join(repo, 'tracked.txt'), 'base\nstaged line\nunstaged line\n')
  await git(repo, ['mv', '--', 'old.txt', 'renamed file.txt'])
  await write(join(repo, 'renamed file.txt'), 'old content\nafter rename\n')
  await write(join(repo, 'new file.txt'), 'untracked one\nuntracked two\n')
  await writeFile(join(repo, 'binary.bin'), Buffer.from([0, 1, 2, 3, 0, 255]))
  const outsideSecret = join(outside, 'secret.txt')
  await write(outsideSecret, 'OUTSIDE_SECRET_DO_NOT_READ\n')
  await symlink(outsideSecret, join(repo, 'link-out'))
  await write(join(repo, 'large.txt'), 'x'.repeat(2048))

  scan = await service.scan('ws-test', { fresh: true })
  const view = scan.repositories[0]
  assert.equal(view.error, null)
  assert.deepEqual(view.status.counts, { total: 6, staged: 2, unstaged: 2, untracked: 4, conflicts: 0 })
  assert.equal(view.status.branch.name, 'main')
  assert.equal(view.status.branch.oid, (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim())

  const staged = await service.diffEntry('ws-test', repoId, 'staged', 'tracked.txt')
  assert.equal(staged.kind, 'text')
  assert.match(staged.patch, /\+staged line/)
  assert.doesNotMatch(staged.patch, /\+unstaged line/)
  const unstaged = await service.diffEntry('ws-test', repoId, 'unstaged', 'tracked.txt')
  assert.equal(unstaged.kind, 'text')
  assert.match(unstaged.patch, /\+unstaged line/)
  assert.doesNotMatch(unstaged.patch, /\+staged line/)

  const renameStaged = await service.diffEntry('ws-test', repoId, 'staged', 'renamed file.txt')
  assert.match(renameStaged.patch, /rename from old\.txt/)
  assert.match(renameStaged.patch, /rename to renamed file\.txt/)
  const renameUnstaged = await service.diffEntry('ws-test', repoId, 'unstaged', 'renamed file.txt')
  assert.match(renameUnstaged.patch, /\+after rename/)

  const untracked = await service.diffEntry('ws-test', repoId, 'untracked', 'new file.txt')
  assert.deepEqual(untracked, { kind: 'untracked-text', content: 'untracked one\nuntracked two\n' })
  const binary = await service.diffEntry('ws-test', repoId, 'untracked', 'binary.bin')
  assert.equal(binary.kind, 'binary')
  const large = await service.diffEntry('ws-test', repoId, 'untracked', 'large.txt')
  assert.equal(large.kind, 'too-large')
  const symlinkDiff = await service.diffEntry('ws-test', repoId, 'untracked', 'link-out')
  assert.equal(symlinkDiff.kind, 'symlink')
  assert.equal(JSON.stringify(symlinkDiff).includes('OUTSIDE_SECRET'), false)

  await assert.rejects(
    () => service.diffEntry('ws-test', repoId, 'staged', 'does-not-exist.txt'),
    (error) => error.code === 'ENTRY_MISSING' && error.status === 409,
  )
})

test('file-level stage and unstage handle untracked, mixed and rename entries', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'tracked.txt': 'one\n', 'old name.txt': 'move me\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'tracked.txt'), 'one\ntwo\n')
  await write(join(repo, 'new.txt'), 'new\n')

  let result = await service.stageFile('ws-test', repoId, 'untracked', 'new.txt')
  assert.equal(result.status.status.counts.staged, 1)
  assert.equal(result.status.status.counts.untracked, 0)
  result = await service.unstageFile('ws-test', repoId, 'staged', 'new.txt')
  assert.equal(result.status.status.counts.staged, 0)
  assert.equal(result.status.status.counts.untracked, 1)

  result = await service.stageAll('ws-test', repoId)
  assert.equal(result.status.status.entries.filter((entry) => entry.kind === 'staged').length, 2)
  assert.equal(result.status.status.counts.unstaged, 0)
  result = await service.unstageAll('ws-test', repoId)
  assert.equal(result.status.status.counts.staged, 0)
  assert.equal(result.status.status.counts.unstaged, 1)
  assert.equal(result.status.status.counts.untracked, 1)

  await git(repo, ['mv', '--', 'old name.txt', 'new name.txt'])
  result = await service.unstageFile('ws-test', repoId, 'staged', 'new name.txt')
  assert.equal(result.status.status.counts.staged, 0)
  assert.ok(result.status.status.entries.some((entry) => entry.kind === 'unstaged' && entry.path === 'old name.txt' && entry.status === 'D'))
  assert.ok(result.status.status.entries.some((entry) => entry.kind === 'untracked' && entry.path === 'new name.txt'))

  await assert.rejects(
    () => service.stageFile('ws-test', repoId, 'staged', 'tracked.txt'),
    (error) => error.code === 'VALIDATION',
  )
  await assert.rejects(
    () => service.unstageFile('ws-test', repoId, 'unstaged', 'tracked.txt'),
    (error) => error.code === 'VALIDATION',
  )
})

test('two temporary repositories: commit contains only the selected staged file; other repo and unstaged file stay untouched', async (t) => {
  const root = await makeRoot(t)
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  await initRepo(alpha, { 'a-selected.txt': 'base\n', 'a-unstaged.txt': 'base\n' })
  await initRepo(beta, { 'b-staged.txt': 'base\n' })
  const service = serviceFor(root, 'ws-test', { statusCacheMs: 700 })
  const scan = await service.scan('ws-test', { fresh: true })
  const alphaId = scan.repositories.find((repo) => repo.name === 'alpha').id
  const betaId = scan.repositories.find((repo) => repo.name === 'beta').id
  const alphaBefore = (await git(alpha, ['rev-parse', 'HEAD'])).stdout.trim()
  const betaBefore = (await git(beta, ['rev-parse', 'HEAD'])).stdout.trim()
  const betaContentBefore = (await git(beta, ['show', 'HEAD:b-staged.txt'])).stdout

  await write(join(alpha, 'a-selected.txt'), 'base\nselected change\n')
  await write(join(alpha, 'a-unstaged.txt'), 'base\nunstaged change\n')
  await write(join(beta, 'b-staged.txt'), 'base\nbeta staged change\n')
  await service.stageFile('ws-test', alphaId, 'unstaged', 'a-selected.txt')
  await service.stageFile('ws-test', betaId, 'unstaged', 'b-staged.txt')
  const alphaView = (await service.scan('ws-test', { fresh: true })).repositories.find((repo) => repo.id === alphaId)
  const betaViewBefore = (await service.scan('ws-test', { fresh: true })).repositories.find((repo) => repo.id === betaId)
  assert.equal(alphaView.status.counts.staged, 1)
  assert.equal(alphaView.status.counts.unstaged, 1)
  assert.equal(betaViewBefore.status.counts.staged, 1)

  const committed = await service.commit(
    'ws-test',
    alphaId,
    'alpha selected file only',
    alphaView.status.branch.oid,
    alphaView.status.stagedSnapshot,
    stagedSelection(alphaView),
  )
  assert.equal(committed.refreshError, undefined)
  assert.equal(committed.committed.subject, 'alpha selected file only')
  assert.notEqual(committed.status.status.branch.oid, alphaBefore)
  assert.equal(await commitCount(alpha), 2)
  assert.equal(await commitCount(beta), 1)
  assert.equal((await git(alpha, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim(), 'a-selected.txt')
  assert.equal(await readFile(join(alpha, 'a-selected.txt'), 'utf8'), 'base\nselected change\n')
  assert.equal(await readFile(join(alpha, 'a-unstaged.txt'), 'utf8'), 'base\nunstaged change\n')
  assert.match((await git(alpha, ['diff', '--', 'a-unstaged.txt'])).stdout, /\+unstaged change/)
  assert.equal((await git(beta, ['rev-parse', 'HEAD'])).stdout.trim(), betaBefore)
  assert.equal((await git(beta, ['show', 'HEAD:b-staged.txt'])).stdout, betaContentBefore)
  assert.equal(await readFile(join(beta, 'b-staged.txt'), 'utf8'), 'base\nbeta staged change\n')
  assert.match((await git(beta, ['diff', '--cached', '--', 'b-staged.txt'])).stdout, /\+beta staged change/)
})

test('commit rejects none, conflicts, stale HEAD and stale staged snapshot; after refresh it includes the newly confirmed stage', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'one.txt': 'one\n', 'two.txt': 'two\n', 'three.txt': 'three\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  let view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'nothing', view.status.branch.oid, view.status.stagedSnapshot, []),
    (error) => error.code === 'NOTHING_STAGED',
  )
  await write(join(repo, 'one.txt'), 'one changed\n')
  await assert.rejects(
    () => service.commit('ws-test', repoId, '   ', view.status.branch.oid, view.status.stagedSnapshot, []),
    (error) => error.code === 'MESSAGE_REQUIRED',
  )
  await service.stageFile('ws-test', repoId, 'unstaged', 'one.txt')
  view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  const displayedHead = view.status.branch.oid
  const displayedSnapshot = view.status.stagedSnapshot
  // An external tool stages a second file after the UI loaded its confirmation.
  await write(join(repo, 'two.txt'), 'two changed externally\n')
  await git(repo, ['add', '--', 'two.txt'])
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'stale attempt', displayedHead, displayedSnapshot, []),
    (error) => error.code === 'STALE_INDEX',
  )
  assert.equal(await commitCount(repo), 1)

  view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.notEqual(view.status.stagedSnapshot, displayedSnapshot)
  // An external commit also invalidates the old HEAD.
  await git(repo, ['commit', '-q', '-m', 'external commit'])
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'stale head', displayedHead, view.status.stagedSnapshot, []),
    (error) => error.code === 'STALE_HEAD',
  )

  await write(join(repo, 'three.txt'), 'three changed\n')
  await service.stageFile('ws-test', repoId, 'unstaged', 'three.txt')
  view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  await service.commit('ws-test', repoId, 'fresh confirmation', view.status.branch.oid, view.status.stagedSnapshot, stagedSelection(view))
  assert.equal((await git(repo, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n').sort().join(','), 'three.txt')
  assert.equal(await commitCount(repo), 3)
})

test('duplicate concurrent writes are rejected, including through a second workspace alias for the same canonical repo', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'file.txt': 'base\n' })
  await mkdir(join(repo, '.git', 'hooks'), { recursive: true })
  const sentinel = join(root, 'hook-started')
  const hookPath = join(repo, '.git', 'hooks', 'pre-commit')
  await write(hookPath, `#!/bin/sh\necho started > '${sentinel}'\nsleep 0.5\nexit 0\n`)
  await chmod(hookPath, 0o755)
  const registry = createRegistry([
    { id: 'ws-a', title: 'Alias A', path: repo },
    { id: 'ws-b', title: 'Alias B', path: repo },
  ])
  const service = createGitMosaicService({ workspaceRegistry: registry, limits: { statusCacheMs: 0 } })
  const repoA = (await service.scan('ws-a', { fresh: true })).repositories[0].id
  const repoB = (await service.scan('ws-b', { fresh: true })).repositories[0].id
  await write(join(repo, 'file.txt'), 'base\nchanged\n')
  await service.stageFile('ws-a', repoA, 'unstaged', 'file.txt')
  const view = (await service.scan('ws-a', { fresh: true })).repositories[0]

  const first = service.commit('ws-a', repoA, 'only once', view.status.branch.oid, view.status.stagedSnapshot, stagedSelection(view))
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await readFile(sentinel, 'utf8')).startsWith('started')) break
    } catch {
      // Hook has not started yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  await assert.rejects(
    () => service.commit('ws-a', repoA, 'only once', view.status.branch.oid, view.status.stagedSnapshot, stagedSelection(view)),
    (error) => error.code === 'REPO_BUSY',
  )
  await assert.rejects(
    () => service.commit('ws-b', repoB, 'alias duplicate', view.status.branch.oid, view.status.stagedSnapshot, stagedSelection(view)),
    (error) => error.code === 'REPO_BUSY',
  )
  const result = await first
  assert.equal(result.committed.subject, 'only once')
  assert.equal(await commitCount(repo), 2)
})

test('merge conflict state is explicit and commit is locked until the Git workflow finishes', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'conflict.txt': 'base\n' })
  await git(repo, ['checkout', '-q', '-b', 'side'])
  await write(join(repo, 'conflict.txt'), 'side\n')
  await git(repo, ['commit', '-qam', 'side change'])
  await git(repo, ['checkout', '-q', 'main'])
  await write(join(repo, 'conflict.txt'), 'main\n')
  await git(repo, ['commit', '-qam', 'main change'])
  await assert.rejects(git(repo, ['merge', '--no-edit', 'side']))
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  let view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.deepEqual(view.status.inProgress, ['merge'])
  assert.equal(view.status.counts.conflicts, 1)
  const conflictEntry = view.status.entries.find((entry) => entry.kind === 'conflict')
  assert.equal(conflictEntry.path, 'conflict.txt')
  const headBefore = view.status.branch.oid
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'must not commit', headBefore, view.status.stagedSnapshot, []),
    (error) => error.code === 'WORKFLOW_IN_PROGRESS' && error.details.operations.includes('merge'),
  )

  await write(join(repo, 'conflict.txt'), 'resolved\n')
  let result = await service.stageFile('ws-test', repoId, 'conflict', 'conflict.txt')
  assert.equal(result.status.status.counts.conflicts, 0)
  assert.equal(result.status.status.counts.staged, 1)
  assert.deepEqual(result.status.status.inProgress, ['merge'])
  view = result.status
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'still merging', headBefore, view.status.stagedSnapshot, []),
    (error) => error.code === 'WORKFLOW_IN_PROGRESS',
  )
  await git(repo, ['commit', '-q', '--no-edit'])
  view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.deepEqual(view.status.inProgress, [])
  assert.notEqual(view.status.branch.oid, headBefore)
})

test('untrusted .git links are refused with a per-repo error; a genuine linked worktree is verified, pinned and usable', async (t) => {
  const base = await makeRoot(t)
  const outsideRepo = join(base, 'outside')
  await initRepo(outsideRepo, { 'outside.txt': 'outside\n' })
  const workspaceRoot = join(base, 'workspace')
  const good = join(workspaceRoot, 'good')
  const evil = join(workspaceRoot, 'evil-gitfile')
  const symlinkedGit = join(workspaceRoot, 'symlinked-git')
  await initRepo(good, { 'good.txt': 'good\n' })
  await mkdir(evil, { recursive: true })
  // A crafted gitfile pointing at another repository's Git dir must not be honored.
  await write(join(evil, '.git'), `gitdir: ${join(outsideRepo, '.git')}\n`)
  await write(join(evil, 'outside.txt'), 'looks like a worktree but is not\n')
  await mkdir(symlinkedGit, { recursive: true })
  await symlink(join(outsideRepo, '.git'), join(symlinkedGit, '.git'))

  const service = serviceFor(workspaceRoot)
  let scan = await service.scan('ws-test', { fresh: true })
  const byName = Object.fromEntries(scan.repositories.map((repo) => [repo.name, repo]))
  assert.equal(byName.good.error, null)
  assert.equal(byName['evil-gitfile'].error.code, 'UNTRUSTED_GITDIR')
  assert.equal(byName['symlinked-git'].error.code, 'UNTRUSTED_GITDIR')
  assert.equal(byName['evil-gitfile'].status, null)
  assert.equal((await readFile(join(outsideRepo, 'outside.txt'), 'utf8')), 'outside\n')

  // A real linked worktree inside the workspace is accepted.
  const main = join(base, 'main-repo')
  await initRepo(main, { 'shared.txt': 'shared\n' })
  const worktree = join(workspaceRoot, 'linked-worktree')
  await git(main, ['worktree', 'add', '-q', '-b', 'worktree-branch', worktree])
  const wtService = serviceFor(workspaceRoot)
  scan = await wtService.scan('ws-test', { fresh: true })
  const wt = scan.repositories.find((repo) => repo.name === 'linked-worktree')
  assert.equal(wt.error, null)
  assert.equal(wt.status.branch.name, 'worktree-branch')
  await write(join(worktree, 'shared.txt'), 'shared\nworktree edit\n')
  await write(join(worktree, 'added-in-worktree.txt'), 'new\n')
  const staged = await wtService.stageAll('ws-test', wt.id)
  assert.equal(staged.status.status.counts.staged, 2)
  const view = staged.status
  const committed = await wtService.commit(
    'ws-test',
    wt.id,
    'linked worktree commit',
    view.status.branch.oid,
    view.status.stagedSnapshot,
    stagedSelection(view),
  )
  assert.equal(committed.committed.subject, 'linked worktree commit')
  assert.match((await git(worktree, ['log', '-1', '--format=%s'])).stdout, /linked worktree commit/)
  assert.equal((await git(main, ['rev-parse', 'worktree-branch'])).stdout.trim(), committed.committed.oid)
})

test('Git Log and branches: multi-commit NUL parsing, refs, selected commit details and first-parent diff', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'gamma')
  await initRepo(repo, { 'README.md': 'base\n' })
  await write(join(repo, 'second.txt'), 'second\n')
  await git(repo, ['add', '--', 'second.txt'])
  await git(repo, ['commit', '-q', '-m', 'second commit'])
  await git(repo, ['tag', 'v1'])
  await git(repo, ['checkout', '-q', '-b', 'feature', 'HEAD~1'])
  await write(join(repo, 'feature.txt'), 'feature content\n')
  await git(repo, ['add', '--', 'feature.txt'])
  await git(repo, ['commit', '-q', '-m', 'feature commit'])
  await git(repo, ['checkout', '-q', 'main'])
  await git(repo, ['merge', '--no-ff', '-q', '-m', 'merge feature', 'feature'])
  await git(repo, ['tag', '-a', 'v2', '-m', 'annotated v2'])

  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  const log = await service.log('ws-test', repoId)
  assert.equal(log.commits.length, 4)
  assert.equal(log.truncated, false)
  const mergeCommit = log.commits.find((commit) => commit.subject === 'merge feature')
  assert.equal(mergeCommit.parents.length, 2)
  assert.equal(log.refs.locals.find((branch) => branch.name === 'main')?.current, true)
  assert.ok(log.refs.locals.some((branch) => branch.name === 'feature' && branch.commit))
  assert.deepEqual(log.refs.tags.map((tag) => tag.name).sort(), ['v1', 'v2'])
  const v2 = log.refs.tags.find((tag) => tag.name === 'v2')
  assert.equal(v2.commit, mergeCommit.oid)
  assert.ok(log.commits.every((commit) => commit.parents.every((parent) => /^[0-9a-f]{40,64}$/.test(parent))))

  const detail = await service.commitDetail('ws-test', repoId, mergeCommit.oid)
  assert.equal(detail.commit.subject, 'merge feature')
  assert.equal(detail.commit.parents.length, 2)
  assert.deepEqual(detail.files.map((file) => [file.path, file.status]), [['feature.txt', 'A']])
  const diff = await service.commitDiff('ws-test', repoId, mergeCommit.oid, 'feature.txt')
  assert.equal(diff.kind, 'text')
  assert.match(diff.patch, /\+feature content/)
  await assert.rejects(() => service.commitDetail('ws-test', repoId, 'f'.repeat(40)), (error) => error.code === 'COMMIT_NOT_FOUND')
  await assert.rejects(() => service.commitDetail('ws-test', repoId, 'not-a-sha'), (error) => error.code === 'INVALID_COMMIT')
  await assert.rejects(() => service.commitDiff('ws-test', repoId, mergeCommit.oid, 'missing.txt'), (error) => error.code === 'ENTRY_MISSING')

  const branches = await service.branches('ws-test', repoId)
  assert.deepEqual(branches.locals.map((branch) => branch.name).sort(), ['feature', 'main'])
  // Root commit details and diff work too.
  const initial = log.commits.find((commit) => commit.subject === 'initial')
  assert.ok(initial)
  const rootDetail = await service.commitDetail('ws-test', repoId, initial.oid)
  assert.deepEqual(rootDetail.files.map((file) => file.path), ['README.md'])
  const rootDiff = await service.commitDiff('ws-test', repoId, initial.oid, 'README.md')
  assert.match(rootDiff.patch, /\+base/)
})
