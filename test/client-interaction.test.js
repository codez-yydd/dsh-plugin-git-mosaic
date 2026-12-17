import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')

// A tiny controlled React hook runtime and host tree for real client
// components. It deliberately implements only the React surface client.js
// uses, so no browser, desktop, DOM dependency or network is involved.
function createRenderer() {
  const instances = new Map()
  const calls = { focus: 0, scrollIntoView: 0, requestAnimationFrame: 0 }
  let currentInstance = null
  let currentEffects = []
  let rootVNode = null
  let rootTree = null
  let scheduled = false
  let renderError = null
  let renderPasses = 0

  function depsChanged(previous, next) {
    if (!previous || !next || previous.length !== next.length) return true
    return previous.some((value, index) => !Object.is(value, next[index]))
  }
  function nextHook(kind) {
    if (!currentInstance) throw new Error('hook called outside render')
    const inst = currentInstance
    let hook = inst.hooks[inst.index]
    if (!hook) {
      hook = { kind }
      inst.hooks.push(hook)
    } else if (hook.kind !== kind) {
      throw new Error(`hook order mismatch: ${hook.kind} vs ${kind}`)
    }
    inst.index++
    return hook
  }
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      const normalized = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
      const next = props ? { ...props } : {}
      if (normalized !== undefined) next.children = normalized
      return {
        type,
        key: props && props.key !== undefined ? props.key : null,
        ref: props && props.ref !== undefined ? props.ref : null,
        props: next,
      }
    },
    useState(initial) {
      const hook = nextHook('state')
      if (!('value' in hook)) hook.value = typeof initial === 'function' ? initial() : initial
      const setState = (update) => {
        const value = typeof update === 'function' ? update(hook.value) : update
        if (Object.is(hook.value, value)) return
        hook.value = value
        scheduleRender()
      }
      return [hook.value, setState]
    },
    useRef(initial) {
      const hook = nextHook('ref')
      if (!('current' in hook)) hook.current = initial
      return hook
    },
    useMemo(factory, deps) {
      const hook = nextHook('memo')
      if (!('value' in hook) || depsChanged(hook.deps, deps)) {
        hook.value = factory()
        hook.deps = deps
      }
      return hook.value
    },
    useCallback(fn, deps) {
      const hook = nextHook('callback')
      if (!('value' in hook) || depsChanged(hook.deps, deps)) {
        hook.value = fn
        hook.deps = deps
      }
      return hook.value
    },
    useEffect(create, deps) {
      const hook = nextHook('effect')
      if (!hook.effect || !deps || depsChanged(hook.effect.deps, deps)) {
        hook.pending = { create, deps }
        currentEffects.push(hook)
      }
    },
  }

  function typeName(type) {
    if (typeof type === 'function') return type.name || 'fn'
    if (typeof type === 'symbol') return 'fragment'
    return String(type)
  }
  function slotOf(vnode, index) {
    return vnode && vnode.key !== null && vnode.key !== undefined ? 'k:' + String(vnode.key) : 'i:' + index
  }
  function assignRef(ref, host) {
    if (!ref) return
    if (typeof ref === 'function') ref(host)
    else ref.current = host
  }
  function expandChildren(children, parentPath) {
    if (children === undefined || children === null || typeof children === 'boolean') return []
    if (!Array.isArray(children)) return expandVNode(children, parentPath, '0')
    const result = []
    children.forEach((child, index) => {
      if (child === null || child === undefined || typeof child === 'boolean') return
      if (Array.isArray(child)) {
        result.push(...expandChildren(child, parentPath))
      } else {
        result.push(...expandVNode(child, parentPath, slotOf(child, index)))
      }
    })
    return result
  }
  function expandVNode(vnode, parentPath, slot) {
    if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return []
    if (typeof vnode === 'string' || typeof vnode === 'number') return [String(vnode)]
    if (Array.isArray(vnode)) return expandChildren(vnode, parentPath)
    const path = parentPath + '/' + slot + ':' + typeName(vnode.type)
    if (typeof vnode.type === 'function') {
      let inst = instances.get(path)
      if (!inst) {
        inst = { hooks: [], index: 0, kind: vnode.type.name }
        instances.set(path, inst)
      }
      inst.index = 0
      const previous = currentInstance
      currentInstance = inst
      let out
      try {
        out = vnode.type(vnode.props)
      } finally {
        currentInstance = previous
      }
      return expandVNode(out, path + '/out', '0')
    }
    if (vnode.type === React.Fragment) return expandChildren(vnode.props.children, path)
    const host = {
      type: vnode.type,
      props: vnode.props,
      children: [],
      focus() { calls.focus++ },
      scrollIntoView() { calls.scrollIntoView++ },
      querySelector() { return null },
      closest() { return null },
    }
    assignRef(vnode.ref, host)
    host.children = expandChildren(vnode.props.children, path + '/c')
    return [host]
  }
  function renderNow() {
    if (renderPasses++ > 500) throw new Error('hook render loop exceeded limit')
    currentEffects = []
    rootTree = expandVNode(rootVNode, '', 'root')
    for (const hook of currentEffects) {
      if (hook.effect && typeof hook.effect.cleanup === 'function') hook.effect.cleanup()
      const cleanup = hook.pending.create()
      hook.effect = { deps: hook.pending.deps, cleanup: typeof cleanup === 'function' ? cleanup : null }
      hook.pending = null
    }
  }
  function scheduleRender() {
    if (scheduled) return
    scheduled = true
    Promise.resolve().then(() => {
      if (!scheduled) return
      scheduled = false
      try {
        renderNow()
      } catch (error) {
        renderError = error
      }
    })
  }
  return {
    React,
    calls,
    mount(vnode) {
      rootVNode = vnode
      try {
        renderNow()
      } catch (error) {
        renderError = error
      }
    },
    get tree() { return rootTree },
    get error() { return renderError },
    async settle(rounds = 24) {
      for (let index = 0; index < rounds; index++) {
        await new Promise((resolve) => setImmediate(resolve))
        await Promise.resolve()
        if (renderError) throw renderError
      }
      if (renderError) throw renderError
      return rootTree
    },
  }
}

