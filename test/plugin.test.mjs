import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = path.join(repoRoot, 'lib', 'client.js')

function stubReact() {
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    useCallback: fn => fn,
    useEffect: () => {},
    useId: () => 'test-id',
    useMemo: fn => fn(),
    useRef: value => ({ current: value }),
    useState: value => [value, () => {}],
    useSyncExternalStore: (_sub, get) => get(),
  }
  return react
}

async function loadClientPlugin(options = {}) {
  const source = await readFile(clientPath, 'utf8')
  let captured
  const docListeners = new Map()
  const documentStub = {
    body: { contains: () => false, appendChild() {}, removeChild() {} },
    head: {
      appendChild(el) {
        el.parentNode = { removeChild(child) { child.parentNode = null } }
      },
    },
    getElementById: () => null,
    createElement: tag => ({ tagName: String(tag).toUpperCase(), style: {}, textContent: '', parentNode: null }),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set())
      docListeners.get(type).add(fn)
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn) },
  }
  const sandbox = {
    window: {
      __ModuleLoader__: { load(registration) { captured = registration } },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      innerWidth: 1440,
      innerHeight: 960,
    },
    console,
    setTimeout,
    clearTimeout,
    CustomEvent: class { constructor(type) { this.type = type } },
    ...(options.dom ? { document: documentStub } : {}),
    ...(options.storage ? { localStorage: options.storage } : {}),
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox, { filename: clientPath })
  assert.ok(captured, 'client must call window.__ModuleLoader__.load')
  assert.equal(captured.id, '@aiwayds/dsh-model-favor')
  const React = options.react ?? stubReact()
  const ReactDOM = { createPortal: node => node }
  const exportsObject = captured.factory(specifier => {
    if (specifier === 'react') return React
    if (specifier === 'react-dom') return ReactDOM
    throw new Error(`unexpected require: ${specifier}`)
  })
  return {
    exportsObject,
    documentStub,
    dispatchDocument(type, event) {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn(event)
    },
  }
}

async function loadPluginExports(options = {}) {
  return (await loadClientPlugin(options)).exportsObject
}

function makeHarness({ preRegisterModel = true } = {}) {
  const disposers = []
  const localeRegistrations = []
  const slotInjections = []
  const slotRegistrations = []
  const contributions = new Map()
  const register = function (contribution) {
    if (contributions.has(contribution.name)) {
      throw new Error(`ui-commands: duplicate contribution for /${contribution.name}`)
    }
    contributions.set(contribution.name, contribution)
    return () => {
      if (contributions.get(contribution.name) === contribution) contributions.delete(contribution.name)
    }
  }
  const commandUi = { contributions, register }

  const originalModel = {
    name: 'model',
    label: () => '模型',
    description: () => '选择本会话使用的模型',
    icon: () => null,
    available: () => true,
    ui: { kind: 'popupSelect', options: async () => [], onSelect: async () => {} },
  }
  if (preRegisterModel) commandUi.register(originalModel)

  const mockDirectoryStore = {
    subscribe() { return () => {} },
    getSnapshot() {
      return {
        current: null,
        groups: [
          {
            id: 'oc-go',
            name: 'oc-go',
            models: [
              {
                id: 'm1',
                name: 'Model One',
                reasoning: { defaultEffort: 'high', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
              },
            ],
          },
        ],
        failures: [],
        status: 'ready',
        pending: null,
        error: null,
      }
    },
  }
  const mockDirectory = {
    store: mockDirectoryStore,
    load: async () => mockDirectoryStore.getSnapshot(),
    select: async () => ({ ok: true, value: undefined }),
  }

  const face = {
    locale: {
      register(ns, dicts) {
        localeRegistrations.push({ ns, dicts })
        return () => {}
      },
      bind(ns) {
        return (key, params) => {
          const dict = ns === 'model'
            ? { 'provider.account': 'DeepSeek 账号' }
            : (localeRegistrations.find(entry => entry.ns === ns)?.dicts?.zh ?? {})
          let text = dict[key] ?? key
          if (params && typeof text === 'string') {
            for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value))
          }
          return text
        }
      },
      resolveText(text) {
        return typeof text === 'string' ? text : 'badge'
      },
    },
    slots: {
      inject(key, callback) {
        slotInjections.push(key)
        const disposer = callback()
        if (typeof disposer === 'function') disposers.push(disposer)
        return () => { if (typeof disposer === 'function') disposer() }
      },
      register(options, component) {
        slotRegistrations.push({ options, component })
        return () => {}
      },
    },
    commandUi,
    modelDirectories: {
      directoryFor(sessionId) {
        if (sessionId === 'missing') throw new Error('no session')
        return mockDirectory
      },
    },
    sessions: {
      subagentAddress() { return undefined },
    },
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer)
      return () => { if (typeof disposer === 'function') disposer() }
    },
    inject(deps, callback) {
      callback(face)
    },
  }
  // ctx itself also exposes effect/locale/inject so apply(ctx)'s own calls resolve
  const ctx = {
    effect: face.effect,
    locale: face.locale,
    inject: face.inject,
    __faces: face,
  }
  return {
    ctx, face, disposers, localeRegistrations, slotInjections, slotRegistrations,
    contributions, originalModel, mockDirectory,
  }
}

