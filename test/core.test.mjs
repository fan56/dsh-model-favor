import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FAVORITES_STORAGE_KEY,
  MODEL_EFFORTS_STORAGE_KEY,
  FAVORITES_TAB_ID,
  SHADOW_PRIORITY,
  normalizeFavorites,
  loadFavorites,
  saveFavorites,
  toggleFavorite,
  partitionFavorites,
  pickerGroups,
  modelSelectableAddress,
  effortChoicesFor,
  effortLabelOf,
  effectiveEffortOf,
  formatModelWithEffort,
  rememberedEffortsLoad,
  rememberedEffortSet,
  rememberedEffortFor,
  filterModels,
  resolveInitialProviderId,
  modelContributionAsAction,
  installModelCommandOverride,
  modelKey,
  sameModel,
} from '../lib/core.js'

function memStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) { data.set(key, String(value)) },
  }
}

const model = (id, name = id, extra = {}) => ({ id, name, ...extra })

const groups = [
  { id: 'oc-go', name: 'oc-go', models: [model('m1', 'Model One'), model('m2', 'Model Two')] },
  { id: 'deepseek-account', name: 'deepseek-account', models: [model('d1', 'DeepSeek V4')] },
  { id: 'deepseek-official', name: 'deepseek-official', models: [model('o1', 'Official Model')] },
  { id: 'other', name: 'Other', models: [model('x1', 'X Model')] },
]

test('constants match the public contract', () => {
  assert.equal(FAVORITES_STORAGE_KEY, 'dsh.model-favor:favorites:v1')
  assert.equal(MODEL_EFFORTS_STORAGE_KEY, 'dsh.model-favor:model-efforts:v1')
  assert.equal(FAVORITES_TAB_ID, '__model_favor_favorites__')
  assert.equal(SHADOW_PRIORITY, -10)
})

test('normalizeFavorites rejects junk, dedupes, keeps order', () => {
  assert.deepEqual(normalizeFavorites(undefined), [])
  assert.deepEqual(normalizeFavorites({}), [])
  const list = normalizeFavorites([
    { provider: 'p1', model: 'm1' },
    null,
    'x',
    { provider: '', model: 'm' },
    { provider: 'p2', model: 3 },
    { provider: 'p1', model: 'm1' },
    { provider: 'p2', model: 'm2' },
  ])
  assert.deepEqual(list, [{ provider: 'p1', model: 'm1' }, { provider: 'p2', model: 'm2' }])
})

test('loadFavorites/saveFavorites are storage-safe', () => {
  const storage = memStorage()
  assert.deepEqual(loadFavorites(storage), [])
  assert.equal(saveFavorites(storage, [{ provider: 'p', model: 'm' }]), true)
  assert.deepEqual(loadFavorites(storage), [{ provider: 'p', model: 'm' }])

  const broken = memStorage({ [FAVORITES_STORAGE_KEY]: '{not json' })
  assert.deepEqual(loadFavorites(broken), [])

  const throwing = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('quota') } }
  assert.deepEqual(loadFavorites(throwing), [])
  assert.equal(saveFavorites(throwing, []), false)
  assert.deepEqual(loadFavorites(null), [])
  assert.equal(saveFavorites(undefined, []), false)
})

test('toggleFavorite adds, removes, does not mutate input', () => {
  const a = { provider: 'p', model: 'a' }
  const b = { provider: 'p', model: 'b' }
  const start = [a]
  const added = toggleFavorite(start, b)
  assert.deepEqual(added, [a, b])
  assert.deepEqual(start, [a])
  const removed = toggleFavorite(added, { provider: 'p', model: 'a' })
  assert.deepEqual(removed, [b])
})

test('modelKey and sameModel handle slashy ids by value', () => {
  assert.equal(modelKey({ provider: 'a/b', model: 'c' }), 'a/b/c')
  assert.equal(sameModel({ provider: 'a', model: 'b' }, { provider: 'a', model: 'b' }), true)
  assert.equal(sameModel({ provider: 'a', model: 'b' }, { provider: 'a', model: 'c' }), false)
  assert.equal(sameModel(null, { provider: 'a', model: 'b' }), false)
})

test('partitionFavorites splits available and unavailable preserving order', () => {
  const favs = [
    { provider: 'other', model: 'x1' },
    { provider: 'missing', model: 'zz' },
    { provider: 'deepseek-account', model: 'd1' },
    { provider: 'other', model: 'gone' },
  ]
  const result = partitionFavorites(favs, groups)
  assert.deepEqual(result.available.map(f => modelKey(f.ref)), ['other/x1', 'deepseek-account/d1'])
  assert.deepEqual(result.unavailable, [
    { provider: 'missing', model: 'zz' },
    { provider: 'other', model: 'gone' },
  ])
  assert.equal(result.available[1].provider.name, 'deepseek-account')
})

