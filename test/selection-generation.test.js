import assert from 'node:assert/strict'
import { chmod, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { MosaicError } from '../lib/errors.js'
import { createGitMosaicService, isCredentialPath } from '../lib/git-service.js'
import { createRegistry, git, initRepo, makeRoot, write } from './helpers.js'

function ref(entry) {
  return { group: entry.kind, key: entry.key }
}

function findEntry(view, kind, path) {
  const entry = view.status.entries.find((candidate) => candidate.kind === kind && candidate.path === path)
  assert.ok(entry, `missing ${kind} entry for ${path}`)
  return entry
}

function serviceFor(root, generateText = undefined, limits = {}) {
  return createGitMosaicService({
    workspaceRegistry: createRegistry([{ id: 'ws-test', title: 'Test workspace', path: root }]),
    generateText,
    limits: { statusCacheMs: 0, ...limits },
  })
}

test('selected commit uses a private HEAD-based index, leaves unselected staged entries and worktree intact, and isolates other repositories', async (t) => {
  const root = await makeRoot(t)
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  await initRepo(alpha, {
    'pick-a.txt': 'base\n',
    'pick-b.txt': 'base\n',
    'keep-staged.txt': 'base\n',
    'mixed.txt': 'base\n',
    'delete-me.txt': 'remove only if selected\n',
    'not-selected.txt': 'base\n',
  })
  await initRepo(beta, { 'beta.txt': 'base\n' })
  const stubCalls = []
  const service = serviceFor(root, async (request) => {
    stubCalls.push(request)
    return { text: 'unused' }
  })
  const scan = await service.scan('ws-test', { fresh: true })
  const alphaId = scan.repositories.find((repo) => repo.name === 'alpha').id
  const betaId = scan.repositories.find((repo) => repo.name === 'beta').id
  const betaHeadBefore = (await git(beta, ['rev-parse', 'HEAD'])).stdout.trim()

  await write(join(alpha, 'pick-a.txt'), 'base\npick a staged\n')
  await write(join(alpha, 'pick-b.txt'), 'base\npick b staged\n')
  await write(join(alpha, 'keep-staged.txt'), 'base\nkeep staged\n')
  await write(join(alpha, 'mixed.txt'), 'base\nstaged part\n')
  await git(alpha, ['add', '--', 'pick-a.txt', 'pick-b.txt', 'keep-staged.txt', 'mixed.txt'])
  await git(alpha, ['rm', '-q', '--', 'delete-me.txt'])
  await write(join(alpha, 'mixed.txt'), 'base\nstaged part\nworktree part\n')
  await write(join(alpha, 'not-selected.txt'), 'base\nunstaged only\n')
  await write(join(alpha, 'untracked-pick.txt'), 'new untracked\n')
  await write(join(beta, 'beta.txt'), 'base\nbeta staged\n')
  await git(beta, ['add', '--', 'beta.txt'])

  const betaIndexBefore = await readFile(join(beta, '.git', 'index'))
  const alphaIndexBefore = await readFile(join(alpha, '.git', 'index'))
  const before = (await service.scan('ws-test', { fresh: true })).repositories
  const alphaView = before.find((repo) => repo.id === alphaId)
  const pickA = findEntry(alphaView, 'staged', 'pick-a.txt')
  const pickB = findEntry(alphaView, 'staged', 'pick-b.txt')
  const keepStaged = findEntry(alphaView, 'staged', 'keep-staged.txt')
  const stagedMixed = findEntry(alphaView, 'staged', 'mixed.txt')
  const unstagedMixed = findEntry(alphaView, 'unstaged', 'mixed.txt')
  const deleteMe = findEntry(alphaView, 'staged', 'delete-me.txt')

  // Host-side mutual exclusion for the same path, and commit requires staged rows.
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', alphaId, [ref(stagedMixed), ref(unstagedMixed)], 'en'),
    (error) => error.code === 'SELECTION_CONFLICT',
  )
  await assert.rejects(
    () => service.commit('ws-test', alphaId, 'must not commit unstaged', alphaView.status.branch.oid, alphaView.status.stagedSnapshot, [ref(unstagedMixed)]),
    (error) => error.code === 'STAGE_SELECTED_FIRST',
  )
  await assert.rejects(
    () => service.commit('ws-test', alphaId, 'duplicate', alphaView.status.branch.oid, alphaView.status.stagedSnapshot, [ref(pickA), ref(pickA)]),
    (error) => error.code === 'SELECTION_CONFLICT',
  )

  // Two selected staged snapshots; pick-b, keep-staged and the staged deletion stay unselected.
  const committed = await service.commit(
    'ws-test',
    alphaId,
    'selected two files only',
    alphaView.status.branch.oid,
    alphaView.status.stagedSnapshot,
    [ref(pickA), ref(stagedMixed)],
  )
  assert.equal(committed.committed.fileCount, 2)
  assert.deepEqual(
    (await git(alpha, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n').sort(),
    ['mixed.txt', 'pick-a.txt'],
  )
  assert.equal((await git(alpha, ['show', 'HEAD:mixed.txt'])).stdout, 'base\nstaged part\n')
  assert.equal(await readFile(join(alpha, 'mixed.txt'), 'utf8'), 'base\nstaged part\nworktree part\n')
  assert.equal(Buffer.compare(await readFile(join(alpha, '.git', 'index')), alphaIndexBefore), 0, 'real index bytes must stay unchanged')
  assert.equal(Buffer.compare(await readFile(join(beta, '.git', 'index')), betaIndexBefore), 0)
  assert.equal((await git(beta, ['rev-parse', 'HEAD'])).stdout.trim(), betaHeadBefore)
  assert.equal((await git(beta, ['show', 'HEAD:beta.txt'])).stdout, 'base\n')
  assert.match((await git(beta, ['diff', '--cached', '--', 'beta.txt'])).stdout, /\+beta staged/)
  assert.equal(stubCalls.length, 0, 'commit must never call the model')

  let after = (await service.scan('ws-test', { fresh: true })).repositories.find((repo) => repo.id === alphaId)
  const afterPaths = (kind) => after.status.entries.filter((entry) => entry.kind === kind).map((entry) => entry.path).sort()
  assert.deepEqual(afterPaths('staged'), ['delete-me.txt', 'keep-staged.txt', 'pick-b.txt'])
  assert.deepEqual(afterPaths('unstaged'), ['mixed.txt', 'not-selected.txt'])
  assert.deepEqual(afterPaths('untracked'), ['untracked-pick.txt'])
  assert.equal(await readFile(join(alpha, 'not-selected.txt'), 'utf8'), 'base\nunstaged only\n')
  assert.match((await git(alpha, ['diff', '--cached', '--', 'keep-staged.txt'])).stdout, /\+keep staged/)
  assert.match((await git(alpha, ['diff', '--cached', '--', 'pick-b.txt'])).stdout, /\+pick b staged/)
  assert.match((await git(alpha, ['diff', '--cached', '--', 'delete-me.txt'])).stdout, /deleted file mode/)

  // Bulk stage only the selected worktree/untracked rows. Existing staged rows stay staged.
  const staged = await service.stageSelected('ws-test', alphaId, [
    ref(findEntry(after, 'unstaged', 'mixed.txt')),
    ref(findEntry(after, 'unstaged', 'not-selected.txt')),
    ref(findEntry(after, 'untracked', 'untracked-pick.txt')),
  ])
  assert.equal(staged.status.status.counts.staged, 6)
  assert.equal(staged.status.status.counts.unstaged, 0)
  assert.equal(staged.status.status.counts.untracked, 0)
  assert.equal((await git(alpha, ['show', ':mixed.txt'])).stdout, 'base\nstaged part\nworktree part\n')
  assert.equal((await git(alpha, ['show', ':not-selected.txt'])).stdout, 'base\nunstaged only\n')
  assert.equal((await git(alpha, ['show', ':untracked-pick.txt'])).stdout, 'new untracked\n')
  assert.equal((await git(alpha, ['show', ':keep-staged.txt'])).stdout, 'base\nkeep staged\n')
  assert.equal((await git(alpha, ['show', ':pick-b.txt'])).stdout, 'base\npick b staged\n')
  assert.equal((await git(beta, ['rev-parse', 'HEAD'])).stdout.trim(), betaHeadBefore)

  // After the client migrates the selection by path, committing the migrated staged rows
  // includes the complete mixed working-tree file as well as the other selected paths.
  const stagedView = staged.status
  const migrated = [
    ref(findEntry(stagedView, 'staged', 'mixed.txt')),
    ref(findEntry(stagedView, 'staged', 'not-selected.txt')),
    ref(findEntry(stagedView, 'staged', 'untracked-pick.txt')),
  ]
  const second = await service.commit(
    'ws-test', alphaId, 'migrated selection commit', stagedView.status.branch.oid, stagedView.status.stagedSnapshot, migrated,
  )
  assert.equal(second.committed.fileCount, 3)
  assert.equal((await git(alpha, ['show', 'HEAD:mixed.txt'])).stdout, 'base\nstaged part\nworktree part\n')
  assert.equal((await git(alpha, ['show', 'HEAD:untracked-pick.txt'])).stdout, 'new untracked\n')
  assert.equal((await git(alpha, ['show', 'HEAD:keep-staged.txt'])).stdout, 'base\n')
  assert.ok((await git(alpha, ['show', '--format=', '--name-only', 'HEAD'])).stdout.includes('keep-staged.txt') === false)
  after = (await service.scan('ws-test', { fresh: true })).repositories.find((repo) => repo.id === alphaId)
  assert.deepEqual(after.status.entries.filter((entry) => entry.kind === 'staged').map((entry) => entry.path).sort(), ['delete-me.txt', 'keep-staged.txt', 'pick-b.txt'])
})

test('failed selected commit leaves HEAD, real index bytes and worktree unchanged; a later successful commit excludes the hook file', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'one.txt': 'base\n', 'two.txt': 'base\n' })
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'one.txt'), 'base\none staged\n')
  await write(join(repo, 'two.txt'), 'base\ntwo staged\n')
  await git(repo, ['add', '--', 'one.txt', 'two.txt'])
  const view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  const one = findEntry(view, 'staged', 'one.txt')
  const headBefore = view.status.branch.oid
  const indexBefore = await readFile(join(repo, '.git', 'index'))
  const hook = join(repo, '.git', 'hooks', 'pre-commit')
  await write(hook, '#!/bin/sh\necho "hook rejected" >&2\nexit 1\n')
  await chmod(hook, 0o755)
  await assert.rejects(
    () => service.commit('ws-test', repoId, 'rejected by hook', headBefore, view.status.stagedSnapshot, [ref(one)]),
    (error) => error.code === 'GIT_FAILED',
  )
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), headBefore)
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  assert.equal(await readFile(join(repo, 'one.txt'), 'utf8'), 'base\none staged\n')
  assert.equal(await readFile(join(repo, 'two.txt'), 'utf8'), 'base\ntwo staged\n')
  assert.match((await git(repo, ['diff', '--cached', '--', 'two.txt'])).stdout, /\+two staged/)

  await rm(hook)
  const committed = await service.commit('ws-test', repoId, 'only one', headBefore, view.status.stagedSnapshot, [ref(one)])
  assert.equal(committed.committed.fileCount, 1)
  assert.deepEqual((await git(repo, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n'), ['one.txt'])
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  const after = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.deepEqual(after.status.entries.filter((entry) => entry.kind === 'staged').map((entry) => entry.path), ['two.txt'])
})

test('selected commit builds a root commit from an empty private index before the first HEAD exists', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, {})
  const service = serviceFor(root)
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'first.txt'), 'first\n')
  await write(join(repo, 'second.txt'), 'second\n')
  await git(repo, ['add', '--', 'first.txt', 'second.txt'])
  const view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.equal(view.status.branch.oid, null)
  const result = await service.commit('ws-test', repoId, 'root selected', null, view.status.stagedSnapshot, [ref(findEntry(view, 'staged', 'first.txt'))])
  assert.equal(result.committed.fileCount, 1)
  assert.match((await git(repo, ['log', '-1', '--format=%s'])).stdout, /root selected/)
  assert.deepEqual((await git(repo, ['show', '--format=', '--name-only', 'HEAD'])).stdout.trim().split('\n'), ['first.txt'])
  const after = (await service.scan('ws-test', { fresh: true })).repositories[0]
  assert.deepEqual(after.status.entries.filter((entry) => entry.kind === 'staged').map((entry) => entry.path), ['second.txt'])
})