function createLocalStorage() {
  const values = new Map()
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
}

function createTransport({ pushFailureCode = null, historyUnavailableReason = null } = {}) {
  const actions = []
  const tokens = { alpha: 'a'.repeat(64), beta: 'b'.repeat(64) }
  const historyToken = 'd'.repeat(64)
  const pushUndoToken = 'e'.repeat(64)
  const undoPushCodes = new Set(['PUSH_NON_FAST_FORWARD', 'PUSH_PROTECTED_BRANCH', 'PUSH_REMOTE_HOOK', 'PUSH_REMOTE_REJECTED'])
  const state = { pushFailureCode, headOid: '1'.repeat(40), parentOid: null, historyUnavailableReason: 'not-ahead', pushUndoIssued: false }
  if (historyUnavailableReason !== null) state.historyUnavailableReason = historyUnavailableReason
  const repos = {
    alpha: {
      id: 'repo-alpha', name: 'alpha', relativePath: 'alpha', error: null,
      status: {
        branch: { name: 'main', ref: 'refs/heads/main', detached: false, unborn: false, oid: '1'.repeat(40), shortOid: '1111111', upstream: null, ahead: null, behind: null },
        stagedSnapshot: '1'.repeat(64), inProgress: [],
        counts: { total: 2, staged: 0, unstaged: 1, untracked: 1, conflicts: 0 },
        entries: [
          { kind: 'unstaged', key: 'src/a.txt', path: 'src/a.txt', status: 'M', oldPath: null },
          { kind: 'untracked', key: 'new.txt', path: 'new.txt', status: '?' },
        ],
      },
    },
    beta: {
      id: 'repo-beta', name: 'beta', relativePath: 'beta', error: null,
      status: {
        branch: { name: 'main', ref: 'refs/heads/main', detached: false, unborn: false, oid: '2'.repeat(40), shortOid: '2222222', upstream: null, ahead: null, behind: null },
        stagedSnapshot: '2'.repeat(64), inProgress: [],
        counts: { total: 3, staged: 0, unstaged: 2, untracked: 1, conflicts: 0 },
        entries: [
          { kind: 'unstaged', key: 'src/a.txt', path: 'src/a.txt', status: 'M', oldPath: null },
          { kind: 'unstaged', key: 'src/b.txt', path: 'src/b.txt', status: 'M', oldPath: null },
          { kind: 'untracked', key: 'new.txt', path: 'new.txt', status: '?' },
        ],
      },
    },
  }
  const repoForId = (id) => Object.values(repos).find((repo) => repo.id === id)
  const targetFor = (name) => ({
    mode: 'upstream', remote: 'origin', ref: 'refs/heads/main', branchRef: 'refs/heads/main',
    branchName: 'main', remoteBranch: 'main', setUpstream: false, confirmation: tokens[name],
  })
  function view(repo) {
    const entries = repo.status.entries
    return {
      ...repo,
      status: {
        ...repo.status,
        entries: entries.map((entry) => ({ ...entry })),
        counts: {
          total: entries.length,
          staged: entries.filter((entry) => entry.kind === 'staged').length,
          unstaged: entries.filter((entry) => entry.kind === 'unstaged').length,
          untracked: entries.filter((entry) => entry.kind === 'untracked').length,
          conflicts: 0,
        },
      },
    }
  }
  function applyCommit(body) {
    const repo = repoForId(body.repoId)
    const selected = new Set(body.selected.map((ref) => ref.group + '\0' + ref.key))
    repo.status.entries = repo.status.entries.filter((entry) => !selected.has(entry.kind + '\0' + entry.key))
    repo.status.stagedSnapshot = 'f'.repeat(64)
    const committed = { oid: 'c'.repeat(40), subject: body.message }
    const result = { status: view(repo), committed, indexSynchronized: true }
    if (body.action === 'commitAndPush') {
      state.parentOid = repo.status.branch.oid
      state.headOid = committed.oid
      repo.status.branch.oid = committed.oid
      repo.status.branch.shortOid = committed.oid.slice(0, 7)
      state.historyUnavailableReason = state.pushFailureCode ? null : 'not-ahead'
      state.pushUndoIssued = false
      if (state.pushFailureCode) {
        result.push = {
          ok: false, code: state.pushFailureCode, message: 'Controlled rejection reason.',
          retryable: true, target: targetFor(repo.name), ahead: 1, aheadKnown: true, existingAhead: 0, aheadCommits: [],
        }
        if (undoPushCodes.has(state.pushFailureCode)) {
          state.pushUndoIssued = true
          result.push.undo = {
            confirmation: pushUndoToken, commit: committed.oid, shortOid: committed.oid.slice(0, 7),
            branchName: 'main', branchRef: 'refs/heads/main',
          }
        }
      } else {
        result.push = { ok: true, code: 'PUSH_OK', target: targetFor(repo.name), ahead: 1, aheadKnown: true, existingAhead: 0, aheadCommits: [] }
      }
    }
    return result
  }
  async function handle(body) {
    if (body.action === 'scan') {
      return {
        workspace: { id: 'ws-test', title: 'Test workspace' }, truncated: false,
        generation: { available: true, provider: 'provider-test', model: 'model-test' },
        repositories: [view(repos.alpha), view(repos.beta)],
      }
    }
    if (body.action === 'generationModels') {
      return {
        default: { available: true, provider: 'provider-test', model: 'model-test' }, catalogAvailable: true,
        providers: [{ id: 'provider-test', name: 'Provider Test', models: [{ id: 'model-test', name: 'Model Test' }] }],
      }
    }
    if (body.action === 'pushInfo') {
      const repo = repoForId(body.repoId)
      const target = targetFor(repo.name)
      return {
        branch: { ...repo.status.branch }, upstream: { configured: true, usable: true, remote: 'origin', ref: 'refs/heads/main', branch: 'main', reason: null },
        remotes: [{ name: 'origin', usable: true, reason: null }], targetBranch: 'main',
        upstreamTarget: target, remoteTargets: [], ahead: 0, behind: 0, aheadKnown: true,
        aheadCommits: [], pushAvailable: true, reason: null,
      }
    }
    if (body.action === 'diff') {
      return { kind: 'text', patch: 'diff --git a/src/a.txt b/src/a.txt\n@@ -1 +1 @@\n-old\n+new\n' }
    }
    if (body.action === 'commitSelected' || body.action === 'commitAndPush') return applyCommit(body)
    if (body.action === 'log') {
      const localHead = state.headOid
      const base = state.parentOid
      const local = localHead === 'c'.repeat(40)
      const commit = {
        oid: localHead, shortOid: localHead.slice(0, 7), parents: local && base ? [base] : [],
        author: 'Test Author', date: '2026-01-01T00:00:00.000Z',
        subject: local ? 'reopened local commit' : 'base commit',
      }
      const headUndo = state.historyUnavailableReason
        ? { eligible: false, reason: state.historyUnavailableReason, commit: localHead, shortOid: localHead.slice(0, 7), branchName: 'main' }
        : {
          eligible: true, reason: null, confirmation: historyToken, commit: localHead, shortOid: localHead.slice(0, 7),
          parentShortOid: base ? base.slice(0, 7) : '', branchName: 'main',
        }
      return {
        commits: [commit], truncated: false, limit: 50, headUndo,
        refs: { locals: [{ name: 'main', commit: localHead, current: true }], remotes: [], tags: [] },
      }
    }
    if (body.action === 'commitDetail') {
      const oid = body.commit
      const local = oid === 'c'.repeat(40)
      const subject = local ? 'reopened local commit' : 'base commit'
      return {
        commit: {
          oid, shortOid: oid.slice(0, 7), parents: local && state.parentOid ? [state.parentOid] : [],
          author: { name: 'Test Author', email: 'test@example.invalid', date: '2026-01-01T00:00:00.000Z' },
          committer: { name: 'Test Author', email: 'test@example.invalid', date: '2026-01-01T00:00:00.000Z' },
          subject, message: subject + '\n',
        },
        files: [],
      }
    }
    if (body.action === 'undoLocalCommit') {
      const repo = repoForId(body.repoId)
      const allowed = (body.confirmation === historyToken && state.historyUnavailableReason === null) ||
        (body.confirmation === pushUndoToken && state.pushUndoIssued === true)
      if (!allowed || body.commit !== state.headOid || !state.parentOid) throw new Error('undo confirmation unavailable')
      const parent = state.parentOid
      state.headOid = parent
      state.parentOid = null
      state.historyUnavailableReason = 'not-ahead'
      state.pushUndoIssued = false
      repo.status.branch.oid = parent
      repo.status.branch.shortOid = parent.slice(0, 7)
      return {
        status: view(repo),
        undone: {
          policy: body.confirmation === pushUndoToken ? 'rejected' : 'history',
          commit: body.commit, parent, branchRef: 'refs/heads/main', branchName: 'main',
          shortOid: body.commit.slice(0, 7), parentShortOid: parent.slice(0, 7),
        },
      }
    }
    if (body.action === 'retryPush') {
      const repo = repoForId(body.repoId)
      return {
        status: view(repo),
        push: { ok: true, code: 'PUSH_OK', target: targetFor(repo.name), ahead: 1, aheadKnown: true, existingAhead: 0, aheadCommits: [] },
      }
    }
    throw new Error('unexpected transport action: ' + body.action)
  }
  return {
    actions, state, repos,
    async fetch(url, init) {
      const body = JSON.parse(init.body)
      actions.push(body)
      try {
        const data = await handle(body)
        return { ok: true, status: 200, async json() { return { ok: true, data } } }
      } catch (error) {
        return { ok: false, status: 500, async json() { return { ok: false, error: { code: 'INTERNAL', message: error.message } } } }
      }
    },
  }
}

