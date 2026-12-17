import assert from 'node:assert/strict'
import test from 'node:test'
import { handleApiRequest, validateRequest } from '../lib/api.js'

const HEX64 = 'a'.repeat(64)
const baseCommit = {
  workspaceId: 'ws', repoId: 'repo', message: 'msg', expectedHead: null,
  expectedSnapshot: HEX64, selected: [{ group: 'unstaged', key: 'a.txt' }],
}

test('API schema accepts optional generation model, direct commit, pushInfo, generationModels, commitAndPush and retryPush with strict confirmation objects', () => {
  assert.deepEqual(validateRequest({ action: 'generationModels' }), { action: 'generationModels' })
  assert.deepEqual(validateRequest({ action: 'pushInfo', workspaceId: 'ws', repoId: 'repo' }), { action: 'pushInfo', workspaceId: 'ws', repoId: 'repo' })
  assert.deepEqual(validateRequest({ action: 'commitSelected', ...baseCommit }), { action: 'commitSelected', ...baseCommit })
  assert.deepEqual(validateRequest({ action: 'commit', ...baseCommit }), { action: 'commit', ...baseCommit })

  const generate = { action: 'generateCommitMessage', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'unstaged', key: 'a.txt' }], language: 'en' }
  assert.equal('model' in validateRequest(generate), false, 'old generate requests without model remain valid')
  assert.deepEqual(validateRequest({ ...generate, model: null }).model, null)
  assert.deepEqual(validateRequest({ ...generate, model: { provider: 'provider-b', model: 'model-b' } }).model, { provider: 'provider-b', model: 'model-b' })
  assert.throws(() => validateRequest({ ...generate, model: { provider: 'provider-b', model: 'model-b', endpoint: 'https://secret.invalid' } }), /model must contain only provider and model/)
  assert.throws(() => validateRequest({ ...generate, model: { provider: 'provider-b', model: 5 } }), /Invalid input|invalid/i)
  assert.throws(() => validateRequest({ ...generate, model: { provider: 'bad provider', model: 'm' } }), /invalid/i)
  assert.throws(() => validateRequest({ ...generate, secret: 'x' }), /Unexpected field "secret"/)

  const upstream = { mode: 'upstream', confirmation: HEX64 }
  const remote = { mode: 'remote', remote: 'origin', confirmation: HEX64 }
  assert.deepEqual(validateRequest({ action: 'commitAndPush', ...baseCommit, push: upstream }).push, upstream)
  assert.deepEqual(validateRequest({ action: 'commitAndPush', ...baseCommit, push: remote }).push, remote)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { ...remote, url: 'https://secret.invalid' } }), /Unexpected field "url"/)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { mode: 'upstream', confirmation: 'short' } }), /invalid/i)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { mode: 'remote', confirmation: HEX64 } }), /push\.remote|Missing field "remote"/)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { mode: 'remote', remote: '--force', confirmation: HEX64 } }), /invalid/i)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { mode: 'mirror', confirmation: HEX64 } }), /must be "upstream" or "remote"/)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit, push: { mode: 'upstream', confirmation: HEX64, command: 'push --force' } }), /Unexpected field "command"/)
  assert.throws(() => validateRequest({ action: 'commitAndPush', ...baseCommit }), /Missing field "push"/)

  assert.deepEqual(validateRequest({ action: 'retryPush', workspaceId: 'ws', repoId: 'repo', commit: 'b'.repeat(40), push: upstream }).push, upstream)
  assert.throws(() => validateRequest({ action: 'retryPush', workspaceId: 'ws', repoId: 'repo', commit: 'not-an-oid', push: upstream }), /invalid/i)
  assert.throws(() => validateRequest({ action: 'retryPush', workspaceId: 'ws', repoId: 'repo', commit: 'b'.repeat(40), push: { ...remote, force: true } }), /Unexpected field "force"/)

  const undo = { action: 'undoLocalCommit', workspaceId: 'ws', repoId: 'repo', commit: 'b'.repeat(40), confirmation: HEX64 }
  assert.deepEqual(validateRequest(undo), undo)
  assert.throws(() => validateRequest({ ...undo, ref: 'refs/heads/main' }), /Unexpected field "ref"/)
  assert.throws(() => validateRequest({ ...undo, parent: 'c'.repeat(40) }), /Unexpected field "parent"/)
  assert.throws(() => validateRequest({ ...undo, force: true }), /Unexpected field "force"/)
  assert.throws(() => validateRequest({ ...undo, commit: 'HEAD~1' }), /invalid/i)
  assert.throws(() => validateRequest({ ...undo, confirmation: 'short' }), /invalid/i)
  assert.throws(() => validateRequest({ ...undo, confirmation: 'z'.repeat(64) }), /invalid/i)
})