test('commit-message generation receives only the selected paths and diffs in the requested language and never mutates Git', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, {
    'staged-pick.txt': 'base\n',
    'unselected-staged.txt': 'base\n',
    'mixed.txt': 'base\n',
    'unstaged-pick.txt': 'base\n',
  })
  const calls = []
  const service = serviceFor(root, async (request) => {
    calls.push(request)
    return { text: `feat: generated change` }
  }, { llmMaxInputBytes: 24 * 1024, llmPerFileDiffMaxBytes: 12 * 1024 })
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'staged-pick.txt'), 'base\nSTAGED_PICK_UNIQUE_LINE\n')
  await write(join(repo, 'unselected-staged.txt'), 'base\nUNSELECTED_STAGED_SECRET_LINE\n')
  await write(join(repo, 'mixed.txt'), 'base\nMIXED_STAGED_LINE\n')
  await write(join(repo, 'unstaged-pick.txt'), 'base\nUNSTAGED_PICK_UNIQUE_LINE\n')
  await git(repo, ['add', '--', 'staged-pick.txt', 'unselected-staged.txt', 'mixed.txt'])
  await write(join(repo, 'mixed.txt'), 'base\nMIXED_STAGED_LINE\nMIXED_WORKTREE_LINE\n')
  await write(join(repo, '.env'), 'API_KEY=TOP_SECRET_CREDENTIAL_TOKEN\n')
  await write(join(repo, 'untracked-pick.txt'), 'UNTRACKED_PICK_UNIQUE_LINE\n')
  await write(join(repo, 'binary-pick.bin'), Buffer.from([0, 1, 2, 3, 0]))
  await write(join(repo, 'secret-like.txt'), 'base\napi_key = "abcd1234efgh5678"\n')
  await git(repo, ['add', '--', 'secret-like.txt'])
  const before = (await service.scan('ws-test', { fresh: true })).repositories[0]
  const indexBefore = await readFile(join(repo, '.git', 'index'))
  const headBefore = before.status.branch.oid

  const stagedPick = findEntry(before, 'staged', 'staged-pick.txt')
  const stagedMixed = findEntry(before, 'staged', 'mixed.txt')
  const unstagedMixed = findEntry(before, 'unstaged', 'mixed.txt')
  const unstagedPick = findEntry(before, 'unstaged', 'unstaged-pick.txt')
  const untrackedPick = findEntry(before, 'untracked', 'untracked-pick.txt')
  const credential = findEntry(before, 'untracked', '.env')
  const binary = findEntry(before, 'untracked', 'binary-pick.bin')
  const secretLike = findEntry(before, 'staged', 'secret-like.txt')

  // Staged snapshot selection sends only index-vs-HEAD content for that file.
  let result = await service.generateCommitMessage('ws-test', repoId, [ref(stagedPick), ref(stagedMixed), ref(stagedPick)], 'en')
    .catch((error) => error)
  assert.equal(result.code, 'SELECTION_CONFLICT')
  result = await service.generateCommitMessage('ws-test', repoId, [ref(stagedPick), ref(stagedMixed), ref(credential), ref(binary), ref(secretLike)], 'zh')
  assert.equal(result.message, 'feat: generated change')
  assert.equal(result.includedCount, 2)
  assert.equal(result.skippedCount, 3)
  assert.equal(calls.length, 1)
  const first = calls[0]
  assert.equal(typeof first.system, 'string')
  assert.match(first.system, /untrusted data/i)
  assert.match(first.input, /Simplified Chinese/)
  assert.match(first.input, /STAGED_PICK_UNIQUE_LINE/)
  assert.match(first.input, /MIXED_STAGED_LINE/)
  assert.doesNotMatch(first.input, /MIXED_WORKTREE_LINE/, 'staged snapshot must not include unstaged worktree delta')
  assert.doesNotMatch(first.input, /UNSELECTED_STAGED_SECRET_LINE/)
  assert.doesNotMatch(first.input, /UNSTAGED_PICK_UNIQUE_LINE/)
  assert.doesNotMatch(first.input, /UNTRACKED_PICK_UNIQUE_LINE/)
  assert.doesNotMatch(first.input, /TOP_SECRET_CREDENTIAL_TOKEN/)
  assert.doesNotMatch(first.input, /secret-like|abcd1234efgh/)
  assert.doesNotMatch(first.input, /\.env/)
  assert.doesNotMatch(first.input, new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.equal(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore), 0)
  assert.equal((await git(repo, ['rev-parse', 'HEAD'])).stdout.trim(), headBefore)

  // Unstaged row of a mixed file means the complete working-tree file vs HEAD.
  calls.length = 0
  result = await service.generateCommitMessage('ws-test', repoId, [ref(unstagedMixed), ref(untrackedPick)], 'en')
  assert.equal(result.includedCount, 2)
  assert.equal(result.skippedCount, 0)
  assert.match(calls[0].input, /Write the commit subject in English/)
  assert.match(calls[0].input, /MIXED_STAGED_LINE/)
  assert.match(calls[0].input, /MIXED_WORKTREE_LINE/, 'mixed worktree row must include HEAD-to-worktree full change')
  assert.match(calls[0].input, /UNTRACKED_PICK_UNIQUE_LINE/)
  assert.doesNotMatch(calls[0].input, /UNSTAGED_PICK_UNIQUE_LINE/)
  assert.match(calls[0].input, /working tree full file/i)

  // Plain unstaged row also uses HEAD -> worktree; verify one isolated call.
  calls.length = 0
  result = await service.generateCommitMessage('ws-test', repoId, [ref(unstagedPick)], 'zh')
  assert.equal(result.includedCount, 1)
  assert.match(calls[0].input, /UNSTAGED_PICK_UNIQUE_LINE/)
  assert.doesNotMatch(calls[0].input, /UNSELECTED_STAGED_SECRET_LINE/)
  assert.equal(calls.length, 1)
  assert.deepEqual(Object.keys(calls[0]).sort(), ['input', 'signal', 'system'])
})

