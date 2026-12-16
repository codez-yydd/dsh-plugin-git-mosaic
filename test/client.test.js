import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  let definition
  const context = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    document: { baseURI: 'http://127.0.0.1/' },
    fetch: async () => { throw new Error('network is not expected in this test') },
    URL,
    Intl,
    AbortController,
    console,
  }
  vm.runInNewContext(source, context, { filename: 'client.js' })
  assert.ok(definition, 'client definition must be registered')
  const react = {
    createElement: () => null,
    Fragment: Symbol('Fragment'),
    useState: () => {},
    useEffect: () => {},
    useRef: () => {},
    useMemo: () => {},
    useCallback: () => {},
  }
  return definition.factory((name) => {
    assert.equal(name, 'react', 'the client must only require the provided React module')
    return react
  })
}

test('client manifest definition, locale parity and native slot registration', () => {
  const plugin = loadClient()
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale'])
  const dictionaries = {}
  const registrations = []
  let boundNs = null
  const ctx = {
    effect(callback) {
      return callback()
    },
    locale: {
      register(ns, dicts) {
        assert.equal(ns, 'gitMosaic')
        Object.assign(dictionaries, dicts)
        return () => {}
      },
      bind(ns) {
        boundNs = ns
        return (key) => dictionaries.zh[key] ?? key
      },
    },
    slots: {
      inject(name, callback) {
        callback()
        return () => {}
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  assert.equal(boundNs, 'gitMosaic')
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort(), 'zh and en dictionaries must have identical keys')
  for (const [key, value] of Object.entries(dictionaries.en)) {
    assert.equal(typeof value, 'string', `en.${key} must be a string`)
    assert.ok(value.length > 0, `en.${key} must not be empty`)
  }
  for (const [key, value] of Object.entries(dictionaries.zh)) {
    assert.equal(typeof value, 'string', `zh.${key} must be a string`)
    assert.ok(value.length > 0, `zh.${key} must not be empty`)
  }
  const main = registrations.find((entry) => entry.options.name === 'main')
  const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist')
  assert.ok(main, 'main panel registration is required')
  assert.equal(main.options.key, 'git-mosaic')
  assert.equal(main.options.locale, 'gitMosaic')
  assert.equal(typeof main.component, 'function')
  assert.ok(sidebar, 'sidebar panel entry registration is required')
  assert.equal(sidebar.options.id, 'git-mosaic')
  assert.equal(sidebar.options.locale, 'gitMosaic')
  assert.equal(sidebar.options.label(), 'Git 工作台')
  assert.equal(typeof sidebar.component, 'function')
})

test('every literal translation key exists and styles only use DSH theme tokens', () => {
  const plugin = loadClient()
  let dictionaries
  plugin.apply({
    effect: (callback) => callback(),
    locale: { register: (_ns, dicts) => { dictionaries = dicts; return () => {} }, bind: () => (key) => key },
    slots: { inject: (_name, callback) => { callback(); return () => {} }, register: () => () => {} },
  })
  const literalKeys = new Set()
  for (const match of source.matchAll(/\bt\('([^']+)'/g)) {
    // Keys assembled as t('prefix.' + dynamicPart) are checked by their parts.
    if (!match[1].endsWith('.')) literalKeys.add(match[1])
  }
  for (const key of literalKeys) {
    assert.ok(Object.hasOwn(dictionaries.en, key), `missing en key: ${key}`)
    assert.ok(Object.hasOwn(dictionaries.zh, key), `missing zh key: ${key}`)
  }
  assert.ok(literalKeys.has('panel'))
  assert.ok(literalKeys.has('commitHintWorkflow'))
  const css = source.match(/const CSS = `([\s\S]*?)`/)?.[1] ?? ''
  assert.ok(css.length > 1000)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'CSS must not hard-code hex colors')
  assert.doesNotMatch(css, /\brgba?\(|\bhsla?\(/, 'CSS must not hard-code rgb/hsl colors')
  assert.match(css, /var\(--dsw-alias-bg-base\)/)
  assert.match(css, /var\(--dsw-alias-label-primary\)/)
  assert.match(css, /var\(--dsw-alias-brand-primary\)/)
  assert.doesNotMatch(source, /@deepseek-ai\/dsh-client-ui-primitives/, 'the client must not import client UI packages as modules')
  assert.doesNotMatch(source, /document\.body\.append|document\.createElement\(/, 'the client must render inside its slot entry')
})

test('diff parser hides raw headers, preserves combined hunks, and computes old/new line numbers from anchored hunk ranges', () => {
  const { parsePatch } = loadClient().__test
  const plain = (value) => JSON.parse(JSON.stringify(value))
  const normal = parsePatch([
    'diff --git a/sample.txt b/sample.txt',
    'index 1111111..2222222 100644',
    '--- a/sample.txt',
    '+++ b/sample.txt',
    '@@ -16,3 +16,4 @@ function demo() {',
    ' context sixteen',
    '-old seventeen',
    '+new seventeen',
    '+added eighteen',
    ' context eighteen',
    '@@ -30,2 +31,2 @@ second hunk',
    ' context thirty',
    '-old thirty-one',
    '+new thirty-two',
  ].join('\n'))
  assert.deepEqual(plain(normal.rows.map((row) => [row.kind, row.old, row.next, row.text])), [
    ['hunk', '', '', '@@ -16,3 +16,4 @@ function demo() {'],
    ['ctx', '16', '16', 'context sixteen'],
    ['del', '17', '', 'old seventeen'],
    ['add', '', '17', 'new seventeen'],
    ['add', '', '18', 'added eighteen'],
    ['ctx', '18', '19', 'context eighteen'],
    ['hunk', '', '', '@@ -30,2 +31,2 @@ second hunk'],
    ['ctx', '30', '31', 'context thirty'],
    ['del', '31', '', 'old thirty-one'],
    ['add', '', '32', 'new thirty-two'],
  ])
  assert.ok(normal.rows.every((row) => !row.text.startsWith('diff --git') && !row.text.startsWith('--- ') && !row.text.startsWith('+++ ')))
  assert.deepEqual(plain(normal.notes), [])

  const tricky = parsePatch([
    'diff --git a/markers.md b/markers.md',
    'index 3333333..4444444 100644',
    '--- a/markers.md',
    '+++ b/markers.md',
    '@@ -16,2 +16,2 @@',
    '---- removed marker line',
    '++++ added marker line',
    ' ordinary context',
  ].join('\n'))
  assert.deepEqual(plain(tricky.rows.slice(1).map((row) => [row.kind, row.old, row.next, row.text])), [
    ['del', '16', '', '--- removed marker line'],
    ['add', '', '16', '+++ added marker line'],
    ['ctx', '17', '17', 'ordinary context'],
  ])

  const rename = parsePatch([
    'diff --git a/old-name.txt b/new-name.txt',
    'similarity index 100%',
    'rename from old-name.txt',
    'rename to new-name.txt',
  ].join('\n'))
  assert.deepEqual(plain(rename.rows), [])
  assert.deepEqual(plain(rename.notes), [{ key: 'diffSummaryRename', params: { from: 'old-name.txt', to: 'new-name.txt' } }])

  const mode = parsePatch([
    'diff --git a/run.sh b/run.sh',
    'old mode 100644',
    'new mode 100755',
  ].join('\n'))
  assert.deepEqual(plain(mode.rows), [])
  assert.deepEqual(plain(mode.notes), [{ key: 'diffSummaryMode', params: { from: '100644', to: '100755' } }])

  const combined = parsePatch([
    'diff --cc conflict.txt',
    'index 5555555,6666666..7777777',
    '--- a/conflict.txt',
    '+++ b/conflict.txt',
    '@@@ -1,2 -1,2 +1,3 @@@',
    '  common line',
    '- ours only',
    ' -theirs only',
    '++both added',
  ].join('\n'))
  assert.deepEqual(plain(combined.rows), [
    { kind: 'hunk', old: '', next: '', sign: '', text: '@@@ -1,2 -1,2 +1,3 @@@' },
    { kind: 'ctx', old: '', next: '', sign: '  ', text: 'common line' },
    { kind: 'del', old: '', next: '', sign: '- ', text: 'ours only' },
    { kind: 'del', old: '', next: '', sign: ' -', text: 'theirs only' },
    { kind: 'add', old: '', next: '', sign: '++', text: 'both added' },
  ])
})
