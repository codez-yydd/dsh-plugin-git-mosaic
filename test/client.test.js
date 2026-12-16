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