test('factory exports plugin face with apply/inject', async () => {
  const plugin = await loadPluginExports()
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(Array.isArray(plugin.inject))
})

test('apply registers locale, two slots (shadow seat without children), one style and /model override', async () => {
  const plugin = await loadPluginExports()
  const harness = makeHarness()
  const { ctx, localeRegistrations, slotInjections, slotRegistrations, contributions, originalModel } = harness

  plugin.apply(ctx)

  assert.equal(localeRegistrations.length, 1)
  assert.equal(localeRegistrations[0].ns, 'dshModelFavor')
  assert.ok(localeRegistrations[0].dicts.zh['panel.title'])
  assert.ok(localeRegistrations[0].dicts.en['panel.title'])
  assert.deepEqual(Object.keys(localeRegistrations[0].dicts.zh).sort(), Object.keys(localeRegistrations[0].dicts.en).sort())

  assert.deepEqual(slotInjections, ['conversation.input.model', 'conversation.input.overlay'])
  assert.equal(slotRegistrations.length, 2)

  const seat = slotRegistrations.find(entry => entry.options.name === 'conversation.input.model')
  assert.equal(seat.options.priority, -10)
  assert.equal(seat.options.locale, 'dshModelFavor')
  assert.equal(seat.options.children, undefined, 'shadow entry must not redeclare official children')
  assert.equal(typeof seat.options.inject, 'function')
  assert.equal(typeof seat.component, 'function')
  const seatFace = seat.options.inject('session-1')
  assert.equal(seatFace.available, true)
  assert.equal(seatFace.directory, harness.mockDirectory.store)
  assert.equal(seatFace.accountName, 'DeepSeek 账号')
  assert.equal(typeof seatFace.load, 'function')
  assert.equal(typeof seatFace.select, 'function')
  assert.equal(seatFace.resolveText('x'), 'x')

  const overlay = slotRegistrations.find(entry => entry.options.name === 'conversation.input.overlay')
  assert.equal(overlay.options.id, 'model-favor-command-overlay')
  assert.equal(overlay.options.order, 2)
  assert.equal(overlay.options.priority, undefined)
  assert.equal(typeof overlay.options.inject, 'function')
  assert.equal(typeof overlay.component, 'function')

  const model = contributions.get('model')
  assert.notEqual(model, originalModel)
  assert.equal(model.ui.kind, 'action')
  assert.equal(model.__modelFavorAction, true)
  assert.equal(model.label, originalModel.label)
  assert.equal(model.description, originalModel.description)
  assert.equal(model.icon, originalModel.icon)
  assert.equal(model.available, originalModel.available)

  model.ui.run({ sessionId: 'session-1' })
  const overlayStore = ctx.__modelFavorTest.commandOverlayStore
  assert.equal(overlayStore.getSnapshot().sessionId, 'session-1')

  // teardown restores the official contribution and register method
  for (const dispose of harness.disposers) dispose()
  assert.equal(contributions.get('model'), originalModel)
  assert.equal(typeof harness.face.commandUi.register, 'function')
})

