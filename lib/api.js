import { MosaicError, validationError } from './errors.js'

export const MAX_REQUEST_BYTES = 64 * 1024
const MAX_KEY_LENGTH = 8192
const MAX_MESSAGE_LENGTH = 10_000
const MAX_SELECTED_FILES = 500
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,160}$/
const REPO_ID_PATTERN = /^[A-Za-z0-9_-]{1,160}$/
const OID_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const SNAPSHOT_PATTERN = /^[0-9a-f]{64}$/
const GROUPS = new Set(['staged', 'unstaged', 'untracked', 'conflict'])

function requireString(value, field, { maxLength = 1024, pattern = undefined } = {}) {
  if (typeof value !== 'string' || value === '' || value.length > maxLength || value.includes('\0')) {
    throw validationError(`${field} is invalid.`)
  }
  if (pattern && !pattern.test(value)) throw validationError(`${field} is invalid.`)
  return value
}

function requireWorkspaceId(value) {
  return requireString(value, 'workspaceId', { maxLength: 160, pattern: ID_PATTERN })
}

function requireRepoId(value) {
  return requireString(value, 'repoId', { maxLength: 160, pattern: REPO_ID_PATTERN })
}

function requireGroup(value) {
  if (typeof value !== 'string' || !GROUPS.has(value)) throw validationError('group is invalid.')
  return value
}

function requireKey(value) {
  return requireString(value, 'key', { maxLength: MAX_KEY_LENGTH })
}

function requireSelected(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_SELECTED_FILES) {
    throw validationError('selected must be a non-empty array of staged, unstaged or untracked file references.')
  }
  return value.map((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw validationError('Each selected entry must be an object with group and key.')
    }
    for (const field of Object.keys(item)) {
      if (field !== 'group' && field !== 'key') {
        throw validationError(`Unexpected field "${field}" in selected entry.`)
      }
    }
    if (!Object.hasOwn(item, 'group') || !Object.hasOwn(item, 'key')) {
      throw validationError('Each selected entry must contain group and key.')
    }
    const group = requireGroup(item.group)
    if (group === 'conflict') throw validationError('Conflicted files cannot be selected.')
    return { group, key: requireKey(item.key) }
  })
}

function requireLanguage(value) {
  if (value !== 'zh' && value !== 'en') throw validationError('language must be "zh" or "en".')
  return value
}

function requireCommit(value) {
  return requireString(value, 'commit', { maxLength: 64, pattern: OID_PATTERN })
}

const SCHEMAS = {
  scan: {
    workspaceId: requireWorkspaceId,
    fresh: (value) => {
      if (typeof value !== 'boolean') throw validationError('fresh must be a boolean.')
      return value
    },
  },
  stageFile: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    group: requireGroup,
    key: requireKey,
  },
  unstageFile: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    group: requireGroup,
    key: requireKey,
  },
  stageAll: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
  },
  stageSelected: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    selected: requireSelected,
  },
  unstageAll: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
  },
  commit: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    message: (value) => requireString(value, 'message', { maxLength: MAX_MESSAGE_LENGTH }),
    expectedHead: (value) => {
      if (value === null) return null
      return requireString(value, 'expectedHead', { maxLength: 64, pattern: OID_PATTERN })
    },
    expectedSnapshot: (value) => requireString(value, 'expectedSnapshot', { maxLength: 64, pattern: SNAPSHOT_PATTERN }),
    selected: requireSelected,
  },
  generateCommitMessage: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    selected: requireSelected,
    language: requireLanguage,
  },
  diff: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    group: requireGroup,
    key: requireKey,
  },
  log: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
  },
  branches: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
  },
  commitDetail: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    commit: requireCommit,
  },
  commitDiff: {
    workspaceId: requireWorkspaceId,
    repoId: requireRepoId,
    commit: requireCommit,
    key: requireKey,
  },
}

/**
 * Strictly validate one API payload. There is deliberately no cwd, path,
 * command, binary, environment or Git-argument field in any action schema.
 */