test('API dispatch routes direct commit, push, model catalog, optional generation override and retry with only validated fields', async (t) => {
  const recorded = []
  const service = {
    async commitSelected(...args) { recorded.push(['commitSelected', args]); return { ok: 'commitSelected' } },
    async commitAndPush(...args) { recorded.push(['commitAndPush', args]); return { ok: 'commitAndPush' } },
    async retryPush(...args) { recorded.push(['retryPush', args]); return { ok: 'retryPush' } },
    async undoLocalCommit(...args) { recorded.push(['undoLocalCommit', args]); return { ok: 'undoLocalCommit' } },
    async pushInfo(...args) { recorded.push(['pushInfo', args]); return { ok: 'pushInfo' } },
    async generationModels(...args) { recorded.push(['generationModels', args]); return { ok: 'generationModels' } },
    async generateCommitMessage(...args) { recorded.push(['generateCommitMessage', args]); return { ok: 'generateCommitMessage' } },
  }
  const call = async (body) => {
    const response = await handleApiRequest(new Request('http://127.0.0.1/api/gitMosaic', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }), service)
    return { status: response.status, data: await response.json() }
  }
  const upstream = { mode: 'upstream', confirmation: HEX64 }
  let result = await call({ action: 'commitSelected', ...baseCommit })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'commitSelected')
  assert.deepEqual(recorded.at(-1)[1].slice(0, 6), ['ws', 'repo', 'msg', null, HEX64, baseCommit.selected])
  result = await call({ action: 'commitAndPush', ...baseCommit, push: upstream })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'commitAndPush')
  assert.deepEqual(recorded.at(-1)[1][6], upstream)
  result = await call({ action: 'retryPush', workspaceId: 'ws', repoId: 'repo', commit: 'b'.repeat(40), push: { mode: 'remote', remote: 'origin', confirmation: HEX64 } })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'retryPush')
  assert.deepEqual(recorded.at(-1)[1].slice(0, 4), ['ws', 'repo', 'b'.repeat(40), { mode: 'remote', remote: 'origin', confirmation: HEX64 }])
  result = await call({ action: 'undoLocalCommit', workspaceId: 'ws', repoId: 'repo', commit: 'b'.repeat(40), confirmation: HEX64 })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'undoLocalCommit')
  assert.deepEqual(recorded.at(-1)[1].slice(0, 4), ['ws', 'repo', 'b'.repeat(40), HEX64])
  result = await call({ action: 'pushInfo', workspaceId: 'ws', repoId: 'repo' })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'pushInfo')
  result = await call({ action: 'generationModels' })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'generationModels')
  result = await call({ action: 'generateCommitMessage', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'unstaged', key: 'a.txt' }], language: 'zh', model: { provider: 'p', model: 'm' } })
  assert.equal(result.status, 200)
  assert.equal(recorded.at(-1)[0], 'generateCommitMessage')
  assert.deepEqual(recorded.at(-1)[1][4], { signal: recorded.at(-1)[1][4].signal, model: { provider: 'p', model: 'm' } })
  await call({ action: 'generateCommitMessage', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'unstaged', key: 'a.txt' }], language: 'zh' })
  assert.equal('model' in recorded.at(-1)[1][4], false, 'no override means default route')
})
