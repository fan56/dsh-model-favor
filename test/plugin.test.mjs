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

async function loadClientPlugin() {
  const source = await readFile(clientPath, 'utf8')
  let captured
  const sandbox = {
    window: {
      __ModuleLoader__: { load(registration) { captured = registration } },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    },
    console,
    setTimeout,
    clearTimeout,
    CustomEvent: class { constructor(type) { this.type = type } },
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox, { filename: clientPath })
  assert.ok(captured, 'client must call window.__ModuleLoader__.load')
  assert.equal(captured.id, '@aiwayds/dsh-model-favor')
  const React = stubReact()
  const ReactDOM = { createPortal: node => node }
  const exportsObject = captured.factory(specifier => {
    if (specifier === 'react') return React
    if (specifier === 'react-dom') return ReactDOM
    throw new Error(`unexpected require: ${specifier}`)
  })
  return exportsObject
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
  const plugin = await loadClientPlugin()
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(Array.isArray(plugin.inject))
})

test('apply registers locale, two slots (shadow seat without children), one style and /model override', async () => {
  const plugin = await loadClientPlugin()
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
  const plugin = await loadClientPlugin()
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
  const plugin = await loadClientPlugin()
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

test('bundle uses fixed-coordinate popovers without Done/Save buttons and exposes usageStore', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.equal(source.includes('position-anchor'), false)
  assert.equal(source.includes('position-area'), false)
  assert.equal(source.includes('position-try-fallbacks'), false)
  assert.equal(source.includes('mf-btn-done'), false)
  assert.equal(source.includes('action.done'), false)
  assert.ok(source.includes('data-mf-favor-btn'))
  assert.ok(source.includes('data-mf-favor-page'))
  assert.ok(source.includes('data-mf-favor-popover'))
  assert.ok(source.includes('computePopoverPosition'))
  assert.ok(source.includes('KeycapFIcon'))
  assert.ok(source.includes('data-mf-keycap'))

  const plugin = await loadClientPlugin()
  const harness = makeHarness()
  plugin.apply(harness.ctx)
  const dicts = harness.localeRegistrations[0].dicts
  assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort())
  for (const value of Object.values(dicts.zh)) {
    assert.equal(String(value).includes('完成'), false, `zh dictionary must not contain 完成: ${value}`)
  }
  assert.equal(dicts.zh['favor.autoSaved'], '已自动保存')
  assert.equal(dicts.zh['favor.title'], 'Favor Models')
  assert.equal(dicts.en['favor.title'], 'Favor Models')
  assert.equal(dicts.zh['hint.bar'], '点击立即生效并自动保存 · Esc 关闭')

  const usageStore = harness.ctx.__modelFavorTest.usageStore
  assert.equal(typeof usageStore.record, 'function')
  assert.equal(typeof usageStore.getSnapshot, 'function')
  assert.equal(Object.keys(usageStore.getSnapshot()).length, 0)
  const seat = harness.slotRegistrations.find(entry => entry.options.name === 'conversation.input.model')
  assert.equal(seat.options.children, undefined)
})