export function validateRequest(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.')
  }
  const action = body.action
  if (typeof action !== 'string' || !Object.hasOwn(SCHEMAS, action)) {
    throw validationError('Unknown action.')
  }
  const schema = SCHEMAS[action]
  for (const key of Object.keys(body)) {
    if (key !== 'action' && !Object.hasOwn(schema, key)) {
      throw validationError(`Unexpected field "${key}" for action "${action}".`)
    }
  }
  const parsed = { action }
  for (const [key, validate] of Object.entries(schema)) {
    if (!Object.hasOwn(body, key)) throw validationError(`Missing field "${key}".`)
    parsed[key] = validate(body[key])
  }
  return parsed
}

async function dispatch(request, service) {
  const payload = validateRequest(await readJson(request))
  const signal = request.signal
  switch (payload.action) {
    case 'scan':
      return service.scan(payload.workspaceId, { fresh: payload.fresh ?? false, signal })
    case 'stageFile':
      return service.stageFile(payload.workspaceId, payload.repoId, payload.group, payload.key, { signal })
    case 'unstageFile':
      return service.unstageFile(payload.workspaceId, payload.repoId, payload.group, payload.key, { signal })
    case 'stageAll':
      return service.stageAll(payload.workspaceId, payload.repoId, { signal })
    case 'stageSelected':
      return service.stageSelected(payload.workspaceId, payload.repoId, payload.selected, { signal })
    case 'unstageAll':
      return service.unstageAll(payload.workspaceId, payload.repoId, { signal })
    case 'commit':
      return service.commit(
        payload.workspaceId,
        payload.repoId,
        payload.message,
        payload.expectedHead,
        payload.expectedSnapshot,
        payload.selected,
        { signal },
      )
    case 'generateCommitMessage':
      return service.generateCommitMessage(payload.workspaceId, payload.repoId, payload.selected, payload.language, { signal })
    case 'diff':
      return service.diffEntry(payload.workspaceId, payload.repoId, payload.group, payload.key, { signal })
    case 'log':
      return service.log(payload.workspaceId, payload.repoId, { signal })
    case 'branches':
      return service.branches(payload.workspaceId, payload.repoId, { signal })
    case 'commitDetail':
      return service.commitDetail(payload.workspaceId, payload.repoId, payload.commit, { signal })
    case 'commitDiff':
      return service.commitDiff(payload.workspaceId, payload.repoId, payload.commit, payload.key, { signal })
    default:
      throw validationError('Unknown action.')
  }
}

async function readJson(request) {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    throw new MosaicError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.', { status: 415 })
  }
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (!Number.isFinite(length) || length < 0) throw validationError('Invalid Content-Length.')
    if (length > MAX_REQUEST_BYTES) {
      throw new MosaicError('REQUEST_TOO_LARGE', 'Request body is too large.', { status: 413 })
    }
  }
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_REQUEST_BYTES) {
    throw new MosaicError('REQUEST_TOO_LARGE', 'Request body is too large.', { status: 413 })
  }
  try {
    return JSON.parse(text)
  } catch {
    throw validationError('Request body is not valid JSON.')
  }
}

function jsonResponse(body, status) {
  return Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

/**
 * Host Fetch route handler. DSH Connection admits only an authenticated owner
 * Peer to this exact route and applies its loopback Host/Origin trust fence.
 */
export async function handleApiRequest(request, service) {
  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } }, 405)
  }
  try {
    const data = await dispatch(request, service)
    return jsonResponse({ ok: true, data }, 200)
  } catch (error) {
    if (error instanceof MosaicError) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 400
      return jsonResponse(
        {
          ok: false,
          error: {
            code: error.code,
            message: error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
        },
        status,
      )
    }
    return jsonResponse(
      { ok: false, error: { code: 'INTERNAL', message: 'Unexpected Git Mosaic error.' } },
      500,
    )
  }
}