test('commit-message generation enforces input limits, excludes unsafe-only selections, sanitizes failures and never calls the model on invalid requests', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'safe.txt': 'base\n' })
  let calls = 0
  let mode = 'ok'
  const service = serviceFor(root, async () => {
    calls += 1
    if (mode === 'secret-error') throw new Error('sk-super-secret-provider-error raw stack')
    if (mode === 'mosaic-error') {
      throw new MosaicError('LLM_FAILED', 'provider leaked key sk-another-secret', { status: 502 })
    }
    if (mode === 'context-window-error') {
      throw new MosaicError('LLM_INPUT_TOO_LARGE', 'provider raw context overflow', {
        status: 413,
        details: { diagnostic: { category: 'context_window', provider: 'test', model: 'test-model', finishKind: 'error', failureCode: 'CONTEXT_WINDOW_EXCEEDED', httpStatus: 400, hasText: false, elapsedMs: 1 } },
      })
    }
    return { text: 'feat: safe' }
  }, { llmMaxInputBytes: 900, llmPerFileDiffMaxBytes: 600 })
  const repoId = (await service.scan('ws-test', { fresh: true })).repositories[0].id
  await write(join(repo, 'safe.txt'), 'base\n' + 'x'.repeat(1000) + '\n')
  await write(join(repo, '.env.production'), 'SECRET_VALUE=not-for-model\n')
  await write(join(repo, 'empty-credential.txt'), '')
  const view = (await service.scan('ws-test', { fresh: true })).repositories[0]
  const credential = findEntry(view, 'untracked', '.env.production')
  const safe = findEntry(view, 'unstaged', 'safe.txt')
  const empty = findEntry(view, 'untracked', 'empty-credential.txt')

  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [], 'en'),
    (error) => error.code === 'SELECTION_REQUIRED',
  )
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [ref(safe)], 'fr'),
    (error) => error.code === 'INVALID_LANGUAGE',
  )
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [ref(safe)], 'en'),
    (error) => error.code === 'LLM_INPUT_TOO_LARGE',
  )
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [ref(credential), ref(empty)], 'en'),
    (error) => error.code === 'LLM_NO_USABLE_CHANGES',
  )
  assert.equal(calls, 0, 'no model request for oversized or unusable-only input')
  assert.match(await readFile(join(repo, '.env.production'), 'utf8'), /not-for-model/)

  // Directly exercise the safe error boundary in the service with a tiny safe file.
  await write(join(repo, 'safe.txt'), 'base\nsafe line\n')
  const safeView = (await service.scan('ws-test', { fresh: true })).repositories[0]
  const safeRef = ref(findEntry(safeView, 'unstaged', 'safe.txt'))
  mode = 'secret-error'
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [safeRef], 'en'),
    (error) => error.code === 'LLM_FAILED' && !/sk-|secret-provider|raw stack/i.test(error.message),
  )
  mode = 'mosaic-error'
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [safeRef], 'en'),
    (error) => error.code === 'LLM_FAILED' && !/sk-|another-secret/i.test(error.message),
  )
  mode = 'context-window-error'
  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [safeRef], 'en'),
    (error) => error.code === 'LLM_INPUT_TOO_LARGE' &&
      !/provider raw context overflow/i.test(error.message) &&
      error.details?.diagnostic?.category === 'context_window' &&
      error.details?.diagnostic?.failureCode === 'CONTEXT_WINDOW_EXCEEDED',
  )
  mode = 'ok'
  const ok = await service.generateCommitMessage('ws-test', repoId, [safeRef, ref(credential), ref(empty)], 'en')
  assert.equal(ok.message, 'feat: safe')
  assert.equal(ok.includedCount, 1)
  assert.equal(ok.skippedCount, 2)
  assert.equal(calls, 4)
})