async function mountWorkbench(options = {}) {
  const renderer = createRenderer()
  const transport = options.transport || createTransport(options)
  const dictionaries = {}
  let mainComponent = null
  let boundTranslate = null
  const localStorage = createLocalStorage()
  const window = {
    __ModuleLoader__: { load(definition) { window.__definition = definition } },
    localStorage,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      renderer.calls.requestAnimationFrame++
      callback()
      return 1
    },
  }
  const context = {
    window,
    document: { baseURI: 'http://127.0.0.1/' },
    fetch: transport.fetch,
    URL,
    Intl,
    AbortController,
    console,
  }
  vm.runInNewContext(source, context, { filename: 'client.js' })
  assert.ok(window.__definition, 'client definition must be registered')
  const plugin = window.__definition.factory((name) => {
    assert.equal(name, 'react')
    return renderer.React
  })
  const locale = {
    register(_ns, values) { Object.assign(dictionaries, values); return () => {} },
    bind() {
      const translate = (key, params = {}) => String(dictionaries.en[key] ?? key).replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => params[name] === undefined ? '{' + name + '}' : String(params[name]))
      boundTranslate = translate
      return translate
    },
  }
  plugin.apply({
    effect(callback) { return callback() },
    locale,
    slots: {
      inject(_name, callback) { callback(); return () => {} },
      register(registration, component) {
        if (registration.name === 'main') mainComponent = component
        return () => {}
      },
    },
  })
  assert.ok(mainComponent, 'main slot component must be registered')
  const t = boundTranslate || ((key, params = {}) => String(dictionaries.en[key] ?? key).replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => params[name] === undefined ? '{' + name + '}' : String(params[name])))
  const workspaces = [{ workspaceId: 'ws-test', title: 'Test workspace' }]
  const props = { t, getLanguage: () => 'en', useWorkspaces: () => workspaces }
  renderer.mount(renderer.React.createElement(mainComponent, props))
  await renderer.settle()
  if (renderer.error) throw renderer.error
  return { renderer, transport, dictionaries, t, window }
}

