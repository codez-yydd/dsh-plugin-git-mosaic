import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../host.js'
import { createRegistry, git, initRepo, makeRoot, write } from './helpers.js'

test('host wiring resolves the configured DSH default model through ctx.get and makes one tool-free request with only selected diffs', async (t) => {
  const root = await makeRoot(t)
  const repo = join(root, 'alpha')
  await initRepo(repo, { 'picked.txt': 'base\n' })
  await write(join(repo, 'picked.txt'), 'base\nselected line\n')
  await git(repo, ['add', '--', 'picked.txt'])
  const indexBefore = await readFile(join(repo, '.git', 'index'))

  let route
  const llmCalls = { providers: 0, prepare: [], options: [] }
  const fakeLlm = {
    listProviders() {
      llmCalls.providers += 1
      return [{ id: 'host-stub', name: 'Host stub' }]
    },
    async prepareCall(config, signal, configure) {
      llmCalls.prepare.push({ config: { ...config }, aborted: signal?.aborted ?? null })
      const resolved = { ...config, ...configure({ ...config }, { provider: 'host-stub', id: 'stub-model', name: 'Host stub model' }) }
      return {
        config: { ...resolved },
        async *stream(options) {
          llmCalls.options.push(options)
          yield { type: 'text-delta', index: 0, text: 'feat: host wired' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const defaultValue = { provider: 'host-stub', model: 'stub-model' }
  const ctx = {
    workspaceRegistry: createRegistry([{ id: 'ws-host', title: 'Host stub workspace', path: root }]),
    connection: {
      fetch: {
        register(entry) {
          route = entry
          return async () => {}
        },
      },
    },
    get(name) {
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ ...defaultValue }) }
      return undefined
    },
    effect(callback) {
      callback()
    },
  }
  apply(ctx)
  assert.equal(route.path, '/api/gitMosaic')
  const call = async (body) => {
    const response = await route.fetch(new Request('http://127.0.0.1/api/gitMosaic', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
    return { status: response.status, body: await response.json() }
  }
  const scan = await call({ action: 'scan', workspaceId: 'ws-host', fresh: true })
  assert.equal(scan.status, 200)
  assert.deepEqual(scan.body.data.generation, { available: true, provider: 'host-stub', model: 'stub-model' })
  const repoId = scan.body.data.repositories[0].id
  const result = await call({
    action: 'generateCommitMessage',
    workspaceId: 'ws-host',
    repoId,
    selected: [{ group: 'staged', key: 'picked.txt' }],
    language: 'en',
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.data.message, 'feat: host wired')
  assert.equal(result.body.data.includedCount, 1)
  assert.equal(llmCalls.providers, 2) // scan metadata lookup + generation request
  assert.equal(llmCalls.prepare.length, 1)
  assert.deepEqual(llmCalls.prepare[0].config, { provider: 'host-stub', model: 'stub-model' })
  assert.equal(llmCalls.options.length, 1)
  const options = llmCalls.options[0]
  assert.equal(options.maxTokens, 160)
  assert.equal(options.reasoningEffort, undefined)
  assert.equal(options.purpose, 'git-mosaic-commit-message')
  assert.match(options.sessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal('tools' in options, false)
  assert.equal('toolHistory' in options, false)
  assert.equal(options.messages.length, 1)
  assert.match(options.messages[0].content[0].text, /picked\.txt/)
  assert.match(options.messages[0].content[0].text, /\+selected line/)
  assert.ok(!options.messages[0].content[0].text.includes(root))
  assert.ok(Buffer.compare(await readFile(join(repo, '.git', 'index')), indexBefore) === 0)
})