test('apply handles /model registered after the plugin', async () => {
  const plugin = await loadPluginExports()
  const harness = makeHarness({ preRegisterModel: false })
  const { ctx, contributions } = harness

  plugin.apply(ctx)
  assert.equal(contributions.has('model'), false)

  const late = {
    name: 'model',
    label: () => '模型',
    available: () => true,
    ui: { kind: 'popupSelect', options: async () => [] },
  }
  harness.face.commandUi.register(late)
  const stored = contributions.get('model')
  assert.notEqual(stored, late)
  assert.equal(stored.ui.kind, 'action')

  stored.ui.run({ sessionId: 'late-session' })
  assert.equal(ctx.__modelFavorTest.commandOverlayStore.getSnapshot().sessionId, 'late-session')

  for (const dispose of harness.disposers) dispose()
  assert.equal(contributions.get('model'), late, 'late registration is restored to its original popupSelect entry')
})

test('seat inject face computes availability from subagent address', async () => {
  const plugin = await loadPluginExports()
  const harness = makeHarness()
  plugin.apply(harness.ctx)
  const seat = harness.slotRegistrations.find(entry => entry.options.name === 'conversation.input.model')
  const face = seat.options.inject('session-2')
  assert.equal(face.select({ provider: 'oc-go', model: 'm1' }) instanceof Promise, true)
  await face.select({ provider: 'oc-go', model: 'm1' })

  harness.face.sessions.subagentAddress = () => ({ mode: 'one-shot' })
  const unavailable = seat.options.inject('session-3')
  assert.equal(unavailable.available, false)
  const result = await unavailable.select({ provider: 'oc-go', model: 'm1' })
  assert.equal(result, undefined)
})

test('bundle uses fixed-coordinate popovers with model picker Done button and exposes usageStore', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.equal(source.includes('position-anchor'), false)
  assert.equal(source.includes('position-area'), false)
  assert.equal(source.includes('position-try-fallbacks'), false)
  assert.equal(source.includes('data-mf-done'), true)
  assert.equal(source.includes('mf-btn-done'), true)
  assert.equal(source.includes('action.done'), true)
  assert.ok(source.includes('data-mf-favor-btn'))
  assert.ok(source.includes('data-mf-favor-page'))
  assert.ok(source.includes('data-mf-favor-popover'))
  assert.ok(source.includes('computePopoverPosition'))
  assert.ok(source.includes('KeycapFIcon'))
  assert.ok(source.includes('data-mf-keycap'))

  const plugin = await loadPluginExports()
  const harness = makeHarness()
  plugin.apply(harness.ctx)
  const dicts = harness.localeRegistrations[0].dicts
  assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort())
  assert.equal(dicts.zh['action.done'], '完成')
  assert.equal(dicts.en['action.done'], 'Done')
  assert.equal(dicts.zh['favor.autoSaved'], '已自动保存')
  assert.equal(dicts.zh['favor.title'], 'Favor Models')
  assert.equal(dicts.en['favor.title'], 'Favor Models')
  assert.equal(dicts.zh['hint.bar'], '点击立即生效并自动保存 · 点完成或 Esc 关闭')
  assert.equal(dicts.en['hint.bar'], 'Click to apply immediately and auto-save · Done or Esc to close')

  const usageStore = harness.ctx.__modelFavorTest.usageStore
  assert.equal(typeof usageStore.record, 'function')
  assert.equal(typeof usageStore.getSnapshot, 'function')
  assert.equal(Object.keys(usageStore.getSnapshot()).length, 0)
  const seat = harness.slotRegistrations.find(entry => entry.options.name === 'conversation.input.model')
  assert.equal(seat.options.children, undefined)
})

/* ---------------------------------------------------------------------- */
/* Interactive component tests with a minimal React hooks emulator          */
/* ---------------------------------------------------------------------- */