// Host-tree helpers for the actual client-rendered component output.
function all(node, predicate, found = []) {
  if (!node || typeof node === 'string') return found
  if (Array.isArray(node)) {
    for (const item of node) all(item, predicate, found)
    return found
  }
  if (predicate(node)) found.push(node)
  for (const child of node.children || []) all(child, predicate, found)
  return found
}
function find(node, predicate, message = 'node not found') {
  const found = all(node, predicate)
  if (found.length === 0) throw new Error(message)
  return found[0]
}
function hasClass(node, name) {
  return Boolean(node && node.props && typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(name))
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}
function activeDetail(tree) {
  return find(tree, (node) => hasClass(node, 'gm-detail-pane') && node.props && 'data-active-repo' in node.props, 'active detail pane not found')
}
function composerNode(tree) {
  return find(tree, (node) => hasClass(node, 'gm-composer'))
}
function cardOf(tree, name) {
  return find(tree, (node) => hasClass(node, 'gm-repo-card') && node.props['data-repo'] === name, `repository card ${name} not found`)
}
function groupOf(card, kind) {
  return find(card, (node) => hasClass(node, 'gm-file-group') && node.props['data-group'] === kind, `group ${kind} not found`)
}
function rowOf(card, kind, basename) {
  const group = groupOf(card, kind)
  const rows = all(group, (node) => hasClass(node, 'gm-file-row'))
  const row = rows.find((candidate) => {
    const nameNode = all(candidate, (node) => hasClass(node, 'gm-file-name'))[0]
    return nameNode && textOf(nameNode) === basename
  })
  if (!row) throw new Error(`row ${kind}/${basename} not found`)
  return row
}
function checkbox(node) {
  return find(node, (child) => child.type === 'input' && hasClass(child, 'gm-check'))
}
async function toggleCheckbox(harness, node, checked) {
  checkbox(node).props.onChange({ target: { checked } })
  await harness.renderer.settle()
}
async function setDraft(harness, value) {
  const textarea = find(harness.renderer.tree, (node) => hasClass(node, 'gm-compose-textarea'))
  textarea.props.onChange({ target: { value } })
  await harness.renderer.settle()
}
function selectedPill(tree) {
  return textOf(find(tree, (node) => hasClass(node, 'gm-selected-pill')))
}
function commitButton(tree) {
  return find(tree, (node) => hasClass(node, 'gm-commit-btn'))
}
function pushButton(tree) {
  return find(tree, (node) => hasClass(node, 'gm-commit-push-btn'))
}

