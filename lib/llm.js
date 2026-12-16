import { randomUUID } from 'node:crypto'
import { MosaicError } from './errors.js'

export const LLM_LIMITS = Object.freeze({
  timeoutMs: 25_000,
  maxOutputTokens: 160,
  reasoningMaxOutputTokens: 2048,
  maxOutputChars: 160,
})

// Declared by this auxiliary producer; passed through DSH as model-hidden metadata.
export const LLM_AUXILIARY_PURPOSE = 'git-mosaic-commit-message'

const SAFE_FAILURE_CODES = new Set(`
  ABORTED ACCOUNT_QUOTA ACCOUNT_SIGN_IN_REQUIRED ACCOUNT_TOKEN_INVALID AUTH
  CLIENT_UPGRADE_REQUIRED CONTENT_REFUSED CONTEXT_WINDOW_EXCEEDED DISCOVERY_FAILED
  DISCOVERY_UNSUPPORTED DUPLICATE_ADAPTER DUPLICATE_DIRECTORY DUPLICATE_DISCOVERY
  EMPTY_RESPONSE FILES_API IMAGE_OFFLOAD_REQUIRED INVALID_ADAPTER INVALID_CATALOG
  INVALID_CONFIG INVALID_CREDENTIAL INVALID_DIRECTORY INVALID_DISCOVERY
  INVALID_MODEL_CONTEXT INVALID_MODEL_INFO INVALID_MODEL_MAX_TOKENS
  INVALID_MODEL_REASONING INVALID_PREPARED_CALL INVALID_REPLAY_STATE INVALID_REQUEST
  INVALID_RESPONSE INVALID_TOOL_ARGUMENTS MALFORMED_RESPONSE MISSING_CREDENTIAL
  MODEL_SWITCH_COMPACTION_FAILED MODEL_UNSUPPORTED NO_ADAPTER NO_CREDENTIAL_STORE
  NO_DISCOVERY PI_AI_ERROR QUOTA RATE_LIMIT REGISTRATION_DISPOSED REQUEST_EXTENSION
  REQUEST_HEADERS SERVER STREAM_CLOSED TIMEOUT TRANSPORT UNKNOWN UNKNOWN_MODEL
  UNSTORABLE_PROVIDER_ID UNSUPPORTED_CONTENT UNSUPPORTED_OPTION
  UNSUPPORTED_REASONING_EFFORT
`.trim().split(/\s+/))

const FINISH_KINDS = new Set(['stop', 'max-tokens', 'tool-calls', 'aborted', 'error'])

const SAFE_ERRORS = Object.freeze({
  LLM_UNAVAILABLE: {
    code: 'LLM_UNAVAILABLE',
    message: 'No available DSH default model is configured for commit message generation.',
    status: 503,
  },
  LLM_TIMEOUT: {
    code: 'LLM_TIMEOUT',
    message: 'Commit message generation timed out. Try again or write the message manually.',
    status: 504,
  },
  LLM_OUTPUT_TRUNCATED: {
    code: 'LLM_OUTPUT_TRUNCATED',
    message: 'The model output was cut off before a complete commit message was produced.',
    status: 502,
  },
  LLM_RATE_LIMITED: {
    code: 'LLM_RATE_LIMITED',
    message: 'The configured model provider is rate limiting requests. Wait and try again or write the message manually.',
    status: 429,
  },
  LLM_QUOTA_EXCEEDED: {
    code: 'LLM_QUOTA_EXCEEDED',
    message: 'The configured model account has no remaining quota. Check the model account or write the message manually.',
    status: 429,
  },
  LLM_AUTH: {
    code: 'LLM_AUTH',
    message: 'The configured model provider rejected authentication or requires sign-in.',
    status: 401,
  },
  LLM_FAILED: {
    code: 'LLM_FAILED',
    message: 'Commit message generation failed. Try again or write the message manually.',
    status: 502,
  },
  LLM_BAD_OUTPUT: {
    code: 'LLM_BAD_OUTPUT',
    message: 'The model did not return a usable single-line commit message. Write one manually or try again.',
    status: 502,
  },
  LLM_INPUT_TOO_LARGE: {
    code: 'LLM_INPUT_TOO_LARGE',
    message: 'The selected diffs are too large or exceed the model context. Select fewer or smaller files, or write the message manually.',
    status: 413,
  },
  LLM_MODEL_UNAVAILABLE: {
    code: 'LLM_MODEL_UNAVAILABLE',
    message: 'The selected generation model is not available in the configured DSH catalog. Choose another model or follow the DSH default.',
    status: 422,
  },
})