const EFFORTS_KEY = 'dsh.model-favor:model-efforts:v1'
const USAGE_KEY = 'dsh.model-favor:usage:v1'

function createMemStorage() {
  const data = new Map()
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) { data.set(String(key), String(value)) },
    removeItem(key) { data.delete(String(key)) },
    clear() { data.clear() },
  }
}

function createHookRuntime() {
  let currentInst = null
  let hookIndex = 0
  let pendingEffects = []
  let dirty = false
  const liveByKey = new Map()
  let root = null
  let tree = null

  function depsChanged(prev, next) {
    if (!prev || !prev.deps || !next) return true
    if (prev.deps.length !== next.length) return true
    return next.some((d, i) => !Object.is(d, prev.deps[i]))
  }

  const react = {
    Fragment: Symbol('mf-fragment'),
    createElement(type, props, ...children) {
      const kids = children.flat(Infinity).filter(c => c !== null && c !== undefined && typeof c !== 'boolean')
      return {
        type,
        key: props && props.key !== undefined ? props.key : undefined,
        props: { ...(props || {}), children: kids },
      }
    },
    useState(initial) {
      const inst = currentInst
      const i = hookIndex++
      if (!inst.hooks[i]) {
        inst.hooks[i] = { value: typeof initial === 'function' ? initial() : initial }
      }
      const hook = inst.hooks[i]
      const setValue = next => {
        const value = typeof next === 'function' ? next(hook.value) : next
        if (!Object.is(value, hook.value)) {
          hook.value = value
          dirty = true
        }
      }
      return [hook.value, setValue]
    },
    useCallback(fn, deps) {
      const inst = currentInst
      const i = hookIndex++
      const prev = inst.hooks[i]
      if (prev && !depsChanged(prev, deps)) return prev.value
      inst.hooks[i] = { value: fn, deps }
      return fn
    },
    useMemo(fn, deps) {
      const inst = currentInst
      const i = hookIndex++
      const prev = inst.hooks[i]
      if (prev && !depsChanged(prev, deps)) return prev.value
      const value = fn()
      inst.hooks[i] = { value, deps }
      return value
    },
    useRef(initial) {
      const inst = currentInst
      const i = hookIndex++
      if (!inst.hooks[i]) inst.hooks[i] = { current: initial }
      return inst.hooks[i]
    },
    useId() {
      const inst = currentInst
      const i = hookIndex++
      if (!inst.hooks[i]) inst.hooks[i] = { id: `mf-hook-${Math.random().toString(36).slice(2, 10)}` }
      return inst.hooks[i].id
    },
    useEffect(fn, deps) {
      const inst = currentInst
      const i = hookIndex++
      const prev = inst.hooks[i]
      inst.hooks[i] = { deps, cleanup: prev ? prev.cleanup : undefined }
      if (depsChanged(prev, deps)) pendingEffects.push({ inst, index: i, fn })
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      instSyncPlaceholder()
      return getSnapshot()
    },
  }

  function instSyncPlaceholder() {
    currentInst.hooks[hookIndex] = currentInst.hooks[hookIndex] || {}
    hookIndex++
  }

  let visitedKeys = new Set()

  function renderNode(node, path) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) {
      return node.map((child, i) => renderNode(child, `${path}.${i}`)).filter(v => v !== null)
    }
    if (typeof node.type === 'function') {
      const key = node.key !== undefined ? `${path}#${node.key}` : path
      visitedKeys.add(key)
      let inst = liveByKey.get(key)
      if (!inst || inst.type !== node.type) {
        if (inst) disposeInstance(inst)
        inst = { key, type: node.type, hooks: [] }
        liveByKey.set(key, inst)
      }
      inst.props = node.props
      const prevInst = currentInst
      const prevIndex = hookIndex
      currentInst = inst
      hookIndex = 0
      let rendered
      try {
        rendered = node.type(node.props)
      } finally {
        currentInst = prevInst
        hookIndex = prevIndex
      }
      return renderNode(rendered, `${path}.c`)
    }
    if (typeof node.type !== 'string') {
      // Fragment or portal wrapper: render children transparently.
      return renderNode(node.props?.children ?? [], `${path}.f`)
    }
    const children = renderNode(node.props?.children ?? [], `${path}.h`)
    const ref = node.props?.ref
    if (ref) {
      const mockEl = {
        tagName: node.type.toUpperCase(),
        getBoundingClientRect: () => ({ left: 1013, right: 1180, top: 550, bottom: 578, width: 167, height: 28 }),
        focus() {},
        contains: () => false,
        closest: () => null,
      }
      if (typeof ref === 'function') ref(mockEl)
      else ref.current = mockEl
    }
    return { type: node.type, props: { ...node.props, children } }
  }

  function disposeInstance(inst) {
    for (const hook of inst.hooks) {
      if (hook && typeof hook.cleanup === 'function') {
        try { hook.cleanup() } catch { /* ignore */ }
        hook.cleanup = undefined
      }
    }
  }

  function flushRender() {
    let passes = 0
    do {
      dirty = false
      pendingEffects = []
      visitedKeys = new Set()
      tree = renderNode(root, 'root')
      for (const [key, inst] of [...liveByKey.entries()]) {
        if (!visitedKeys.has(key)) {
          disposeInstance(inst)
          liveByKey.delete(key)
        }
      }
      for (const effect of pendingEffects) {
        const hook = effect.inst.hooks[effect.index]
        if (hook && typeof hook.cleanup === 'function') {
          try { hook.cleanup() } catch { /* ignore */ }
        }
        const cleanup = effect.fn()
        if (hook) hook.cleanup = typeof cleanup === 'function' ? cleanup : undefined
      }
      passes++
      if (passes > 30) throw new Error('hook runtime exceeded 30 render passes (possible infinite loop)')
    } while (dirty)
  }

  return {
    react,
    mount(Component, props) {
      root = { type: Component, props, key: undefined }
      flushRender()
      return {
        update(nextProps) {
          root = { ...root, props: nextProps }
          flushRender()
        },
        get tree() { return tree },
      }
    },
    getTree() { return tree },
    async act(fn) {
      const result = fn()
      if (result && typeof result.then === 'function') await result
      flushRender()
      await new Promise(resolve => setTimeout(resolve, 20))
      flushRender()
    },
    unmount() {
      for (const inst of liveByKey.values()) disposeInstance(inst)
      liveByKey.clear()
      tree = null
      root = null
    },
  }
}