test('real client interaction: checking a file or group in another repository activates its composer without diff/focus side effects or draft bleed', async () => {
  const harness = await mountWorkbench()
  const { renderer, transport, t } = harness
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'alpha')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, '')

  // Alpha has an in-progress draft, then the user checks a file in beta
  // directly from the multi-repository list without opening a file/diff.
  await setDraft(harness, 'alpha draft')
  await toggleCheckbox(harness, rowOf(cardOf(renderer.tree, 'beta'), 'unstaged', 'a.txt'), true)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'beta')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, '', 'alpha draft must not bleed into beta')
  assert.match(selectedPill(renderer.tree), /1/)
  assert.equal(transport.actions.some((action) => action.action === 'diff'), false, 'checkbox activation must not request a diff')
  assert.equal(transport.actions.some((action) => action.action === 'generateCommitMessage'), false)
  assert.equal(renderer.calls.requestAnimationFrame, 0, 'checkbox activation must not scroll')
  assert.equal(renderer.calls.focus, 0, 'checkbox activation must not move focus')
  assert.equal(renderer.calls.scrollIntoView, 0)

  // Drafts live per repository: beta keeps its own draft through a switch
  // back to alpha and a later group toggle.
  await setDraft(harness, 'beta draft')
  await toggleCheckbox(harness, rowOf(cardOf(renderer.tree, 'alpha'), 'unstaged', 'a.txt'), true)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'alpha')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, 'alpha draft')
  assert.match(selectedPill(renderer.tree), /1/)

  // Group checkbox in beta selects all its unstaged files and activates beta
  // while restoring beta's own draft.
  await toggleCheckbox(harness, groupOf(cardOf(renderer.tree, 'beta'), 'unstaged'), true)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'beta')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, 'beta draft')
  assert.match(selectedPill(renderer.tree), /2/)

  // Clearing the group selection also activates the target repository, leaves
  // its draft intact, and disables commit with zero selection.
  await toggleCheckbox(harness, groupOf(cardOf(renderer.tree, 'beta'), 'unstaged'), false)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'beta')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, 'beta draft')
  assert.match(selectedPill(renderer.tree), /0/)
  assert.equal(commitButton(renderer.tree).props.disabled, true)
  assert.equal(pushButton(renderer.tree).props.disabled, true)

  // A single untracked file in beta can be committed from its manually typed
  // draft without any preview or staging; the request targets beta only.
  await toggleCheckbox(harness, rowOf(cardOf(renderer.tree, 'beta'), 'untracked', 'new.txt'), true)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'beta')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, 'beta draft')
  assert.match(selectedPill(renderer.tree), /1/)
  assert.equal(commitButton(renderer.tree).props.disabled, false)
  assert.equal(pushButton(renderer.tree).props.disabled, false)
  commitButton(renderer.tree).props.onClick()
  await renderer.settle()
  const commitAction = transport.actions.find((action) => action.action === 'commitSelected')
  assert.ok(commitAction, 'clicking commit must invoke commitSelected')
  assert.equal(commitAction.repoId, 'repo-beta')
  assert.equal(commitAction.message, 'beta draft')
  assert.deepEqual(commitAction.selected, [{ group: 'untracked', key: 'new.txt' }])
  assert.equal('diff' in transport.actions.find((action) => action.action === 'scan'), false)
  assert.equal(transport.actions.some((action) => action.action === 'diff'), false)

  // Beta's commit clears only beta; alpha still has its own draft/selection,
  // and checking the remaining alpha row brings them back intact. Then push
  // alpha directly from that other repository's composer too.
  await toggleCheckbox(harness, rowOf(cardOf(renderer.tree, 'alpha'), 'untracked', 'new.txt'), true)
  assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'alpha')
  assert.equal(find(renderer.tree, (node) => hasClass(node, 'gm-compose-textarea')).props.value, 'alpha draft')
  assert.match(selectedPill(renderer.tree), /2/)
  assert.equal(pushButton(renderer.tree).props.disabled, false)
  pushButton(renderer.tree).props.onClick()
  await renderer.settle()
  const pushAction = transport.actions.find((action) => action.action === 'commitAndPush')
  assert.ok(pushAction, 'clicking commit and push must invoke commitAndPush')
  assert.equal(pushAction.repoId, 'repo-alpha')
  assert.equal(pushAction.message, 'alpha draft')
  assert.deepEqual(pushAction.selected, [{ group: 'unstaged', key: 'src/a.txt' }, { group: 'untracked', key: 'new.txt' }])
  assert.deepEqual(pushAction.push, { mode: 'upstream', confirmation: 'a'.repeat(64) })
  assert.equal(transport.actions.some((action) => action.action === 'diff'), false)
  assert.equal(renderer.calls.requestAnimationFrame, 0)
  assert.equal(renderer.calls.focus, 0)
  assert.equal(renderer.error, null)
})

