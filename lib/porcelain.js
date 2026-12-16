import { MosaicError } from './errors.js'

const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const SHORT_OID = /^[0-9a-f]{4,64}$/
const MODE = /^[0-7]{6}$/
const XY = /^[.MADRCUT]{2}$/

function malformed(message) {
  return new MosaicError('MALFORMED_GIT_OUTPUT', message, { status: 502 })
}

/**
 * Parse `git status --porcelain=v2 --branch -z --untracked-files=all`.
 *
 * NUL is the only record delimiter. Rename/copy records consume one additional
 * NUL-terminated token (the original path); all other records consume exactly
 * one. Paths with spaces, tabs and newlines survive unchanged. Unknown record
 * types are rejected instead of being silently misclassified.
 */
export function parsePorcelainV2(raw) {
  const tokens = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
  const records = tokens.split('\0')
  if (records.at(-1) === '') records.pop()

  const branch = {
    name: null,
    detached: false,
    unborn: false,
    oid: null,
    upstream: null,
    ahead: null,
    behind: null,
  }
  let sawOid = false
  let sawHead = false
  const entries = []
  const changedPaths = new Set()

  function addEntry(kind, status, path, extra = {}) {
    if (path === '') throw malformed('Git reported an empty path')
    const {
      oldPath = null,
      score = '',
      paths = [path],
      diffPaths = oldPath === null ? paths : [path, oldPath],
      indexMode = '',
      indexOid = '',
    } = extra
    entries.push({
      kind,
      key: path,
      path,
      oldPath: oldPath || null,
      status,
      score,
      paths,
      diffPaths,
      indexMode,
      indexOid,
    })
    changedPaths.add(path)
  }

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (record.startsWith('# ')) {
      if (record.startsWith('# branch.oid ')) {
        const value = record.slice('# branch.oid '.length)
        if (value === '(initial)') {
          branch.unborn = true
          branch.oid = null
        } else if (OID.test(value)) {
          branch.oid = value
        } else {
          throw malformed('Invalid branch.oid header')
        }
        sawOid = true
      } else if (record.startsWith('# branch.head ')) {
        const value = record.slice('# branch.head '.length)
        if (value === '(detached)') branch.detached = true
        else branch.name = value
        sawHead = true
      } else if (record.startsWith('# branch.upstream ')) {
        branch.upstream = record.slice('# branch.upstream '.length)
      } else if (record.startsWith('# branch.ab ')) {
        const match = /^\+(\d+) -(\d+)$/.exec(record.slice('# branch.ab '.length))
        if (!match) throw malformed('Invalid branch.ab header')
        branch.ahead = Number(match[1])
        branch.behind = Number(match[2])
      }
      continue
    }

    if (record.startsWith('1 ')) {
      // `1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`: seven fixed fields.
      const parsed = parseFixedFields(record, 7)
      if (!parsed) throw malformed('Malformed ordinary status entry')
      const [xy, sub, headMode, indexMode, worktreeMode, headOid, indexOid] = parsed.fields
      if (!XY.test(xy) || sub.length !== 4
        || ![headMode, indexMode, worktreeMode].every((mode) => MODE.test(mode))
        || ![headOid, indexOid].every((oid) => OID.test(oid))) {
        throw malformed('Malformed ordinary status fields')
      }
      const x = xy[0]
      const y = xy[1]
      if (x !== '.') {
        addEntry('staged', x, parsed.path, {
          score: '',
          paths: [parsed.path],
          indexMode,
          indexOid,
        })
      }
      if (y !== '.') {
        addEntry('unstaged', y, parsed.path, {
          score: '',
          paths: [parsed.path],
        })
      }
      continue
    }

    if (record.startsWith('2 ')) {
      // `2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <Xscore> <path>` plus `origPath`.
      const parsed = parseFixedFields(record, 8)
      if (!parsed) throw malformed('Malformed rename/copy status entry')
      const origPath = records[++i]
      if (origPath === undefined || origPath === '') throw malformed('Missing rename/copy original path')
      const [xy, sub, headMode, indexMode, worktreeMode, headOid, indexOid, xscore] = parsed.fields
      const x = xy[0]
      const y = xy[1]
      const scoreKind = xscore[0]
      if (!XY.test(xy) || sub.length !== 4
        || ![headMode, indexMode, worktreeMode].every((mode) => MODE.test(mode))
        || ![headOid, indexOid].every((oid) => OID.test(oid))
        || !/^[RC]\d+$/.test(xscore) || (scoreKind !== x && scoreKind !== y)) {
        throw malformed('Malformed rename/copy status fields')
      }
      if (x !== '.') {
        addEntry('staged', x, parsed.path, {
          oldPath: origPath,
          score: xscore,
          paths: x === 'R' ? [parsed.path, origPath] : [parsed.path],
          diffPaths: [parsed.path, origPath],
          indexMode,
          indexOid,
        })
      }
      if (y !== '.') {
        addEntry('unstaged', y, parsed.path, {
          oldPath: origPath,
          score: xscore,
          paths: y === 'R' ? [parsed.path, origPath] : [parsed.path],
          diffPaths: [parsed.path, origPath],
        })
      }
      continue
    }

    if (record.startsWith('u ')) {
      // `u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`: nine fields.
      const parsed = parseFixedFields(record, 9)
      if (!parsed) throw malformed('Malformed unmerged status entry')
      const [xy, sub, m1, m2, m3, mW, h1, h2, h3] = parsed.fields
      if (!XY.test(xy) || sub.length !== 4 || ![m1, m2, m3, mW].every((mode) => MODE.test(mode)) || ![h1, h2, h3].every((oid) => OID.test(oid))) {
        throw malformed('Malformed unmerged status fields')
      }
      addEntry('conflict', xy, parsed.path, { score: '', paths: [parsed.path] })
      continue
    }

    if (record.startsWith('? ')) {
      addEntry('untracked', '?', record.slice(2), { score: '', paths: [record.slice(2)] })
      continue
    }

    if (record.startsWith('! ')) continue // ignored records are not requested, tolerate them
    throw malformed('Unknown porcelain v2 record type')
  }

  if (!sawOid || !sawHead) throw malformed('Missing branch headers in porcelain v2 output')

  const order = { conflict: 0, staged: 1, unstaged: 2, untracked: 3 }
  entries.sort((a, b) => order[a.kind] - order[b.kind] || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  const counts = {
    total: changedPaths.size,
    staged: entries.filter((entry) => entry.kind === 'staged').length,
    unstaged: entries.filter((entry) => entry.kind === 'unstaged').length,
    untracked: entries.filter((entry) => entry.kind === 'untracked').length,
    conflicts: entries.filter((entry) => entry.kind === 'conflict').length,
  }

  return { branch, entries, counts }
}

