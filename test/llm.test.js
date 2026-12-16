import assert from 'node:assert/strict'
import test from 'node:test'
import { createDshLlmTextGenerator, describeDshDefaultGeneration, describeDshGenerationCatalog, normalizeGeneratedMessage, selectShortTaskControls } from '../lib/llm.js'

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
  modelInfo = undefined,
  reportDiagnostic = undefined,
  isModelInCatalog = undefined,
  listModels = undefined,
} = {}) {
  const calls = { prepare: [], streams: [], config: null, configure: [] }
  const llm = {
    ...(isModelInCatalog ? { isModelInCatalog } : {}),
    ...(listModels ? { listModels } : {}),
    listProviders() {
      return providers
    },
    async prepareCall(config, signal, configure) {
      calls.prepare.push({ config, signal })
      if (prepareCall) return prepareCall(config, signal)
      let resolved = { ...config }
      if (configure) {
        calls.configure.push({ controls: { ...config }, model: modelInfo })
        resolved = { ...resolved, ...configure({ ...config }, modelInfo ?? { provider, id: model, name: model }) }
      }
      calls.config = { ...resolved }
      return {
        config: { ...resolved },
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
      reportDiagnostic,
    }),
    calls,
    llm,
  }
}

test('DSH default model adapter makes one tool-free auxiliary request with purpose, low reasoning, an isolated routing ID and safe metadata', async () => {
  const { generator, calls } = fakeLlm({
    selection: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'max' },
    modelInfo: {
      provider: 'provider-a', id: 'model-a', name: 'Model A', defaultMaxTokens: 65536,
      reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'max' },
    },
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
  assert.deepEqual(calls.prepare[0].config, { provider: 'provider-a', model: 'model-a' })
  assert.equal(calls.configure.length, 1)
  assert.equal(calls.config.provider, 'provider-a')
  assert.equal(calls.config.model, 'model-a')
  assert.equal(calls.config.maxTokens, 2048)
  assert.equal(calls.config.reasoningEffort, 'low')
  const options = calls.streams[0]
  assert.deepEqual(Object.keys(options).sort(), ['maxTokens', 'messages', 'model', 'provider', 'purpose', 'reasoningEffort', 'sessionId', 'signal', 'system'])
  assert.equal(options.provider, 'provider-a')
  assert.equal(options.model, 'model-a')
  assert.equal(options.system, 'system prompt')
  assert.equal(options.purpose, 'git-mosaic-commit-message')
  assert.match(options.sessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(options.messages, [{ role: 'user', content: [{ type: 'text', text: 'selected diff only' }] }])
  assert.equal('tools' in options, false)
  assert.equal('toolHistory' in options, false)
  assert.equal(calls.streams[0].messages.length, 1)
})

test('short-task controls prefer off or the least supported reasoning effort and bound the output budget', () => {
  assert.deepEqual(selectShortTaskControls({ reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }), { reasoningEffort: 'off', maxTokens: 160 })
  assert.deepEqual(selectShortTaskControls({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] }, defaultMaxTokens: 65536 }), { reasoningEffort: 'low', maxTokens: 2048 })
  assert.deepEqual(selectShortTaskControls({ reasoning: { efforts: [{ id: 'high' }, { id: 'max' }] }, defaultMaxTokens: 1000 }), { reasoningEffort: 'high', maxTokens: 1000 })
  assert.deepEqual(selectShortTaskControls({}), { maxTokens: 160 })
  assert.deepEqual(describeDshDefaultGeneration({
    getLlm: () => ({ listProviders: () => [{ id: 'opencode-go' }], prepareCall: async () => {} }),
    getDefaultModelSelection: () => ({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' }),
  }), { available: true, provider: 'opencode-go', model: 'deepseek-v4.1-flash' })
  assert.deepEqual(describeDshDefaultGeneration({ getLlm: () => undefined, getDefaultModelSelection: () => null }), { available: false, provider: null, model: null })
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

test('DSH default model adapter sanitizes provider errors, maps safe diagnostics, and rejects tool calls, truncation and unusable output', async () => {
  const secret = 'sk-provider-secret-should-never-leak'
  const cases = [
    {
      name: 'prepare rejection',
      prepareCall: async () => { throw new Error(`provider fail ${secret}`) },
      expected: 'LLM_UNAVAILABLE',
      category: 'prepare_failed',
    },
    {
      name: 'stream rejection',
      stream: async function* () { throw new Error(`network error ${secret}`) },
      expected: 'LLM_FAILED',
      category: 'stream_error',
    },
    {
      name: 'finish error',
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', status: 500, message: secret } } }],
      expected: 'LLM_FAILED',
      category: 'provider_error',
      finishKind: 'error',
      failureCode: 'SERVER',
      httpStatus: 500,
    },
    {
      name: 'rate limited',
      chunks: [
        { type: 'text-delta', text: 'partial ' },
        { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', status: 429, message: secret } } },
      ],
      expected: 'LLM_RATE_LIMITED',
      category: 'rate_limited',
      finishKind: 'error',
      failureCode: 'RATE_LIMIT',
      httpStatus: 429,
      hasText: true,
    },
    {
      name: 'quota exceeded',
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'QUOTA', status: 402, message: secret } } }],
      expected: 'LLM_QUOTA_EXCEEDED',
      category: 'quota_exceeded',
      failureCode: 'QUOTA',
      httpStatus: 402,
    },
    {
      name: 'authentication required',
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'MISSING_CREDENTIAL', message: secret } } }],
      expected: 'LLM_AUTH',
      category: 'auth',
      failureCode: 'MISSING_CREDENTIAL',
    },
    {
      name: 'provider context window exceeded',
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', status: 400, message: secret } } }],
      expected: 'LLM_INPUT_TOO_LARGE',
      category: 'context_window',
      finishKind: 'error',
      failureCode: 'CONTEXT_WINDOW_EXCEEDED',
      httpStatus: 400,
    },
    {
      name: 'max tokens',
      chunks: [{ type: 'text-delta', text: 'feat: partial' }, { type: 'finish', reason: { kind: 'max-tokens' } }],
      expected: 'LLM_OUTPUT_TRUNCATED',
      category: 'output_truncated',
      finishKind: 'max-tokens',
      hasText: true,
    },
    {
      name: 'tool call',
      chunks: [{ type: 'tool-call-delta', id: 'call-1', name: 'shell', argumentsDelta: '{}' }, { type: 'finish', reason: { kind: 'stop' } }],
      expected: 'LLM_BAD_OUTPUT',
      category: 'tool_output',
      finishKind: 'stop',
    },
    {
      name: 'completed tool call block',
      chunks: [
        { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'call-1', name: 'shell', arguments: '{}' } },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      expected: 'LLM_BAD_OUTPUT',
      category: 'tool_output',
    },
    {
      name: 'empty output',
      chunks: [{ type: 'finish', reason: { kind: 'stop' } }],
      expected: 'LLM_BAD_OUTPUT',
      category: 'empty_output',
      finishKind: 'stop',
      hasText: false,
    },
    {
      name: 'too long output',
      chunks: [{ type: 'text-delta', text: 'x'.repeat(4000) }, { type: 'finish', reason: { kind: 'max-tokens' } }],
      expected: 'LLM_BAD_OUTPUT',
      category: 'output_too_long',
      hasText: true,
    },
    {
      name: 'incomplete stream',
      chunks: [{ type: 'text-delta', text: 'feat: no finish' }],
      expected: 'LLM_BAD_OUTPUT',
      category: 'incomplete_stream',
      finishKind: null,
      hasText: true,
    },
    {
      name: 'chunk after terminal finish',
      chunks: [
        { type: 'text-delta', text: 'feat: first' },
        { type: 'finish', reason: { kind: 'stop' } },
        { type: 'text-delta', text: ' trailing' },
      ],
      expected: 'LLM_BAD_OUTPUT',
      category: 'protocol_error',
      finishKind: 'stop',
      hasText: true,
    },
    {
      name: 'provider aborted stream',
      chunks: [{ type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: secret } } }],
      expected: 'LLM_FAILED',
      category: 'provider_aborted',
      finishKind: 'aborted',
      failureCode: 'ABORTED',
    },
  ]
  for (const entry of cases) {
    const diagnostics = []
    const fake = fakeLlm({ ...entry, reportDiagnostic: (diagnostic) => diagnostics.push(diagnostic) })
    await assert.rejects(
      () => fake.generator({ system: 's', input: 'i' }),
      (error) => {
        assert.equal(error.code, entry.expected, entry.name)
        assert.ok(!error.message.includes(secret), entry.name)
        const diagnostic = error.details?.diagnostic
        assert.ok(diagnostic, entry.name)
        assert.equal(diagnostic.category, entry.category, entry.name)
        assert.equal(diagnostic.provider, 'provider-a', entry.name)
        assert.equal(diagnostic.model, 'model-a', entry.name)
        assert.ok(Number.isInteger(diagnostic.elapsedMs) && diagnostic.elapsedMs >= 0, entry.name)
        if ('finishKind' in entry) assert.equal(diagnostic.finishKind, entry.finishKind, entry.name)
        if ('failureCode' in entry) assert.equal(diagnostic.failureCode, entry.failureCode, entry.name)
        if ('httpStatus' in entry) assert.equal(diagnostic.httpStatus, entry.httpStatus, entry.name)
        if ('hasText' in entry) assert.equal(diagnostic.hasText, entry.hasText, entry.name)
        assert.equal(diagnostics.length, 1, entry.name)
        assert.deepEqual(diagnostics[0], diagnostic, entry.name)
        assert.ok(!JSON.stringify(diagnostics).includes(secret), entry.name)
        return true
      },
      entry.name,
    )
  }
  // An explicit abort while a provider ignores cancellation must still settle promptly.
  const hanging = fakeLlm({
    stream: async function* () {
      await new Promise(() => {})
    },
  })
  const timeoutDiagnostics = []
  const generator = createDshLlmTextGenerator({
    getLlm: () => hanging.llm,
    getDefaultModelSelection: () => ({ provider: 'provider-a', model: 'model-a' }),
    timeoutMs: 30,
    reportDiagnostic: (diagnostic) => timeoutDiagnostics.push(diagnostic),
  })
  const started = Date.now()
  await assert.rejects(() => generator({ system: 's', input: 'i' }), (error) =>
    error.code === 'LLM_TIMEOUT' && error.details?.diagnostic?.category === 'timeout')
  assert.ok(Date.now() - started < 1000, 'timeout should settle without waiting for a hanging provider')
  assert.equal(timeoutDiagnostics.length, 1)
  assert.equal(timeoutDiagnostics[0].category, 'timeout')
})