test('pickerGroups orders account, official, then catalog order and renames account', () => {
  const ordered = pickerGroups(groups, 'DeepSeek 账号')
  assert.deepEqual(ordered.map(g => g.id), ['deepseek-account', 'deepseek-official', 'oc-go', 'other'])
  assert.equal(ordered[0].name, 'DeepSeek 账号')
  assert.equal(groups[1].name, 'deepseek-account', 'input groups are not mutated')
})

test('modelSelectableAddress allows ordinary and continuable subagents only', () => {
  assert.equal(modelSelectableAddress(undefined), true)
  assert.equal(modelSelectableAddress({ mode: 'continuable' }), true)
  assert.equal(modelSelectableAddress({ mode: 'one-shot' }), false)
})

test('effortChoicesFor respects off-hiding, default effort and provider default', () => {
  const reasoningModel = model('v4', 'DeepSeek V4', {
    reasoning: {
      defaultEffort: 'high',
      efforts: [
        { id: 'off', name: 'Off' },
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
        { id: 'max', name: 'Max' },
      ],
    },
  })
  const accountChoices = effortChoicesFor(reasoningModel, 'deepseek-account', 'Default')
  assert.deepEqual(accountChoices.map(c => c.effort), ['low', 'high', 'max'])
  assert.equal(accountChoices.find(c => c.effort === 'high').label, 'High')

  const openChoices = effortChoicesFor(reasoningModel, 'oc-go', 'Default')
  assert.deepEqual(openChoices.map(c => c.effort), ['off', 'low', 'high', 'max'])

  const noDefault = model('nd', 'NoDefault', {
    reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
  })
  const withDefaultChoice = effortChoicesFor(noDefault, 'oc-go', 'Default')
  assert.deepEqual(withDefaultChoice[0], { key: 'provider-default', effort: undefined, label: 'Default' })
  assert.deepEqual(withDefaultChoice.slice(1).map(c => c.effort), ['low', 'high'])

  const noReasoning = model('plain', 'Plain')
  assert.deepEqual(effortChoicesFor(noReasoning, 'deepseek-account', 'Default'), [])

  const offIsDefault = model('offdef', 'OffDefault', {
    reasoning: { defaultEffort: 'off', efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }] },
  })
  assert.deepEqual(effortChoicesFor(offIsDefault, 'deepseek-official', 'Default').map(c => c.effort), ['off', 'high'])
})

test('effectiveEffortOf / effortLabelOf / formatModelWithEffort', () => {
  const m = model('v4', 'DeepSeek V4', {
    reasoning: { defaultEffort: 'high', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
  })
  assert.equal(effectiveEffortOf(undefined, m), 'high')
  assert.equal(effectiveEffortOf('low', m), 'low')
  assert.equal(effortLabelOf(m, 'high', 'Default'), 'High')
  assert.equal(effortLabelOf(m, 'unknown', 'Default'), 'unknown')
  assert.equal(effortLabelOf(m, undefined, 'Default'), 'Default')
  assert.equal(effortLabelOf(model('plain', 'Plain'), undefined, 'Default'), undefined)

  assert.equal(formatModelWithEffort('DeepSeek V4', 'High'), 'DeepSeek V4 · High')
  assert.equal(formatModelWithEffort('DeepSeek V4', undefined), 'DeepSeek V4')
  assert.equal(formatModelWithEffort('DeepSeek V4', ''), 'DeepSeek V4')
})

test('remembered efforts round-trip including explicit provider default (null)', () => {
  const storage = memStorage()
  assert.deepEqual(rememberedEffortsLoad(storage), {})
  const ref = { provider: 'oc-go', model: 'deepseek-v4.1-flash' }
  let table = rememberedEffortSet(storage, ref, 'max')
  assert.equal(rememberedEffortFor(table, ref), 'max')
  assert.equal(rememberedEffortFor(rememberedEffortsLoad(storage), ref), 'max')

  table = rememberedEffortSet(storage, ref, undefined)
  const reloaded = rememberedEffortsLoad(storage)
  assert.equal(rememberedEffortFor(reloaded, ref), null)
  assert.equal(rememberedEffortFor(reloaded, { provider: 'oc-go', model: 'other' }), undefined)

  assert.deepEqual(rememberedEffortsLoad(memStorage({ [MODEL_EFFORTS_STORAGE_KEY]: 'bad' })), {})
  assert.deepEqual(rememberedEffortsLoad(null), {})
  const throwing = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('quota') } }
  assert.deepEqual(rememberedEffortsLoad(throwing), {})
  const result = rememberedEffortSet(throwing, ref, 'low')
  assert.equal(rememberedEffortFor(result, ref), 'low')
})

