import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../host.js'
import { createRegistry, git, initRepo, makeRoot, write } from './helpers.js'

test('Host generationModels uses the official modelController catalog, projects only safe ids/names, and validates explicit overrides through ctx.llm', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'picked.txt': 'base\n' })
  await write(join(repo, 'picked.txt'), 'base\nchanged line\n')
  await git(repo, ['add', '--', 'picked.txt'])

  let route
  const calls = { listProviders: 0, catalog: 0, isModelInCatalog: [], prepare: [], streams: [], modelCredentials: 0, saveSelection: 0 }
  const fakeLlm = {
    listProviders() { calls.listProviders += 1; return [{ id: 'provider-a', name: 'Provider A' }, { id: 'provider-b', name: 'Provider B' }] },
    async listModels(provider) {
      if (provider === 'provider-a') return [{ id: 'model-a', name: 'Model A' }]
      if (provider === 'provider-b') return [{ id: 'model-b', name: 'Model B' }]
      throw new Error('secret catalog failure https://provider.invalid')
    },
    async isModelInCatalog(provider, model) {
      calls.isModelInCatalog.push([provider, model])
      return (provider === 'provider-a' && model === 'model-a') || (provider === 'provider-b' && model === 'model-b')
    },
    async prepareCall(config, signal, configure) {
      calls.prepare.push({ config: { ...config } })
      const info = { provider: config.provider, id: config.model, name: `${config.provider}/${config.model}`, protocol: 'test', reasoning: { efforts: [{ id: 'off' }] }, defaultMaxTokens: 1024 }
      const resolved = { ...config, ...configure({ ...config }, info) }
      return {
        config: resolved,
        async *stream(options) {
          calls.streams.push(options)
          yield { type: 'text-delta', index: 0, text: 'feat: generated through selected model' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const modelController = {
    async catalog() {
      calls.catalog += 1
      return {
        default: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'max' },
        groups: [
          { id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A' }, { id: 'model-a2', name: 'Model A2' }] },
          { id: 'provider-b', name: 'Provider B', models: [{ id: 'model-b', name: 'Model B' }] },
        ],
        failures: [{ id: 'broken', name: 'Broken', message: 'sk-catalog-failure-should-not-leak https://secret.invalid' }],
      }
    },
    async saveSelection() { calls.saveSelection += 1; throw new Error('must not save DSH global default') },
  }
  const ctx = {
    workspaceRegistry: createRegistry([{ id: 'ws-catalog', title: 'Catalog workspace', path: root }]),
    connection: { fetch: { register(entry) { route = entry; return async () => {} } } },
    get(name) {
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'provider-a', model: 'model-a' }) }
      if (name === 'modelController') return modelController
      if (name === 'credentials' || name === 'settings') { calls.modelCredentials += 1; throw new Error('must not inspect credentials/settings') }
      return undefined
    },
    effect(callback) { callback() },
  }
  apply(ctx)
  const call = async (body) => {
    const response = await route.fetch(new Request('http://127.0.0.1/api/gitMosaic', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }))
    return { status: response.status, body: await response.json() }
  }

  const catalog = await call({ action: 'generationModels' })
  assert.equal(catalog.status, 200)
  assert.deepEqual(catalog.body.data, {
    default: { available: true, provider: 'provider-a', model: 'model-a' },
    providers: [
      { id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A' }, { id: 'model-a2', name: 'Model A2' }] },
      { id: 'provider-b', name: 'Provider B', models: [{ id: 'model-b', name: 'Model B' }] },
    ],
    catalogAvailable: true,
  })
  assert.equal(JSON.stringify(catalog.body).includes('sk-catalog'), false)
  assert.equal(JSON.stringify(catalog.body).includes('https://'), false)
  assert.equal(calls.catalog, 1)
  assert.equal(calls.modelCredentials, 0)
  assert.equal(calls.saveSelection, 0)

  const scan = await call({ action: 'scan', workspaceId: 'ws-catalog', fresh: true })
  const repoId = scan.body.data.repositories[0].id
  const selected = [{ group: 'staged', key: 'picked.txt' }]

  // Explicit provider-B/model-B override passes the catalog check and reaches only that provider route.
  const explicit = await call({ action: 'generateCommitMessage', workspaceId: 'ws-catalog', repoId, selected, language: 'en', model: { provider: 'provider-b', model: 'model-b' } })
  assert.equal(explicit.status, 200)
  assert.equal(explicit.body.data.message, 'feat: generated through selected model')
  assert.deepEqual(calls.prepare.at(-1).config, { provider: 'provider-b', model: 'model-b' })
  assert.equal(calls.streams.at(-1).provider, 'provider-b')
  assert.equal(calls.streams.at(-1).model, 'model-b')
  assert.equal(calls.streams.at(-1).purpose, 'git-mosaic-commit-message')
  assert.match(calls.streams.at(-1).sessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(calls.isModelInCatalog.at(-1), ['provider-b', 'model-b'])

  // Omitting model falls back to the DSH default selection; no saveSelection or credentials were touched.
  const fallback = await call({ action: 'generateCommitMessage', workspaceId: 'ws-catalog', repoId, selected, language: 'en' })
  assert.equal(fallback.status, 200)
  assert.deepEqual(calls.prepare.at(-1).config, { provider: 'provider-a', model: 'model-a' })
  assert.equal(calls.streams.at(-1).provider, 'provider-a')

  const invalid = await call({ action: 'generateCommitMessage', workspaceId: 'ws-catalog', repoId, selected, language: 'en', model: { provider: 'provider-b', model: 'model-a' } })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.error.code, 'LLM_MODEL_UNAVAILABLE')
  assert.equal(calls.isModelInCatalog.at(-1) && calls.isModelInCatalog.at(-1).join('/'), 'provider-b/model-a')
  assert.equal(calls.prepare.length, 2, 'an unavailable explicit model must not call prepareCall')
  assert.equal(calls.saveSelection, 0)
  assert.equal(calls.modelCredentials, 0)
})