test('real client interaction: controlled push failure card renders localized short reason and recovery, then retries the original commit', async () => {
  for (const code of ['PUSH_NON_FAST_FORWARD', 'PUSH_PROTECTED_BRANCH', 'PUSH_REMOTE_HOOK', 'PUSH_REMOTE_REJECTED', 'PUSH_AUTH']) {
    const harness = await mountWorkbench({ pushFailureCode: code })
    const { renderer, transport, t } = harness
    await toggleCheckbox(harness, rowOf(cardOf(renderer.tree, 'alpha'), 'untracked', 'new.txt'), true)
    await setDraft(harness, 'draft before remote rejection')
    assert.equal(activeDetail(renderer.tree).props['data-active-repo'], 'alpha')
    pushButton(renderer.tree).props.onClick()
    await renderer.settle()
    assert.equal(renderer.error, null, `${code} failure card must render without a ReferenceError`)
    const retryBox = find(renderer.tree, (node) => hasClass(node, 'gm-push-retry'), `${code} retry card not rendered`)
    const retryText = textOf(retryBox)
    assert.match(retryText, new RegExp(t('error.' + code).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${code} short localized reason must render`)
    assert.match(retryText, new RegExp(t('pushRecovery.' + code).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${code} localized recovery action must render`)
    assert.notEqual(t('error.' + code), 'error.' + code)
    assert.notEqual(t('pushRecovery.' + code), 'pushRecovery.' + code)
    const undoStart = all(retryBox, (node) => hasClass(node, 'gm-undo-start-btn'))
    if (code === 'PUSH_AUTH') {
      assert.equal(undoStart.length, 0, 'non-eligible failures must not offer undo')
    } else {
      assert.equal(undoStart.length, 1, `${code} failure card must offer undo`)
    }
    if (code === 'PUSH_PROTECTED_BRANCH') {
      // Two-step confirmation: arming or cancelling never calls the undo API.
      undoStart[0].props.onClick()
      await renderer.settle()
      assert.equal(transport.actions.some((action) => action.action === 'undoLocalCommit'), false)
      const confirmBox = find(renderer.tree, (node) => hasClass(node, 'gm-undo-confirm'))
      const confirmText = textOf(confirmBox)
      assert.match(confirmText, new RegExp(escapeRegExp(t('undoCommitEffect', { short: 'ccccccc' }))))
      assert.match(confirmText, /files are kept and the index stays as-is/i)
      assert.match(confirmText, /Staged list/)
      assert.match(confirmText, /select the remaining files/)
      find(confirmBox, (node) => hasClass(node, 'gm-undo-cancel-btn')).props.onClick()
      await renderer.settle()
      assert.equal(all(renderer.tree, (node) => hasClass(node, 'gm-undo-confirm')).length, 0)
      assert.equal(all(renderer.tree, (node) => hasClass(node, 'gm-push-retry')).length, 1)
      assert.equal(transport.actions.some((action) => action.action === 'undoLocalCommit'), false)
      find(renderer.tree, (node) => hasClass(node, 'gm-undo-start-btn')).props.onClick()
      await renderer.settle()
      find(renderer.tree, (node) => hasClass(node, 'gm-undo-confirm-btn')).props.onClick()
      await renderer.settle()
      const undoAction = transport.actions.find((action) => action.action === 'undoLocalCommit')
      assert.ok(undoAction, 'confirm must call the shared undo API')
      assert.deepEqual(undoAction, {
        action: 'undoLocalCommit', workspaceId: 'ws-test', repoId: 'repo-alpha',
        commit: 'c'.repeat(40), confirmation: 'e'.repeat(64),
      })
      assert.equal(transport.actions.filter((action) => action.action === 'commitAndPush').length, 1)
      assert.equal(all(renderer.tree, (node) => hasClass(node, 'gm-push-retry')).length, 0)
      assert.match(textOf(renderer.tree), new RegExp(escapeRegExp(t('undoCommitSuccess', {
        short: 'ccccccc', branch: 'main', parentShort: '1111111',
      }))))
    }
    if (code === 'PUSH_NON_FAST_FORWARD') {
      assert.doesNotMatch(t('pushRecovery.PUSH_NON_FAST_FORWARD'), /this commit|retry button/i)
      assert.match(t('pushRecovery.PUSH_NON_FAST_FORWARD'), /current branch/i)
      const retryButton = find(retryBox, (node) => hasClass(node, 'gm-retry-push-btn'))
      assert.equal(retryButton.props.disabled, false)
      retryButton.props.onClick()
      await renderer.settle()
      const retry = transport.actions.find((action) => action.action === 'retryPush')
      assert.ok(retry, 'retry button must trigger retryPush for the original commit')
      assert.equal(retry.commit, 'c'.repeat(40))
      assert.deepEqual(retry.push, { mode: 'upstream', confirmation: 'a'.repeat(64) })
      assert.equal(transport.actions.filter((action) => action.action === 'commitAndPush').length, 1, 'retry must not create another commit')
      assert.equal(all(renderer.tree, (node) => hasClass(node, 'gm-push-retry')).length, 0)
    }
  }
})

test('real client interaction: history can undo the local HEAD after the plugin reopens and uses the shared confirmation', async () => {
  const transport = createTransport({ pushFailureCode: 'PUSH_NON_FAST_FORWARD' })
  const first = await mountWorkbench({ transport })
  await toggleCheckbox(first, rowOf(cardOf(first.renderer.tree, 'alpha'), 'untracked', 'new.txt'), true)
  await setDraft(first, 'commit that will be rejected')
  pushButton(first.renderer.tree).props.onClick()
  await first.renderer.settle()
  assert.ok(find(first.renderer.tree, (node) => hasClass(node, 'gm-push-retry')))
  assert.equal(all(first.renderer.tree, (node) => hasClass(node, 'gm-undo-start-btn')).length, 1)
  assert.equal(transport.actions.filter((action) => action.action === 'commitAndPush').length, 1)

  // A new plugin mount starts without the old in-memory failure card/pending
  // offer, but the repository still has the local HEAD. Opening history must
  // obtain a fresh Host ticket and allow undo of that local HEAD.
  const reopened = await mountWorkbench({ transport })
  assert.equal(all(reopened.renderer.tree, (node) => hasClass(node, 'gm-push-retry')).length, 0)
  const logTab = find(reopened.renderer.tree, (node) => node.type === 'button' && node.props.role === 'tab' && textOf(node) === reopened.t('logTab'))
  logTab.props.onClick()
  await reopened.renderer.settle(40)
  const historyBox = find(reopened.renderer.tree, (node) => hasClass(node, 'gm-history-undo'))
  assert.match(textOf(historyBox), new RegExp(escapeRegExp(reopened.t('undoHistoryTitle'))))
  const historyStart = find(historyBox, (node) => hasClass(node, 'gm-undo-start-btn'))
  historyStart.props.onClick()
  await reopened.renderer.settle()
  assert.equal(transport.actions.some((action) => action.action === 'undoLocalCommit'), false, 'arming history undo must not write')
  const confirmBox = find(reopened.renderer.tree, (node) => hasClass(node, 'gm-undo-confirm'))
  const historyEffect = reopened.t('undoHistoryCommitEffect', { short: 'ccccccc', branch: 'main', parentShort: '1111111' })
  assert.match(textOf(confirmBox), new RegExp(escapeRegExp(historyEffect)))
  assert.match(historyEffect, /local tracking-state undo/i)
  assert.match(historyEffect, /moves only the local branch/i)
  assert.match(historyEffect, /files and the index are preserved/i)
  assert.match(historyEffect, /existing remote history is unaffected/i)
  assert.match(historyEffect, /no fetch or push is performed/i)
  find(confirmBox, (node) => hasClass(node, 'gm-undo-confirm-btn')).props.onClick()
  await reopened.renderer.settle(40)
  const undoActions = transport.actions.filter((action) => action.action === 'undoLocalCommit')
  assert.equal(undoActions.length, 1)
  assert.deepEqual(undoActions[0], {
    action: 'undoLocalCommit', workspaceId: 'ws-test', repoId: 'repo-alpha',
    commit: 'c'.repeat(40), confirmation: 'd'.repeat(64),
  })
  assert.equal(transport.actions.filter((action) => action.action === 'commitAndPush').length, 1)
  assert.equal(transport.actions.some((action) => action.action === 'retryPush'), false)
  assert.match(textOf(reopened.renderer.tree), new RegExp(escapeRegExp(reopened.t('undoCommitSuccess', {
    short: 'ccccccc', branch: 'main', parentShort: '1111111',
  }))))
  // The history reloads with the parent as HEAD: no longer ahead, so the undo
  // entry explains why it is unavailable and no second undo action is offered.
  const unavailable = find(reopened.renderer.tree, (node) => hasClass(node, 'gm-undo-unavailable'))
  assert.match(textOf(unavailable), new RegExp(escapeRegExp(reopened.t('undoHistoryUnavailable.not-ahead'))))
  assert.equal(all(reopened.renderer.tree, (node) => hasClass(node, 'gm-undo-start-btn')).length, 0)

  // A missing trustworthy tracking reference is explained, never guessed.
  transport.state.historyUnavailableReason = 'no-tracking-ref'
  const logNode = find(reopened.renderer.tree, (node) => hasClass(node, 'gm-log'))
  find(logNode, (node) => node.type === 'button' && textOf(node) === reopened.t('logRefresh')).props.onClick()
  await reopened.renderer.settle(40)
  assert.match(
    textOf(find(reopened.renderer.tree, (node) => hasClass(node, 'gm-undo-unavailable'))),
    new RegExp(escapeRegExp(reopened.t('undoHistoryUnavailable.no-tracking-ref'))),
  )
  assert.equal(all(reopened.renderer.tree, (node) => hasClass(node, 'gm-undo-start-btn')).length, 0)
})