test('commit subject normalization returns a short single line or rejects unusable output', () => {
  assert.equal(normalizeGeneratedMessage('  "feat: add checkboxes"  \nmore text'), 'feat: add checkboxes')
  assert.equal(normalizeGeneratedMessage('```\n提交信息：支持逐文件提交\n```'), '支持逐文件提交')
  assert.equal(normalizeGeneratedMessage('Subject: fix: preserve staged files'), 'fix: preserve staged files')
  assert.equal(normalizeGeneratedMessage('   '), '')
  assert.equal(normalizeGeneratedMessage('x'.repeat(200), 80), '')
  assert.equal(normalizeGeneratedMessage('a\u0000b'), '')
})

test('generation catalog prefers the official modelController projection and safely falls back to provider listings', async () => {
  const secret = 'sk-catalog-secret https://provider.invalid/key'
  const defaultSelection = { provider: 'provider-a', model: 'model-a', reasoningEffort: 'max' }
  const llm = { listProviders: () => [{ id: 'provider-a', name: 'Provider A' }], prepareCall: async () => {} }
  const controller = {
    async catalog() {
      return {
        default: { provider: 'provider-a', model: 'model-a' },
        groups: [
          { id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A', description: 'safe' }, { id: 'model-b', name: 'Model B\nwith newline' }] },
          { id: 'provider-b', name: 'Provider\u0000B', models: [{ id: 'model-c', name: '' }] },
          { id: 'provider-empty', name: 'Empty', models: [] },
        ],
        failures: [{ id: 'broken', name: 'Broken', message: secret }],
      }
    },
  }
  const catalog = await describeDshGenerationCatalog({
    getLlm: () => llm,
    getModelController: () => controller,
    getDefaultModelSelection: () => defaultSelection,
  })
  assert.deepEqual(catalog, {
    default: { available: true, provider: 'provider-a', model: 'model-a' },
    catalogAvailable: true,
    providers: [
      { id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A' }, { id: 'model-b', name: 'Model B with newline' }] },
      { id: 'provider-b', name: 'Provider B', models: [{ id: 'model-c', name: 'model-c' }] },
    ],
  })
  assert.equal(JSON.stringify(catalog).includes(secret), false)
  assert.equal(JSON.stringify(catalog).includes('https://'), false)

  const fallbackLlm = {
    listProviders: () => [{ id: 'provider-a', name: 'Provider A' }, { id: 'broken', name: 'Broken' }],
    async listModels(provider) {
      if (provider === 'broken') throw new Error(secret)
      return [{ id: 'model-a', name: 'Model A' }]
    },
    prepareCall: async () => {},
  }
  const fallback = await describeDshGenerationCatalog({
    getLlm: () => fallbackLlm,
    getModelController: () => undefined,
    getDefaultModelSelection: () => defaultSelection,
  })
  assert.equal(fallback.default.available, true)
  assert.equal(fallback.catalogAvailable, true)
  assert.deepEqual(fallback.providers, [{ id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A' }] }])
  assert.equal(JSON.stringify(fallback).includes(secret), false)

  const unavailable = await describeDshGenerationCatalog({
    getLlm: () => ({ listProviders: () => [{ id: 'broken' }], listModels: async () => { throw new Error(secret) } }),
    getDefaultModelSelection: () => undefined,
  })
  assert.deepEqual(unavailable.default, { available: false, provider: null, model: null })
  assert.equal(unavailable.catalogAvailable, true)
  assert.deepEqual(unavailable.providers, [])
})

test('explicit generation-model selection is catalog-validated under timeout/abort, while the default route preserves valid custom IDs', async () => {
  const explicit = fakeLlm({
    providers: [{ id: 'provider-a' }, { id: 'provider-b' }],
    isModelInCatalog: async (provider, model) => provider === 'provider-b' && model === 'model-b',
    modelInfo: { provider: 'provider-b', id: 'model-b', name: 'Model B', reasoning: { efforts: [{ id: 'off' }, { id: 'low' }] } },
    chunks: [
      { type: 'text-delta', text: 'feat: explicit catalog model' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const explicitResult = await explicit.generator({
    system: 's', input: 'selected diff only', model: { provider: 'provider-b', model: 'model-b' },
  })
  assert.deepEqual(explicitResult, { text: 'feat: explicit catalog model', provider: 'provider-b', model: 'model-b' })
  assert.deepEqual(explicit.calls.prepare[0].config, { provider: 'provider-b', model: 'model-b' })
  assert.equal(explicit.calls.options?.length ?? explicit.calls.streams.length, 1)
  assert.equal(explicit.calls.streams[0].provider, 'provider-b')
  assert.equal(explicit.calls.streams[0].model, 'model-b')
  assert.equal(explicit.calls.streams[0].purpose, 'git-mosaic-commit-message')
  assert.equal(explicit.calls.config.reasoningEffort, 'off')
  assert.equal(explicit.calls.config.maxTokens, 160)

  const rejected = fakeLlm({
    providers: [{ id: 'provider-a' }, { id: 'provider-b' }],
    isModelInCatalog: async () => false,
  })
  await assert.rejects(
    () => rejected.generator({ system: 's', input: 'i', model: { provider: 'provider-b', model: 'not-listed' } }),
    (error) => error.code === 'LLM_MODEL_UNAVAILABLE' &&
      error.details?.diagnostic?.category === 'model_unavailable' &&
      error.details?.diagnostic?.provider === 'provider-b' &&
      error.details?.diagnostic?.model === 'not-listed' &&
      !error.message.includes('sk-'),
  )
  assert.equal(rejected.calls.prepare.length, 0)

  // A hanging catalog lookup is bounded by the same timer and abort race as generation.
  let catalogCalled = 0
  const hanging = fakeLlm({
    providers: [{ id: 'provider-a' }, { id: 'provider-b' }],
    isModelInCatalog: () => { catalogCalled += 1; return new Promise(() => {}) },
  })
  const bounded = createDshLlmTextGenerator({
    getLlm: () => hanging.llm,
    getDefaultModelSelection: () => ({ provider: 'provider-a', model: 'model-a' }),
    timeoutMs: 40,
  })
  const started = Date.now()
  await assert.rejects(
    () => bounded({ system: 's', input: 'i', model: { provider: 'provider-b', model: 'model-b' } }),
    (error) => error.code === 'LLM_TIMEOUT' && error.details?.diagnostic?.category === 'timeout',
  )
  assert.ok(Date.now() - started < 1000, 'hanging catalog lookup must settle at the generation timeout')
  assert.equal(catalogCalled, 1)
  assert.equal(hanging.calls.prepare.length, 0)

  const aborter = new AbortController()
  const aborting = createDshLlmTextGenerator({
    getLlm: () => hanging.llm,
    getDefaultModelSelection: () => ({ provider: 'provider-a', model: 'model-a' }),
    timeoutMs: 2000,
  })
  const pendingAbort = aborting({ system: 's', input: 'i', model: { provider: 'provider-b', model: 'model-b' }, signal: aborter.signal })
  setTimeout(() => aborter.abort(), 20)
  await assert.rejects(() => pendingAbort, (error) => error.code === 'ABORTED')
  assert.equal(hanging.calls.prepare.length, 0)

  // The default route still allows any legal DSH-configured identifier,
  // including non-ASCII custom model IDs; diagnostics stay ASCII-safe only as metadata.
  const customSelection = { provider: 'custom-provider', model: '自定义模型-α' }
  const custom = fakeLlm({
    providers: [{ id: 'custom-provider', name: '自定义' }],
    selection: customSelection,
    chunks: [
      { type: 'text-delta', text: 'feat: custom route still works' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const customResult = await custom.generator({ system: 's', input: 'i' })
  assert.deepEqual(customResult, { text: 'feat: custom route still works', provider: 'custom-provider', model: '自定义模型-α' })
  assert.deepEqual(custom.calls.prepare[0].config, customSelection)
  assert.equal(custom.calls.streams[0].model, customSelection.model)
  assert.deepEqual(describeDshDefaultGeneration({
    getLlm: () => custom.llm,
    getDefaultModelSelection: () => customSelection,
  }), { available: true, provider: 'custom-provider', model: null })
})