function safeError(code, diagnostic = undefined) {
  const entry = SAFE_ERRORS[code] ?? SAFE_ERRORS.LLM_FAILED
  return new MosaicError(entry.code, entry.message, {
    status: entry.status,
    ...(diagnostic === undefined ? {} : { details: { diagnostic } }),
  })
}

function abortedError() {
  return new MosaicError('ABORTED', 'The request was cancelled.', { status: 499 })
}

function safeModelToken(value) {
  if (typeof value !== 'string' || value === '' || value.length > 160) return null
  return /^[A-Za-z0-9._:/@+\-]+$/.test(value) ? value : null
}

function safeFailureCode(code) {
  if (typeof code !== 'string') return null
  if (SAFE_FAILURE_CODES.has(code)) return code
  return /^HTTP_[1-5]\d\d$/.test(code) ? code : null
}

function safeHttpStatus(status) {
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : null
}

function finiteElapsed(startedAt) {
  return Math.max(0, Math.trunc(Date.now() - startedAt))
}

/**
 * Safe, short, user-visible metadata for the configured DSH default model.
 * Never returns credentials, headers, endpoints, or provider error text.
 */
export function describeDshDefaultGeneration({ getLlm, getDefaultModelSelection } = {}) {
  let llm
  let selection
  try {
    llm = getLlm?.()
    selection = getDefaultModelSelection?.()
  } catch {
    return { available: false, provider: null, model: null }
  }
  const rawProvider = selection?.provider
  const rawModel = selection?.model
  const provider = safeModelToken(rawProvider)
  const model = safeModelToken(rawModel)
  let available = false
  if (llm && typeof llm.listProviders === 'function' && typeof llm.prepareCall === 'function' &&
      typeof rawProvider === 'string' && rawProvider !== '' && typeof rawModel === 'string' && rawModel !== '') {
    try {
      const providers = llm.listProviders()
      available = Array.isArray(providers) && providers.some((entry) => entry && entry.id === rawProvider)
    } catch {
      available = false
    }
  }
  return { available, provider, model }
}

