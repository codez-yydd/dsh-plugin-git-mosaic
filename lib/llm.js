import { MosaicError } from './errors.js'

export const LLM_LIMITS = Object.freeze({
  timeoutMs: 25_000,
  maxOutputTokens: 160,
  maxOutputChars: 160,
})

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
})

function safeError(code) {
  const entry = SAFE_ERRORS[code]
  return new MosaicError(entry.code, entry.message, { status: entry.status })
}

function abortedError() {
  return new MosaicError('ABORTED', 'The request was cancelled.', { status: 499 })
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

/**
 * Adapt the Host's own LLM service into one plain-text auxiliary request.
 * This path uses the user's DSH default model, one Host stream, no session,
 * no tools and no retries. All upstream failures are replaced with fixed,
 * credential-free messages before they reach the API.
 */
export function createDshLlmTextGenerator({
  getLlm,
  getDefaultModelSelection,
  timeoutMs = LLM_LIMITS.timeoutMs,
  maxOutputTokens = LLM_LIMITS.maxOutputTokens,
  maxOutputChars = LLM_LIMITS.maxOutputChars,
} = {}) {
  return async function generateText({ system, input, signal } = {}) {
    let llm
    let selection
    try {
      llm = getLlm?.()
      selection = getDefaultModelSelection?.()
    } catch {
      throw safeError('LLM_UNAVAILABLE')
    }
    if (!llm || typeof llm.prepareCall !== 'function' || typeof llm.listProviders !== 'function') {
      throw safeError('LLM_UNAVAILABLE')
    }
    if (
      !selection ||
      typeof selection.provider !== 'string' || selection.provider === '' ||
      typeof selection.model !== 'string' || selection.model === ''
    ) {
      throw safeError('LLM_UNAVAILABLE')
    }
    try {
      const providers = llm.listProviders()
      if (!Array.isArray(providers) || !providers.some((provider) => provider && provider.id === selection.provider)) {
        throw safeError('LLM_UNAVAILABLE')
      }
    } catch (error) {
      if (error instanceof MosaicError) throw error
      throw safeError('LLM_UNAVAILABLE')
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
    const mapAbort = () => {
      if (signal?.aborted) return abortedError()
      if (timedOut) return safeError('LLM_TIMEOUT')
      if (limitExceeded) return safeError('LLM_BAD_OUTPUT')
      return safeError('LLM_FAILED')
    }

    try {
      const config = {
        provider: selection.provider,
        model: selection.model,
        maxTokens: maxOutputTokens,
      }
      if (selection.reasoningEffort !== undefined && selection.reasoningEffort !== null) {
        config.reasoningEffort = selection.reasoningEffort
      }
      let call
      try {
        call = await llm.prepareCall(config, controller.signal)
      } catch {
        throw controller.signal.aborted ? mapAbort() : safeError('LLM_UNAVAILABLE')
      }
      if (controller.signal.aborted) throw mapAbort()
      if (!call || typeof call.stream !== 'function' || !call.config ||
          call.config.provider !== selection.provider || call.config.model !== selection.model) {
        throw safeError('LLM_UNAVAILABLE')
      }

      const options = {
        ...call.config,
        messages: [{ role: 'user', content: [{ type: 'text', text: input }] }],
        system,
        signal: controller.signal,
      }
      let text = ''
      let finishKind = null
      let sawToolCall = false
      const iterator = call.stream(options)[Symbol.asyncIterator]()
      try {
        while (true) {
          const next = await abortRace(iterator.next(), controller.signal)
          if (next.done) break
          const chunk = next.value
          if (!chunk || typeof chunk !== 'object') continue
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
            text += chunk.text
            if (text.length > maxOutputChars * 4) {
              limitExceeded = true
              controller.abort()
              throw mapAbort()
            }
          } else if (chunk.type === 'tool-call-delta') {
            sawToolCall = true
          } else if (chunk.type === 'finish') {
            finishKind = chunk.reason?.kind ?? null
          }
        }
      } catch (error) {
        if (controller.signal.aborted) throw mapAbort()
        if (error instanceof MosaicError) throw error
        throw safeError('LLM_FAILED')
      } finally {
        if (controller.signal.aborted && typeof iterator.return === 'function') {
          Promise.resolve(iterator.return()).catch(() => {})
        }
      }
      if (controller.signal.aborted) throw mapAbort()
      if (sawToolCall || finishKind === 'tool-calls') throw safeError('LLM_BAD_OUTPUT')
      if (finishKind !== 'stop') throw safeError('LLM_FAILED')
      const normalized = normalizeGeneratedMessage(text, maxOutputChars)
      if (!normalized) throw safeError('LLM_BAD_OUTPUT')
      return { text: normalized, provider: selection.provider, model: selection.model }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}