function collectNodes(node, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, out)
    return out
  }
  if (typeof node.type === 'string') out.push(node)
  for (const child of node.props?.children ?? []) collectNodes(child, out)
  return out
}

function findAll(root, pred) {
  return collectNodes(root).filter(pred)
}

function hasData(attr, value) {
  return node => node.props && node.props[attr] !== undefined && (value === undefined || node.props[attr] === value)
}

function textOf(node) {
  if (node === null || node === undefined || typeof node !== 'object') return String(node ?? '')
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.props?.children ?? []).map(textOf).join('')
}

function createInteractiveDirectory(initialCurrent) {
  const groups = [
    {
      id: 'alpha-cloud',
      name: 'Alpha Cloud',
      models: [
        {
          id: 'deepseek-v4',
          name: 'DeepSeek V4',
          reasoning: {
            defaultEffort: 'high',
            efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }],
          },
        },
        {
          id: 'deepseek-v4-flash',
          name: 'DeepSeek V4 Flash',
          reasoning: {
            defaultEffort: 'high',
            efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
          },
        },
      ],
    },
    {
      id: 'beta-cloud',
      name: 'Beta Cloud',
      models: [
        {
          id: 'qwen4-max',
          name: 'Qwen 4 Max',
          reasoning: {
            defaultEffort: 'medium',
            efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }],
          },
        },
      ],
    },
  ]
  let snap = {
    current: initialCurrent,
    groups,
    retainedEffort: undefined,
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
  }
  const selectCalls = []
  let nextResult
  return {
    store: { subscribe: () => () => {}, getSnapshot: () => snap },
    load: async () => snap,
    async select(selection) {
      selectCalls.push({ ...selection })
      if (nextResult !== undefined) return nextResult
      snap = { ...snap, current: { ...selection }, status: 'ready', pending: null }
      return { ok: true, value: undefined }
    },
    setNextResult(value) { nextResult = value },
    setBusy(isBusy) {
      snap = {
        ...snap,
        pending: isBusy ? { provider: 'beta-cloud', model: 'qwen4-max' } : null,
        status: isBusy ? 'selecting' : 'ready',
      }
    },
    selectCalls,
  }
}