function safeCatalogLabel(value, fallback, maxLength = 160) {
  if (typeof value === 'string') {
    const clean = value.replace(/[\0-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    if (clean) return clean
  }
  return fallback
}

function projectCatalogModels(rawModels, seen, remaining) {
  const models = []
  if (!Array.isArray(rawModels)) return models
  for (const raw of rawModels) {
    if (models.length >= remaining) break
    if (!raw || typeof raw !== 'object') continue
    const id = safeModelToken(raw.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push({
      id,
      name: safeCatalogLabel(raw.name, id),
    })
  }
  return models
}

function projectCatalogProviders(rawProviders, { maxProviders = 100, maxModels = 500 } = {}) {
  const providers = []
  let remainingModels = maxModels
  if (!Array.isArray(rawProviders)) return providers
  for (const raw of rawProviders) {
    if (providers.length >= maxProviders || remainingModels <= 0) break
    if (!raw || typeof raw !== 'object') continue
    const id = safeModelToken(raw.id)
    if (!id || providers.some((provider) => provider.id === id)) continue
    const models = projectCatalogModels(raw.models, new Set(), remainingModels)
    if (models.length === 0) continue
    remainingModels -= models.length
    providers.push({ id, name: safeCatalogLabel(raw.name, id), models })
  }
  return providers
}

/**
 * Read the official DSH model catalog for the generation-model selector.
 * Prefer the Host modelController catalog; profiles without that service may
 * use the public llm provider/model listing. Only provider ids, display names,
 * model ids/names and the safe default projection leave this module. Provider
 * failures and raw error text are deliberately dropped.
 */
export async function describeDshGenerationCatalog({
  getLlm,
  getModelController,
  getDefaultModelSelection,
} = {}) {
  const defaultModel = describeDshDefaultGeneration({ getLlm, getDefaultModelSelection })
  let llm
  let controller
  try { llm = getLlm?.() } catch { llm = undefined }
  try { controller = getModelController?.() } catch { controller = undefined }

  let providers = []
  let catalogAvailable = false
  if (controller && typeof controller.catalog === 'function') {
    try {
      const rawCatalog = await controller.catalog()
      providers = projectCatalogProviders(rawCatalog?.groups)
      catalogAvailable = true
    } catch {
      providers = []
    }
  }
  if (providers.length === 0 && llm && typeof llm.listProviders === 'function') {
    try {
      const listed = llm.listProviders()
      if (Array.isArray(listed)) {
        const fallbackGroups = []
        for (const provider of listed) {
          const id = safeModelToken(provider?.id)
          if (!id) continue
          try {
            const models = typeof llm.listModels === 'function' ? await llm.listModels(id) : []
            fallbackGroups.push({ id, name: safeCatalogLabel(provider?.name, id), models })
          } catch {
            // Isolate one provider's catalog failure; never forward its text.
          }
        }
        providers = projectCatalogProviders(fallbackGroups)
        catalogAvailable = true
      }
    } catch {
      // Keep the safe default-only projection when catalog discovery fails.
    }
  }
  return {
    default: {
      available: defaultModel.available === true,
      provider: defaultModel.provider ?? null,
      model: defaultModel.model ?? null,
    },
    providers,
    catalogAvailable,
  }
}

/**
 * Keep only a short, single-line subject. Provider error text and raw model
 * reasoning never enter the result.
 */
export function normalizeGeneratedMessage(raw, maxChars = LLM_LIMITS.maxOutputChars) {
  if (typeof raw !== 'string') return ''
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  let line = ''
  for (const candidate of lines) {
    let value = candidate.trim()
    if (!value) continue
    if (value.startsWith('```')) {
      value = value.replace(/^```(?:\w+)?\s*/, '').replace(/\s*```$/, '').trim()
      if (!value) continue
    }
    line = value
    break
  }
  if (!line) return ''
  line = line
    .replace(/^(?:commit\s+(?:message|subject)|subject|提交信息|提交说明|提交主题)\s*[:：]\s*/i, '')
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!line || line.includes('\0') || line.length > maxChars) return ''
  return line
}

/**
 * Pick the least reasoning and a bounded output budget suited to one short
 * commit subject. Models without an "off" effort keep the lowest supported
 * effort and receive enough tokens for reasoning plus the final subject.
 */
export function selectShortTaskControls(model, { maxOutputTokens = LLM_LIMITS.maxOutputTokens, reasoningMaxOutputTokens = LLM_LIMITS.reasoningMaxOutputTokens } = {}) {
  const efforts = Array.isArray(model?.reasoning?.efforts)
    ? model.reasoning.efforts.map((effort) => effort && typeof effort.id === 'string' ? effort.id : null).filter(Boolean)
    : []
  let reasoningEffort
  if (efforts.length > 0) {
    const pick = (wanted) => efforts.find((id) => id.toLowerCase() === wanted)
    reasoningEffort = pick('off') ?? pick('none') ?? pick('minimal') ?? pick('low') ?? efforts[0]
  }
  const reasoningActive = reasoningEffort !== undefined && reasoningEffort.toLowerCase() !== 'off' && reasoningEffort.toLowerCase() !== 'none'
  let maxTokens = reasoningActive ? reasoningMaxOutputTokens : maxOutputTokens
  if (Number.isSafeInteger(model?.defaultMaxTokens) && model.defaultMaxTokens > 0) {
    maxTokens = Math.min(maxTokens, model.defaultMaxTokens)
  }
  return {
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    maxTokens: Math.max(1, Math.trunc(maxTokens)),
  }
}

function abortRace(promise, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      promise.catch(() => {})
      reject(new Error('aborted'))
      return
    }
    const onAbort = () => reject(new Error('aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

function classifyFailureCode(failureCode, fallback = undefined) {
  switch (failureCode) {
    case 'TIMEOUT':
      return { code: 'LLM_TIMEOUT', category: 'timeout' }
    case 'RATE_LIMIT':
      return { code: 'LLM_RATE_LIMITED', category: 'rate_limited' }
    case 'QUOTA':
    case 'ACCOUNT_QUOTA':
      return { code: 'LLM_QUOTA_EXCEEDED', category: 'quota_exceeded' }
    case 'AUTH':
    case 'MISSING_CREDENTIAL':
    case 'INVALID_CREDENTIAL':
    case 'ACCOUNT_SIGN_IN_REQUIRED':
    case 'ACCOUNT_TOKEN_INVALID':
      return { code: 'LLM_AUTH', category: 'auth' }
    case 'EMPTY_RESPONSE':
      return { code: 'LLM_BAD_OUTPUT', category: 'empty_output' }
    case 'CONTEXT_WINDOW_EXCEEDED':
      return { code: 'LLM_INPUT_TOO_LARGE', category: 'context_window' }
    case 'ABORTED':
      return { code: 'LLM_FAILED', category: 'provider_aborted' }
    default:
      return fallback
  }
}

function classifyFinishFailure(finishKind, failureCode) {
  if (finishKind === 'max-tokens') return { code: 'LLM_OUTPUT_TRUNCATED', category: 'output_truncated' }
  if (finishKind === 'tool-calls') return { code: 'LLM_BAD_OUTPUT', category: 'tool_output' }
  if (finishKind === 'aborted') return { code: 'LLM_FAILED', category: 'provider_aborted' }
  if (finishKind !== 'error') return { code: 'LLM_FAILED', category: 'provider_error' }
  return classifyFailureCode(failureCode, { code: 'LLM_FAILED', category: 'provider_error' })
}

/**
 * Adapt the Host's own LLM service into one plain-text auxiliary request.
 * This path uses the DSH default model with an isolated per-call routing ID,
 * a declared auxiliary purpose, no tools, and no retries. All upstream error
 * messages are replaced with fixed, credential-free diagnostics before they
 * reach the API or Host log.
 */
export function createDshLlmTextGenerator({
  getLlm,
  getDefaultModelSelection,
  timeoutMs = LLM_LIMITS.timeoutMs,
  maxOutputTokens = LLM_LIMITS.maxOutputTokens,
  reasoningMaxOutputTokens = LLM_LIMITS.reasoningMaxOutputTokens,
  maxOutputChars = LLM_LIMITS.maxOutputChars,
  createRoutingId = () => randomUUID(),
  reportDiagnostic = undefined,
} = {}) {
  return async function generateText({ system, input, signal, model: requestedModel } = {}) {
    const startedAt = Date.now()
    let provider = null
    let model = null
    let reasoningEffort = null
    let maxTokens = null
    let finishKind = null
    let failureCode = null
    let httpStatus = null
    let text = ''

    function emitDiagnostic(category) {
      const diagnostic = {
        category,
        provider,
        model,
        reasoningEffort,
        maxTokens,
        finishKind,
        failureCode,
        httpStatus,
        hasText: text.length > 0,
        elapsedMs: finiteElapsed(startedAt),
      }
      try { reportDiagnostic?.(diagnostic) } catch { /* diagnostics must never affect generation */ }
      return diagnostic
    }
    function fail(code, category) {
      throw safeError(code, emitDiagnostic(category))
    }

    let llm
    let selection
    const explicitModel = requestedModel !== undefined && requestedModel !== null
    try {
      llm = getLlm?.()
      selection = getDefaultModelSelection?.()
    } catch {
      fail('LLM_UNAVAILABLE', 'unavailable')
    }
    const routeProvider = explicitModel ? requestedModel?.provider : selection?.provider
    const routeModel = explicitModel ? requestedModel?.model : selection?.model
    provider = safeModelToken(routeProvider)
    model = safeModelToken(routeModel)
    if (!llm || typeof llm.prepareCall !== 'function' || typeof llm.listProviders !== 'function') {
      fail('LLM_UNAVAILABLE', 'unavailable')
    }
    if (explicitModel) {
      if (typeof routeProvider !== 'string' || routeProvider === '' || typeof routeModel !== 'string' || routeModel === '') {
        fail('LLM_MODEL_UNAVAILABLE', 'model_unavailable')
      }
    } else if (
      !selection ||
      typeof selection.provider !== 'string' || selection.provider === '' ||
      typeof selection.model !== 'string' || selection.model === ''
    ) {
      fail('LLM_UNAVAILABLE', 'unavailable')
    }
    let registered = false
    try {
      const providers = llm.listProviders()
      registered = Array.isArray(providers) && providers.some((candidate) => candidate && candidate.id === routeProvider)
    } catch (error) {
      if (error instanceof MosaicError) throw error
      registered = false
    }
    if (!registered) {
      fail(explicitModel ? 'LLM_MODEL_UNAVAILABLE' : 'LLM_UNAVAILABLE', explicitModel ? 'model_unavailable' : 'unavailable')
    }
    if (signal?.aborted) throw abortedError()

    const controller = new AbortController()
    let timedOut = false
    let limitExceeded = false
    const onAbort = () => controller.abort()
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, Math.max(1, timeoutMs))
    const abortOutcome = () => {
      if (signal?.aborted) return { code: 'ABORTED', category: 'aborted' }
      if (timedOut) return { code: 'LLM_TIMEOUT', category: 'timeout' }
      if (limitExceeded) return { code: 'LLM_BAD_OUTPUT', category: 'output_too_long' }
      return { code: 'LLM_FAILED', category: 'provider_error' }
    }
    const throwAbortOutcome = () => {
      const outcome = abortOutcome()
      if (outcome.code === 'ABORTED') {
        emitDiagnostic('aborted')
        throw abortedError()
      }
      fail(outcome.code, outcome.category)
    }

    // A fresh component-owned opaque ID keeps each independent auxiliary
    // request isolated. DSH passes it through to adapters as sessionId;
    // OpenCode Go uses this value for its required per-conversation header.
    let routingId
    try {
      const candidate = String(createRoutingId())
      routingId = candidate.length > 0 && candidate.length <= 128 && !candidate.includes('\0') ? candidate : randomUUID()
    } catch {
      routingId = randomUUID()
    }

    try {
      if (explicitModel) {
        // Explicit catalog validation shares the generation timeout/abort
        // boundary. A slow catalog can never hold the request open forever.
        const catalogLookup = (async () => {
          if (typeof llm.isModelInCatalog === 'function') {
            return await llm.isModelInCatalog(routeProvider, routeModel)
          }
          if (typeof llm.listModels === 'function') {
            const models = await llm.listModels(routeProvider)
            return Array.isArray(models) && models.some((candidate) => candidate && candidate.id === routeModel)
          }
          return false
        })()
        let listed = false
        try {
          listed = await abortRace(catalogLookup, controller.signal)
        } catch {
          if (controller.signal.aborted) throwAbortOutcome()
          listed = false
        }
        if (controller.signal.aborted) throwAbortOutcome()
        if (!listed) fail('LLM_MODEL_UNAVAILABLE', 'model_unavailable')
      }
      let desiredControls = { maxTokens }
      let call
      try {
        call = await llm.prepareCall(
          { provider: routeProvider, model: routeModel },
          controller.signal,
          (controls, resolvedModel) => {
            desiredControls = selectShortTaskControls(resolvedModel, { maxOutputTokens, reasoningMaxOutputTokens })
            return { ...controls, ...desiredControls }
          },
        )
      } catch (error) {
        if (controller.signal.aborted) throwAbortOutcome()
        failureCode = safeFailureCode(error?.code)
        httpStatus = safeHttpStatus(error?.status)
        const mapped = classifyFailureCode(failureCode)
        if (mapped) fail(mapped.code, mapped.category)
        fail('LLM_UNAVAILABLE', 'prepare_failed')
      }
      if (controller.signal.aborted) throwAbortOutcome()
      if (!call || typeof call.stream !== 'function' || !call.config ||
          call.config.provider !== routeProvider || call.config.model !== routeModel) {
        fail('LLM_UNAVAILABLE', 'prepare_failed')
      }
      reasoningEffort = typeof call.config.reasoningEffort === 'string' ? call.config.reasoningEffort : null
      maxTokens = Number.isSafeInteger(call.config.maxTokens) ? call.config.maxTokens : (desiredControls.maxTokens ?? maxOutputTokens)

      const options = {
        ...call.config,
        messages: [{ role: 'user', content: [{ type: 'text', text: input }] }],
        system,
        sessionId: routingId,
        purpose: LLM_AUXILIARY_PURPOSE,
        signal: controller.signal,
      }
      let sawFinish = false
      let sawToolOutput = false
      let protocolError = false
      let lastFailure = null
      let iterator
      try {
        iterator = call.stream(options)[Symbol.asyncIterator]()
      } catch (error) {
        if (controller.signal.aborted) throwAbortOutcome()
        failureCode = safeFailureCode(error?.code)
        httpStatus = safeHttpStatus(error?.status)
        const mapped = classifyFailureCode(failureCode, { code: 'LLM_FAILED', category: 'stream_setup_failed' })
        fail(mapped.code, mapped.category)
      }
      try {
        while (true) {
          const next = await abortRace(iterator.next(), controller.signal)
          if (next.done) break
          const chunk = next.value
          if (!chunk || typeof chunk !== 'object') continue
          if (sawFinish) {
            protocolError = true
            continue
          }
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
            text += chunk.text
            if (text.length > maxOutputChars * 4) {
              limitExceeded = true
              controller.abort()
              throw mapAbortError()
            }
          } else if (chunk.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string' && !text) {
            text = chunk.block.text
          } else if (chunk.type === 'tool-call-delta'
            || (chunk.type === 'block-start' && chunk.blockType === 'tool-call')
            || (chunk.type === 'block-end' && chunk.block?.type === 'tool-call')) {
            sawToolOutput = true
          } else if (chunk.type === 'finish') {
            sawFinish = true
            const kind = chunk.reason?.kind
            finishKind = FINISH_KINDS.has(kind) ? kind : 'unknown'
            if (finishKind === 'tool-calls') sawToolOutput = true
            if (finishKind === 'error' || finishKind === 'aborted') {
              lastFailure = chunk.reason?.failure && typeof chunk.reason.failure === 'object' ? chunk.reason.failure : null
              failureCode = safeFailureCode(lastFailure?.code)
              httpStatus = safeHttpStatus(lastFailure?.status)
            }
          }
        }
      } catch (error) {
        if (error instanceof MosaicError) throw error
        if (controller.signal.aborted) throwAbortOutcome()
        if (error?.name === 'AbortError') throwAbortOutcome()
        failureCode = safeFailureCode(error?.code)
        httpStatus = safeHttpStatus(error?.status)
        const mapped = classifyFailureCode(failureCode, { code: 'LLM_FAILED', category: 'stream_error' })
        fail(mapped.code, mapped.category)
      } finally {
        if (controller.signal.aborted && typeof iterator.return === 'function') {
          Promise.resolve(iterator.return()).catch(() => {})
        }
      }
      if (controller.signal.aborted) throwAbortOutcome()
      if (protocolError) fail('LLM_BAD_OUTPUT', 'protocol_error')
      if (!sawFinish) fail('LLM_BAD_OUTPUT', 'incomplete_stream')
      if (sawToolOutput || finishKind === 'tool-calls') fail('LLM_BAD_OUTPUT', 'tool_output')
      if (finishKind === 'error' || finishKind === 'aborted') {
        const mapped = classifyFinishFailure(finishKind, failureCode)
        fail(mapped.code, mapped.category)
      }
      if (finishKind === 'max-tokens') fail('LLM_OUTPUT_TRUNCATED', 'output_truncated')
      if (finishKind !== 'stop') fail('LLM_FAILED', 'provider_error')
      const normalized = normalizeGeneratedMessage(text, maxOutputChars)
      if (!normalized) fail('LLM_BAD_OUTPUT', text.trim() ? 'unusable_output' : 'empty_output')
      return { text: normalized, provider: routeProvider, model: routeModel }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

// Kept local so the streaming loop can throw an abort marker that is mapped
// through the same timeout/limit/abort classifier instead of a provider error.
function mapAbortError() {
  const error = new Error('generation aborted')
  error.name = 'AbortError'
  return error
}
