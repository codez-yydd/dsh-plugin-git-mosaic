import assert from 'node:assert/strict'
import test from 'node:test'
import { createDshLlmTextGenerator, normalizeGeneratedMessage } from '../lib/llm.js'

function fakeLlm({
  provider = 'provider-a',
  model = 'model-a',
  selection = { provider, model, reasoningEffort: 'low' },
  chunks = [
    { type: 'text-delta', index: 0, text: 'feat: ' },
    { type: 'text-delta', index: 0, text: 'add selected changes' },
    { type: 'finish', reason: { kind: 'stop' } },
  ],
  providers = [{ id: provider, name: 'Provider A' }],
  prepareCall = undefined,
  stream = undefined,
} = {}) {
  const calls = { prepare: [], streams: [], config: null }
  const llm = {
    listProviders() {
      return providers
    },
    async prepareCall(config, signal) {
      calls.prepare.push({ config, signal })
      if (prepareCall) return prepareCall(config, signal)
      calls.config = { ...config }
      return {
        config: { ...config },
        async *stream(options) {
          calls.streams.push(options)
          if (stream) {
            yield* stream(options)
            return
          }
          yield* chunks
        },
      }
    },
  }
  return {
    generator: createDshLlmTextGenerator({
      getLlm: () => llm,
      getDefaultModelSelection: () => selection,
      timeoutMs: 200,
      maxOutputTokens: 160,
      maxOutputChars: 80,
    }),
    calls,
    llm,
  }
}

test('DSH default model adapter makes exactly one streamed request with no session or tools and returns normalized text', async () => {
  const { generator, calls } = fakeLlm({
    chunks: [
      { type: 'reasoning-delta', text: 'internal reasoning' },
      { type: 'text-delta', index: 0, text: '```text\nfeat: add selected changes\n```' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const result = await generator({ system: 'system prompt', input: 'selected diff only' })
  assert.deepEqual(result, { text: 'feat: add selected changes', provider: 'provider-a', model: 'model-a' })
  assert.equal(calls.prepare.length, 1)
  assert.equal(calls.streams.length, 1)
  assert.equal(calls.config.provider, 'provider-a')
  assert.equal(calls.config.model, 'model-a')
  assert.equal(calls.config.maxTokens, 160)
  assert.equal(calls.config.reasoningEffort, 'low')
  const options = calls.streams[0]
  assert.deepEqual(Object.keys(options).sort(), ['maxTokens', 'messages', 'model', 'provider', 'reasoningEffort', 'signal', 'system'])
  assert.equal(options.provider, 'provider-a')
  assert.equal(options.model, 'model-a')
  assert.equal(options.system, 'system prompt')
  assert.deepEqual(options.messages, [{ role: 'user', content: [{ type: 'text', text: 'selected diff only' }] }])
  assert.equal('tools' in options, false)
  assert.equal('toolHistory' in options, false)
  assert.equal('sessionId' in options, false)
  assert.equal('purpose' in options, false)
  assert.equal(calls.streams[0].messages.length, 1)
})

test('DSH default model adapter reports unavailable before any request when the default route is missing or unregistered', async () => {
  const { generator: noModel } = fakeLlm({ selection: null })
  await assert.rejects(() => noModel({ input: 'x' }), (error) => error.code === 'LLM_UNAVAILABLE')
  const { generator: unregistered, calls } = fakeLlm({ providers: [] })
  await assert.rejects(() => unregistered({ input: 'x' }), (error) => error.code === 'LLM_UNAVAILABLE')
  assert.equal(calls.prepare.length, 0)
  const { generator: noService } = fakeLlm()
  const missing = createDshLlmTextGenerator({ getLlm: () => undefined, getDefaultModelSelection: () => null })
  await assert.rejects(() => missing({ input: 'x' }), (error) => error.code === 'LLM_UNAVAILABLE')
  await assert.rejects(() => noService({ input: 'x', signal: AbortSignal.abort() }), (error) => error.code === 'ABORTED')
})

test('DSH default model adapter sanitizes provider errors and rejects tool calls, truncation and unusable output', async () => {
  const secret = 'sk-provider-secret-should-never-leak'
  const cases = [
    {
      name: 'prepare rejection',
      prepareCall: async () => { throw new Error(`provider fail ${secret}`) },
      expected: 'LLM_UNAVAILABLE',
    },
    {
      name: 'stream rejection',
      stream: async function* () { throw new Error(`network error ${secret}`) },
      expected: 'LLM_FAILED',
    },
    {
      name: 'finish error',
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'PROVIDER_ERROR', message: secret } } }],
      expected: 'LLM_FAILED',
    },
    {
      name: 'max tokens',
      chunks: [{ type: 'text-delta', text: 'feat: partial' }, { type: 'finish', reason: { kind: 'max-tokens' } }],
      expected: 'LLM_FAILED',
    },
    {
      name: 'tool call',
      chunks: [{ type: 'tool-call-delta', id: 'call-1', name: 'shell', argumentsDelta: '{}' }, { type: 'finish', reason: { kind: 'stop' } }],
      expected: 'LLM_BAD_OUTPUT',
    },
    {
      name: 'empty output',
      chunks: [{ type: 'finish', reason: { kind: 'stop' } }],
      expected: 'LLM_BAD_OUTPUT',
    },
    {
      name: 'too long output',
      chunks: [{ type: 'text-delta', text: 'x'.repeat(4000) }, { type: 'finish', reason: { kind: 'stop' } }],
      expected: 'LLM_BAD_OUTPUT',
    },
  ]
  for (const entry of cases) {
    const fake = fakeLlm(entry)
    await assert.rejects(
      () => fake.generator({ system: 's', input: 'i' }),
      (error) => error.code === entry.expected && !error.message.includes(secret),
      entry.name,
    )
  }
  // An explicit abort while a provider ignores cancellation must still settle promptly.
  const hanging = fakeLlm({
    stream: async function* () {
      await new Promise(() => {})
    },
  })
  const generator = createDshLlmTextGenerator({
    getLlm: () => hanging.llm,
    getDefaultModelSelection: () => ({ provider: 'provider-a', model: 'model-a' }),
    timeoutMs: 30,
  })
  const started = Date.now()
  await assert.rejects(() => generator({ system: 's', input: 'i' }), (error) => error.code === 'LLM_TIMEOUT')
  assert.ok(Date.now() - started < 1000, 'timeout should settle without waiting for a hanging provider')
})

test('commit subject normalization returns a short single line or rejects unusable output', () => {
  assert.equal(normalizeGeneratedMessage('  "feat: add checkboxes"  \nmore text'), 'feat: add checkboxes')
  assert.equal(normalizeGeneratedMessage('```\n提交信息：支持逐文件提交\n```'), '支持逐文件提交')
  assert.equal(normalizeGeneratedMessage('Subject: fix: preserve staged files'), 'fix: preserve staged files')
  assert.equal(normalizeGeneratedMessage('   '), '')
  assert.equal(normalizeGeneratedMessage('x'.repeat(200), 80), '')
  assert.equal(normalizeGeneratedMessage('a\u0000b'), '')
})