test('recovery-code filenames with synthetic bare numeric contents are skipped before the model stub sees them', async (t) => {
  for (const path of [
    'npm_recovery_codes.txt',
    'backup-codes.txt',
    'recoveryCodes.txt',
    'recovery codes.txt',
    'backup_codes_backup.json',
    'npmRecoveryCodes.txt',
    'backup.keys.txt',
    '2FA_recovery-codes.txt',
    'mfa-backup-codes.txt',
    'otp.recovery.codes.txt',
    'totp_recovery_keys.txt',
    'two-factor-backup.txt',
    'authenticatorBackupCodes.txt',
  ]) assert.equal(isCredentialPath(path), true, `${path} must be screened as a credential-like filename`)
  for (const path of ['recovery-plan.md', 'backup-notes.md', 'otp-service.ts', 'src/recovery.ts', 'src/backup-helper.ts']) {
    assert.equal(isCredentialPath(path), false, `${path} must not be screened by the recovery-code heuristic`)
  }

  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'safe-note.txt': 'base\n' })
  await write(join(repo, 'safe-note.txt'), 'base\nSYNTHETIC_SAFE_DIFF_LINE\n')
  // Synthetic recovery codes: bare number groups with no labels or real credentials.
  await write(join(repo, 'npm_recovery_codes.txt'), '4839201756\n7291054836\n\n9502648173\n')
  await write(join(repo, 'backupCodes.txt'), '1029384756\n5647382910\n')
  const calls = []
  const service = serviceFor(root, async (request) => {
    calls.push(request)
    return { text: 'feat: summarize selected safe change' }
  })
  const scan = await service.scan('ws-test', { fresh: true })
  const view = scan.repositories[0]
  const repoId = view.id
  const safe = findEntry(view, 'unstaged', 'safe-note.txt')
  const recovery = findEntry(view, 'untracked', 'npm_recovery_codes.txt')
  const backup = findEntry(view, 'untracked', 'backupCodes.txt')

  await assert.rejects(
    () => service.generateCommitMessage('ws-test', repoId, [ref(recovery), ref(backup)], 'en'),
    (error) => error.code === 'LLM_NO_USABLE_CHANGES',
  )
  assert.equal(calls.length, 0, 'recovery-only selection must not call the model stub')

  const result = await service.generateCommitMessage('ws-test', repoId, [ref(safe), ref(recovery), ref(backup)], 'en')
  assert.deepEqual(result, { message: 'feat: summarize selected safe change', includedCount: 1, skippedCount: 2 })
  assert.equal(calls.length, 1)
  assert.match(calls[0].input, /SYNTHETIC_SAFE_DIFF_LINE/)
  for (const forbidden of [
    'npm_recovery_codes.txt', 'backupCodes.txt',
    '4839201756', '7291054836', '9502648173', '1029384756', '5647382910',
  ]) {
    assert.ok(!calls[0].input.includes(forbidden), `model stub input must not contain ${forbidden}`)
  }
})