async function createSeatEnv(initialCurrent) {
  const runtime = createHookRuntime()
  const storage = createMemStorage()
  const loaded = await loadClientPlugin({ react: runtime.react, storage, dom: true })
  const plugin = loaded.exportsObject
  const harness = makeHarness()
  plugin.apply(harness.ctx)
  const dict = harness.localeRegistrations[0].dicts.zh
  const t = (key, params) => {
    let text = dict[key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
    }
    return text
  }
  const directory = createInteractiveDirectory(initialCurrent)
  const seatReg = harness.slotRegistrations.find(entry => entry.options.name === 'conversation.input.model')
  const overlayReg = harness.slotRegistrations.find(entry => entry.options.name === 'conversation.input.overlay')
  const seatProps = {
    t,
    locked: false,
    available: true,
    directory: directory.store,
    load: directory.load,
    select: directory.select,
    resolveText: x => (typeof x === 'string' ? x : ''),
    accountName: 'DeepSeek 账号',
  }
  const cleanup = () => {
    runtime.unmount()
    for (const dispose of harness.disposers) dispose()
  }
  return {
    runtime, storage, t, directory, seatReg, overlayReg, seatProps, loaded, cleanup,
    overlayStore: harness.ctx.__modelFavorTest.commandOverlayStore,
  }
}