function parseFixedFields(record, fixedCount) {
  // Strip the record type (`1`, `2` or `u`) and its following space, then read
  // exactly fixedCount space-delimited fields; the rest is the literal path.
  const parts = []
  let at = 2
  for (let count = 0; count < fixedCount; count++) {
    const end = record.indexOf(' ', at)
    if (end < 0) return undefined
    parts.push(record.slice(at, end))
    at = end + 1
  }
  return { fields: parts, path: record.slice(at) }
}

/** Parse branch/tag refs emitted by `git for-each-ref` with ten NUL fields. */
export function parseRefs(raw) {
  const locals = []
  const remotes = []
  const tags = []
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
  for (const line of text.split('\n')) {
    if (line === '') continue
    const fields = line.split('\0')
    if (fields.length !== 10) throw malformed('Malformed for-each-ref output')
    const [fullName, shortName, oid, type, peeledOid, peeledType, upstream, track, head, symref] = fields
    if (symref !== '') continue
    if (fullName.startsWith('refs/heads/')) {
      const gone = track.includes('gone')
      const aheadMatch = /ahead (\d+)/.exec(track)
      const behindMatch = /behind (\d+)/.exec(track)
      locals.push({
        name: shortName,
        fullName,
        commit: oid,
        upstream: upstream || null,
        ahead: aheadMatch ? Number(aheadMatch[1]) : null,
        behind: behindMatch ? Number(behindMatch[1]) : null,
        gone,
        current: head === '*',
      })
    } else if (fullName.startsWith('refs/remotes/')) {
      remotes.push({ name: shortName, fullName, commit: oid })
    } else if (fullName.startsWith('refs/tags/')) {
      const commit = type === 'commit' ? oid : peeledType === 'commit' ? peeledOid : null
      if (commit && OID.test(commit)) tags.push({ name: shortName, fullName, commit })
    }
  }
  return { locals, remotes, tags }
}

/** Parse `%H %h %P %an %aI %s` fields separated by NUL, one commit per six tokens. */
export function parseCommitLog(raw) {
  const tokens = (Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)).split('\0')
  if (tokens.at(-1) === '') tokens.pop()
  if (tokens.length === 0) return []
  if (tokens.length % 6 !== 0) throw malformed('Malformed commit log output')
  const commits = []
  for (let i = 0; i < tokens.length; i += 6) {
    const [oid, shortOid, parents, author, date, subject] = tokens.slice(i, i + 6)
    if (!OID.test(oid) || !SHORT_OID.test(shortOid)) throw malformed('Invalid commit object id')
    if (parents !== '' && !parents.split(' ').every((oid) => OID.test(oid))) {
      throw malformed('Invalid parent object id')
    }
    commits.push({
      oid,
      shortOid,
      parents: parents === '' ? [] : parents.split(' '),
      author,
      date,
      subject,
    })
  }
  return commits
}

/** Parse the ten NUL-separated `git show -s --pretty=format:` commit detail fields. */
export function parseCommitDetail(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
  const fields = text.split('\0')
  if (fields.length !== 10) throw malformed('Malformed commit detail output')
  const [oid, shortOid, parents, authorName, authorEmail, authorDate, committerName, committerEmail, commitDate, rawMessage] = fields
  if (!OID.test(oid) || !SHORT_OID.test(shortOid)) throw malformed('Invalid commit object id')
  if (parents !== '' && !parents.split(' ').every((value) => OID.test(value))) {
    throw malformed('Invalid parent object id')
  }
  const message = rawMessage.replace(/\n+$/, '')
  const subject = message.split('\n', 1)[0] ?? ''
  return {
    oid,
    shortOid,
    parents: parents === '' ? [] : parents.split(' '),
    author: { name: authorName, email: authorEmail, date: authorDate },
    committer: { name: committerName, email: committerEmail, date: commitDate },
    subject,
    message,
  }
}

/** Parse `--name-status -z` output; rename/copy records carry old then new path. */
export function parseNameStatus(raw) {
  const tokens = (Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)).split('\0')
  if (tokens.at(-1) === '') tokens.pop()
  const files = []
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i++]
    const kind = token[0]
    if (!/^[A-Z][0-9]*$/.test(token)) throw malformed('Malformed name-status record')
    if (kind === 'R' || kind === 'C') {
      const oldPath = tokens[i++]
      const path = tokens[i++]
      if (!oldPath || !path) throw malformed('Incomplete rename/copy name-status record')
      files.push({ status: kind, score: token.slice(1), oldPath, path, key: path })
    } else {
      const path = tokens[i++]
      if (path === undefined || path === '') throw malformed('Incomplete name-status record')
      files.push({ status: kind, score: token.slice(1), oldPath: null, path, key: path })
    }
  }
  return files
}
