import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { apply, inject, name } from '../host.js'
import { handleApiRequest, MAX_REQUEST_BYTES } from '../lib/api.js'
import { createGitMosaicService } from '../lib/git-service.js'
import { createRegistry, initRepo, makeRoot } from './helpers.js'

function request(body, options = {}) {
  return new Request('http://127.0.0.1/api/gitMosaic', {
    method: options.method ?? 'POST',
    headers: {
      ...(options.contentType === null ? {} : { 'content-type': options.contentType ?? 'application/json' }),
      ...options.headers,
    },
    ...(options.rawBody !== undefined ? { body: options.rawBody } : body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function call(service, body, options = {}) {
  const response = await handleApiRequest(request(body, options), service)
  return { status: response.status, body: await response.json(), headers: response.headers }
}

test('host entry registers a Connection exact Fetch route owned by the plugin fiber', () => {
  assert.equal(name, 'dsh-git-mosaic')
  assert.deepEqual(inject, ['workspaceRegistry', 'connection'])
  const workspaceRegistry = createRegistry([])
  const registered = []
  const effects = []
  const ctx = {
    workspaceRegistry,
    connection: {
      fetch: {
        register(route) {
          registered.push(route)
          return async () => {}
        },
      },
    },
    effect(callback) {
      effects.push(callback())
    },
  }
  apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].path, '/api/gitMosaic')
  assert.deepEqual(registered[0].methods, ['POST'])
  assert.equal(registered[0].requestBody, 'buffered')
  assert.equal(typeof registered[0].fetch, 'function')
  assert.equal(effects.length, 1)
  assert.equal(typeof effects[0], 'function')
})

test('API rejects wrong method, media type, malformed JSON, unknown actions and arbitrary client fields', async () => {
  const service = { scan: async () => { throw new Error('must not run') } }
  let result = await call(service, undefined, { method: 'GET' })
  assert.equal(result.status, 405)
  assert.equal(result.body.error.code, 'METHOD_NOT_ALLOWED')
  result = await call(service, { action: 'scan', workspaceId: 'ws' }, { contentType: 'text/plain' })
  assert.equal(result.status, 415)
  result = await call(service, undefined, { rawBody: '{bad json' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'VALIDATION')
  result = await call(service, { action: 'openTerminal', workspaceId: 'ws' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'VALIDATION')
  result = await call(service, { action: 'scan', workspaceId: 'ws', cwd: '/etc' })
  assert.equal(result.status, 400)
  assert.match(result.body.error.message, /Unexpected field "cwd"/)
  result = await call(service, { action: 'scan', workspaceId: 'ws', command: 'status' })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'scan', workspaceId: '../escape' })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null })
  assert.equal(result.status, 400)
  assert.match(result.body.error.message, /expectedSnapshot/)
  result = await call(service, { action: 'diff', workspaceId: 'ws', repoId: 'repo', group: 'staged', key: 5 })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null, expectedSnapshot: 'short' })
  assert.equal(result.status, 400)
  const validSnapshot = 'a'.repeat(64)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null, expectedSnapshot: validSnapshot })
  assert.equal(result.status, 400)
  assert.match(result.body.error.message, /selected/)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null, expectedSnapshot: validSnapshot, selected: [] })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null, expectedSnapshot: validSnapshot, selected: [{ group: 'conflict', key: 'a.txt' }] })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'commit', workspaceId: 'ws', repoId: 'repo', message: 'x', expectedHead: null, expectedSnapshot: validSnapshot, selected: [{ group: 'staged', key: 'a.txt', path: '/etc/passwd' }] })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'stageSelected', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'conflict', key: 'a.txt' }] })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'generateCommitMessage', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'staged', key: 'a.txt' }], language: 'fr' })
  assert.equal(result.status, 400)
  result = await call(service, { action: 'generateCommitMessage', workspaceId: 'ws', repoId: 'repo', selected: [{ group: 'staged', key: 'a.txt' }], language: 'en', draft: 'must not be sent' })
  assert.equal(result.status, 400)
  assert.match(result.body.error.message, /Unexpected field "draft"/)
  assert.equal(result.headers.get('cache-control'), 'no-store')
})

test('API enforces the request body cap', async () => {
  const service = { scan: async () => { throw new Error('must not run') } }
  const result = await call(service, undefined, {
    rawBody: JSON.stringify({ action: 'scan', workspaceId: 'ws', padding: 'x'.repeat(MAX_REQUEST_BYTES + 100) }),
  })
  assert.equal(result.status, 413)
  assert.equal(result.body.error.code, 'REQUEST_TOO_LARGE')
})

test('API routes valid workspace/repository ids into the service and maps typed errors without exposing internals', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo)
  const service = createGitMosaicService({ workspaceRegistry: createRegistry([{ id: 'ws-api', title: 'API', path: root }]) })
  let result = await call(service, { action: 'scan', workspaceId: 'ws-api', fresh: true })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.data.repositories.length, 1)
  const repoId = result.body.data.repositories[0].id
  result = await call(service, { action: 'diff', workspaceId: 'ws-api', repoId, group: 'staged', key: 'missing.txt' })
  assert.equal(result.status, 409)
  assert.equal(result.body.ok, false)
  assert.equal(result.body.error.code, 'ENTRY_MISSING')
  result = await call(service, { action: 'scan', workspaceId: 'not-registered', fresh: true })
  assert.equal(result.status, 404)
  assert.equal(result.body.error.code, 'WORKSPACE_NOT_FOUND')
  // Arbitrary repository paths/ids are not workspace-scoped targets.
  result = await call(service, { action: 'scan', workspaceId: repo, fresh: true })
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'VALIDATION')
})