test('model popover: model click auto-saves and stays open, Done closes, Think Level saves immediately', async t => {
  const env = await createSeatEnv({ provider: 'beta-cloud', model: 'qwen4-max', reasoningEffort: 'medium' })
  t.after(() => env.cleanup())
  let handle
  await env.runtime.act(() => { handle = env.runtime.mount(env.seatReg.component, env.seatProps) })

  const popovers = () => findAll(env.runtime.getTree(), hasData('data-mf-popover'))
  const triggerText = () => textOf(findAll(env.runtime.getTree(), hasData('data-model-favor-trigger'))[0])

  // Open via trigger.
  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-model-favor-trigger'))[0].props.onClick())
  assert.equal(popovers().length, 1, 'model popover opens')

  // Done button sits in top-right header actions alongside 已自动保存 and ×.
  const headerActions = findAll(env.runtime.getTree(), n => n.props.className === 'mf-header-actions')[0]
  const doneInHeader = findAll(headerActions, hasData('data-mf-done'))
  assert.equal(doneInHeader.length, 1, 'Done button is in header actions')
  assert.equal(textOf(doneInHeader[0]), '完成')
  assert.equal(doneInHeader[0].props.className, 'mf-btn-done')
  const actionDataKeys = headerActions.props.children.map(c => Object.keys(c.props).find(k => k.startsWith('data-mf-')))
  assert.deepEqual(actionDataKeys.slice(0, 3), ['data-mf-autosave', 'data-mf-done', 'data-mf-close'])

  // Switch to "All" and click a model row -> switches immediately and stays open.
  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-mf-provider', '__all__'))[0].props.onClick())
  const rowMain = (provider, modelId) => findAll(
    findAll(env.runtime.getTree(), hasData('data-mf-model', modelId)).find(n => n.props['data-provider-id'] === provider),
    n => n.props.className === 'mf-model-main',
  )[0]

  await env.runtime.act(() => rowMain('alpha-cloud', 'deepseek-v4').props.onClick())
  assert.deepEqual(env.directory.selectCalls.at(-1), { provider: 'alpha-cloud', model: 'deepseek-v4', reasoningEffort: 'high' })
  assert.equal(popovers().length, 1, 'model popover MUST stay open after model click')
  assert.equal(rowMain('alpha-cloud', 'deepseek-v4').props['aria-checked'], 'true')
  assert.equal(rowMain('beta-cloud', 'qwen4-max').props['aria-checked'], 'false')
  assert.match(triggerText(), /DeepSeek V4.*High/)
  const usage1 = JSON.parse(env.storage.getItem(USAGE_KEY) || '{}')
  assert.equal(usage1['["alpha-cloud","deepseek-v4"]'].count, 1, 'usage recorded on model switch')
  assert.equal(findAll(popovers()[0], hasData('data-mf-autosave')).length, 1, '已自动保存 badge present')

  // Click Think Level chip -> persists to localStorage + host select, keeps popover open.
  const chip = id => findAll(findAll(env.runtime.getTree(), hasData('data-mf-think-bar'))[0], hasData('data-mf-effort', id))[0]
  await env.runtime.act(() => chip('low').props.onClick())
  const effortsAfterLow = JSON.parse(env.storage.getItem(EFFORTS_KEY) || '{}')
  assert.equal(effortsAfterLow['["alpha-cloud","deepseek-v4"]'], 'low', 'Think Level persisted immediately')
  assert.deepEqual(env.directory.selectCalls.at(-1), { provider: 'alpha-cloud', model: 'deepseek-v4', reasoningEffort: 'low' })
  assert.equal(popovers().length, 1, 'model popover stays open after Think Level click')
  assert.equal(chip('low').props['aria-checked'], 'true')
  assert.equal(textOf(findAll(env.runtime.getTree(), hasData('data-mf-think-summary'))[0]), 'DeepSeek V4 · Low')
  assert.match(triggerText(), /DeepSeek V4.*Low/)

  // Switch to another model then back -> remembered Low restored and applied, window never closes.
  await env.runtime.act(() => rowMain('beta-cloud', 'qwen4-max').props.onClick())
  assert.equal(popovers().length, 1)
  await env.runtime.act(() => rowMain('alpha-cloud', 'deepseek-v4').props.onClick())
  assert.equal(popovers().length, 1)
  assert.deepEqual(env.directory.selectCalls.at(-1), { provider: 'alpha-cloud', model: 'deepseek-v4', reasoningEffort: 'low' })
  assert.equal(chip('low').props['aria-checked'], 'true')

  // Esc closes the popover too.
  await env.runtime.act(() => env.loaded.dispatchDocument('keydown', { key: 'Escape' }))
  assert.equal(popovers().length, 0, 'Escape still closes the popover')

  // Reopen and click Done -> closes.
  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-model-favor-trigger'))[0].props.onClick())
  assert.equal(popovers().length, 1)
  await env.runtime.act(() => findAll(popovers()[0], hasData('data-mf-done'))[0].props.onClick())
  assert.equal(popovers().length, 0, 'clicking Done closes the model popover')
  assert.ok(handle)
})