test('filterModels matches name/id, prefix first, preserves order', () => {
  const models = [
    model('glm-5.4', 'GLM 5.4'),
    model('deepseek-v4', 'DeepSeek V4'),
    model('v4-flash', 'V4 Flash'),
    model('deepseek-v4-pro', 'DeepSeek V4 Pro'),
  ]
  assert.deepEqual(filterModels(models, '   ').map(m => m.id), models.map(m => m.id))
  assert.deepEqual(filterModels(models, 'V4').map(m => m.id), ['v4-flash', 'deepseek-v4', 'deepseek-v4-pro'])
  assert.deepEqual(filterModels(models, '  glm ').map(m => m.id), ['glm-5.4'])
  assert.deepEqual(filterModels(models, 'zzz'), [])
})

test('resolveInitialProviderId picks current, else first group, else favorites tab', () => {
  assert.equal(resolveInitialProviderId(groups, 'oc-go'), 'oc-go')
  assert.equal(resolveInitialProviderId(groups, 'missing'), 'oc-go')
  assert.equal(resolveInitialProviderId(groups, undefined), 'oc-go')
  assert.equal(resolveInitialProviderId([], 'oc-go'), FAVORITES_TAB_ID)
})

test('modelContributionAsAction preserves identity fields and swaps ui', () => {
  const original = { name: 'model', label: () => '模型', description: () => '选模型', icon: () => null, available: () => true, ui: { kind: 'popupSelect', options: async () => [] } }
  const run = () => {}
  const wrapped = modelContributionAsAction(original, run)
  assert.equal(wrapped.name, 'model')
  assert.equal(wrapped.label, original.label)
  assert.equal(wrapped.description, original.description)
  assert.equal(wrapped.icon, original.icon)
  assert.equal(wrapped.available, original.available)
  assert.equal(wrapped.ui.kind, 'action')
  assert.equal(wrapped.ui.run, wrapped.ui.run)
  assert.notEqual(wrapped, original)
  assert.equal(original.ui.kind, 'popupSelect')
})

function fakeCommandUi(initial) {
  const contributions = new Map()
  if (initial) contributions.set(initial.name, initial)
  const register = function (contribution) {
    if (contributions.has(contribution.name)) throw new Error(`ui-commands: duplicate contribution for /${contribution.name}`)
    contributions.set(contribution.name, contribution)
    return () => { if (contributions.get(contribution.name) === contribution) contributions.delete(contribution.name) }
  }
  return { contributions, register }
}

test('installModelCommandOverride replaces an already registered /model and restores on dispose', () => {
  const original = { name: 'model', label: () => '模型', available: () => true, ui: { kind: 'popupSelect', options: async () => [] } }
  const commandUi = fakeCommandUi(original)
  const opened = []
  const dispose = installModelCommandOverride(commandUi, session => opened.push(session))

  const replaced = commandUi.contributions.get('model')
  assert.notEqual(replaced, original)
  assert.equal(replaced.ui.kind, 'action')
  assert.equal(replaced.label, original.label)
  assert.equal(replaced.__modelFavorAction, true)
  replaced.ui.run({ sessionId: 's1' })
  assert.deepEqual(opened, [{ sessionId: 's1' }])

  dispose()
  assert.equal(commandUi.contributions.get('model'), original)
  assert.equal(commandUi.register.name !== 'wrappedRegister', true)
  dispose() // idempotent
  assert.equal(commandUi.contributions.get('model'), original)
})

test('installModelCommandOverride intercepts a later /model registration', () => {
  const commandUi = fakeCommandUi()
  const opened = []
  const dispose = installModelCommandOverride(commandUi, session => opened.push(session))

  const original = { name: 'model', label: () => '模型', available: () => true, ui: { kind: 'popupSelect', options: async () => [] } }
  const unregister = commandUi.register(original)
  const stored = commandUi.contributions.get('model')
  assert.equal(stored.ui.kind, 'action')
  stored.ui.run({ sessionId: 's2' })
  assert.deepEqual(opened, [{ sessionId: 's2' }])

  dispose()
  assert.equal(commandUi.contributions.get('model'), original, 'dispose restores a later registration we wrapped')
  unregister()
  assert.equal(commandUi.contributions.has('model'), false)
  // register method itself is restored; a fresh registration is not intercepted
  const fresh = { name: 'model', ui: { kind: 'popupSelect' } }
  commandUi.register(fresh)
  assert.equal(commandUi.contributions.get('model'), fresh)
})

test('installModelCommandOverride tolerates missing/invalid hosts', () => {
  assert.equal(typeof installModelCommandOverride(null, () => {}), 'function')
  assert.equal(typeof installModelCommandOverride({}, () => {}), 'function')
  installModelCommandOverride({ register() {} }, () => {})()
})
