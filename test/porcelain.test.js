import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseCommitDetail,
  parseCommitLog,
  parseNameStatus,
  parsePorcelainV2,
  parseRefs,
} from '../lib/porcelain.js'

const header =
  '# branch.oid 1111111111111111111111111111111111111111\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -3\0'
const oid = 'a'.repeat(40)
const other = 'b'.repeat(40)

test('porcelain v2 -z parses mixed status, rename, conflicts and quirky paths', () => {
  const raw =
    header +
    `1 MM N... 100644 100644 100644 ${oid} ${other} mixed file.txt\0` +
    `2 R. N... 100644 100644 100644 ${oid} ${other} R100 new:name.txt\0old:name.txt\0` +
    '? untracked with spaces.txt\0' +
    '? line\nbreak.txt\0' +
    '? :(glob)*.txt\0' +
    `u UU N... 100644 100644 100644 100644 ${oid} ${other} ${oid} conflict.txt\0`
  const parsed = parsePorcelainV2(raw)
  assert.deepEqual(parsed.counts, { total: 6, staged: 2, unstaged: 1, untracked: 3, conflicts: 1 })
  assert.equal(parsed.branch.name, 'main')
  assert.equal(parsed.branch.upstream, 'origin/main')
  assert.equal(parsed.branch.ahead, 2)
  assert.equal(parsed.branch.behind, 3)
  const stagedRename = parsed.entries.find((entry) => entry.kind === 'staged' && entry.path === 'new:name.txt')
  assert.equal(stagedRename.oldPath, 'old:name.txt')
  assert.deepEqual(stagedRename.paths, ['new:name.txt', 'old:name.txt'])
  assert.equal(stagedRename.indexOid, other)
  const mixedStaged = parsed.entries.find((entry) => entry.kind === 'staged' && entry.path === 'mixed file.txt')
  const mixedUnstaged = parsed.entries.find((entry) => entry.kind === 'unstaged' && entry.path === 'mixed file.txt')
  assert.equal(mixedStaged.key, mixedUnstaged.key)
  assert.equal(mixedStaged.indexOid, other)
  assert.ok(parsed.entries.some((entry) => entry.kind === 'untracked' && entry.path === 'line\nbreak.txt'))
  assert.ok(parsed.entries.some((entry) => entry.kind === 'untracked' && entry.path === ':(glob)*.txt'))
  assert.equal(parsed.entries.find((entry) => entry.kind === 'conflict')?.status, 'UU')
})

test('porcelain v2 handles unborn and detached branches', () => {
  const unborn = parsePorcelainV2('# branch.oid (initial)\0# branch.head main\0? a.txt\0')
  assert.equal(unborn.branch.unborn, true)
  assert.equal(unborn.branch.oid, null)
  assert.equal(unborn.branch.name, 'main')
  const detached = parsePorcelainV2(`# branch.oid ${oid}\0# branch.head (detached)\0`)
  assert.equal(detached.branch.detached, true)
  assert.equal(detached.branch.name, null)
  assert.deepEqual(detached.counts, { total: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0 })
})

test('porcelain v2 rejects unknown or truncated records instead of misclassifying', () => {
  assert.throws(() => parsePorcelainV2(header + '9 surprise\0'), /Unknown porcelain/)
  assert.throws(
    () => parsePorcelainV2(header + `2 R. N... 100644 100644 100644 ${oid} ${other} R100 renamed.txt\0`),
    /Missing rename/,
  )
  assert.throws(() => parsePorcelainV2('# branch.oid (initial)\0? file\0'), /Missing branch headers/)
  assert.throws(() => parsePorcelainV2(header + '1 MM N... 100644 100644 100644 short short broken\0'), /ordinary status/)
})

test('strict NUL parsers cover log, refs, name-status and commit details', () => {
  const log = parseCommitLog(
    [
      oid, 'aaaaaaa', other, 'Alice', '2026-01-01T00:00:00Z', 'second',
      other, 'bbbbbbb', '', 'Bob', '2025-01-01T00:00:00Z', 'first',
    ].join('\u0000') + '\u0000',
  )
  assert.equal(log.length, 2)
  assert.deepEqual(log[0].parents, [other])
  assert.deepEqual(log[1].parents, [])
  assert.throws(
    () => parseCommitLog([oid, 'short\n' + other, other, 'A', 'date', 'subject'].join('\u0000') + '\u0000'),
    /Invalid commit object id/,
  )

  const refs = parseRefs(
    [
      `refs/heads/main\0main\0${oid}\0commit\0\0\0origin/main\0[ahead 2, behind 1]\0*\0`,
      `refs/heads/topic\0topic\0${other}\0commit\0\0\0\0\0 \0`,
      `refs/remotes/origin/main\0origin/main\0${oid}\0commit\0\0\0\0\0 \0`,
      `refs/remotes/origin/HEAD\0origin/HEAD\0${oid}\0commit\0\0\0\0\0 \0refs/remotes/origin/main`,
      `refs/tags/v1\0v1\0${other}\0tag\0${oid}\0commit\0\0\0 \0`,
    ].join('\n'),
  )
  assert.equal(refs.locals.length, 2)
  assert.deepEqual(refs.locals[0], {
    name: 'main',
    fullName: 'refs/heads/main',
    commit: oid,
    upstream: 'origin/main',
    ahead: 2,
    behind: 1,
    gone: false,
    current: true,
  })
  assert.deepEqual(refs.remotes.map((ref) => ref.name), ['origin/main'])
  assert.deepEqual(refs.tags, [{ name: 'v1', fullName: 'refs/tags/v1', commit: oid }])

  const files = parseNameStatus(`R100\0old name.txt\0new name.txt\0M\0plain.txt\0A\0:odd\0`)
  assert.deepEqual(files, [
    { status: 'R', score: '100', oldPath: 'old name.txt', path: 'new name.txt', key: 'new name.txt' },
    { status: 'M', score: '', oldPath: null, path: 'plain.txt', key: 'plain.txt' },
    { status: 'A', score: '', oldPath: null, path: ':odd', key: ':odd' },
  ])

  const detail = parseCommitDetail(
    [
      oid, 'aaaaaaa', other, 'Alice', 'a@example.invalid', '2026-01-01T00:00:00Z',
      'Bob', 'b@example.invalid', '2026-01-02T00:00:00Z', 'subject\n\nbody\n',
    ].join('\u0000'),
  )
  assert.equal(detail.subject, 'subject')
  assert.equal(detail.message, 'subject\n\nbody')
  assert.deepEqual(detail.parents, [other])
})