test('model popover reverse cases: failed select and busy lock never fake-save or close window', async t => {
  const env = await createSeatEnv({ provider: 'beta-cloud', model: 'qwen4-max', reasoningEffort: 'medium' })
  t.after(() => env.cleanup())
  await env.runtime.act(() => env.runtime.mount(env.seatReg.component, env.seatProps))
  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-model-favor-trigger'))[0].props.onClick())
  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-mf-provider', '__all__'))[0].props.onClick())
  const popovers = () => findAll(env.runtime.getTree(), hasData('data-mf-popover'))
  const rowMain = modelId => findAll(
    findAll(env.runtime.getTree(), hasData('data-mf-model', modelId)).find(n => n.props['data-provider-id'] === 'alpha-cloud'),
    n => n.props.className === 'mf-model-main',
  )[0]

  // Failed host select -> error alert, model unchanged, usage NOT recorded, popover stays open.
  env.directory.setNextResult({ ok: false, error: { code: 'session/writer-held', message: 'held by other' } })
  await env.runtime.act(() => rowMain('deepseek-v4').props.onClick())
  assert.equal(popovers().length, 1, 'popover stays open on failed switch')
  assert.equal(env.directory.store.getSnapshot().current.model, 'qwen4-max')
  assert.equal(JSON.parse(env.storage.getItem(USAGE_KEY) || '{}')['["alpha-cloud","deepseek-v4"]'], undefined, 'usage must not record failed switch')
  const alerts = findAll(popovers()[0], n => n.props.role === 'alert')
  assert.equal(alerts.length, 1)
  assert.ok(textOf(alerts[0]).includes('当前会话已被占用'), `error text should surface sessionInUse message: ${textOf(alerts[0])}`)

  // Busy lock -> model button disabled and chooseModel guard blocks selection.
  env.directory.setNextResult(undefined)
  env.directory.setBusy(true)
  await env.runtime.act(() => {})
  const busyRow = rowMain('deepseek-v4-flash')
  assert.equal(busyRow.props.disabled, true, 'model button disabled while busy')
  const callsBefore = env.directory.selectCalls.length
  await env.runtime.act(() => busyRow.props.onClick())
  assert.equal(env.directory.selectCalls.length, callsBefore, 'busy guard blocks select calls')
  assert.equal(popovers().length, 1, 'popover stays open while busy')
  env.directory.setBusy(false)
})

test('/model modal: model and Think Level clicks auto-save without closing; Done closes', async t => {
  const env = await createSeatEnv({ provider: 'beta-cloud', model: 'qwen4-max', reasoningEffort: 'medium' })
  t.after(() => env.cleanup())
  await env.runtime.act(() => env.runtime.mount(env.overlayReg.component, {
    sessionId: 'session-1',
    t: env.t,
    available: true,
    directory: env.directory.store,
    load: env.directory.load,
    select: env.directory.select,
    resolveText: env.seatProps.resolveText,
    accountName: 'DeepSeek 账号',
  }))
  const modals = () => findAll(env.runtime.getTree(), hasData('data-mf-modal'))
  assert.equal(modals().length, 0)

  await env.runtime.act(() => env.overlayStore.open('session-1'))
  assert.equal(modals().length, 1, '/model modal opens')
  assert.equal(findAll(modals()[0], hasData('data-mf-done')).length, 1, 'modal header has Done button')

  await env.runtime.act(() => findAll(env.runtime.getTree(), hasData('data-mf-provider', '__all__'))[0].props.onClick())
  const modalRowMain = modelId => findAll(
    findAll(env.runtime.getTree(), hasData('data-mf-model', modelId)).find(n => n.props['data-provider-id'] === 'alpha-cloud'),
    n => n.props.className === 'mf-model-main',
  )[0]

  await env.runtime.act(() => modalRowMain('deepseek-v4').props.onClick())
  assert.equal(modals().length, 1, '/model modal stays open after clicking a model')
  assert.deepEqual(env.directory.selectCalls.at(-1), { provider: 'alpha-cloud', model: 'deepseek-v4', reasoningEffort: 'high' })

  const chip = id => findAll(findAll(env.runtime.getTree(), hasData('data-mf-think-bar'))[0], hasData('data-mf-effort', id))[0]
  await env.runtime.act(() => chip('max').props.onClick())
  assert.equal(modals().length, 1, '/model modal stays open after changing Think Level')
  assert.equal(JSON.parse(env.storage.getItem(EFFORTS_KEY) || '{}')['["alpha-cloud","deepseek-v4"]'], 'max')
  assert.deepEqual(env.directory.selectCalls.at(-1), { provider: 'alpha-cloud', model: 'deepseek-v4', reasoningEffort: 'max' })

  await env.runtime.act(() => findAll(modals()[0], hasData('data-mf-done'))[0].props.onClick())
  assert.equal(modals().length, 0, 'Done closes /model modal')
  assert.equal(env.overlayStore.getSnapshot().sessionId, null)
})
