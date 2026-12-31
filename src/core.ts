/**
 * Pure logic shared by the host build and the browser bundle.
 * No DOM, no React, no module-level side effects.
 */

export const FAVORITES_STORAGE_KEY = 'dsh.model-favor:favorites:v1'
export const MODEL_EFFORTS_STORAGE_KEY = 'dsh.model-favor:model-efforts:v1'
export const FAVORITES_TAB_ID = '__model_favor_favorites__'
export const SHADOW_PRIORITY = -10
export const OFF_HIDDEN_PROVIDERS: ReadonlySet<string> = new Set(['deepseek-account', 'deepseek-official'])

export interface ModelRef {
  readonly provider: string
  readonly model: string
}

export interface ModelReasoningEffort {
  readonly id: string
  readonly name: string
  readonly description?: string
}

export interface ModelReasoning {
  readonly efforts: readonly ModelReasoningEffort[]
  readonly defaultEffort?: string
}

export interface ModelBadge {
  readonly text: string | Record<string, string>
  readonly tone?: string
}

export interface ModelCatalogModel {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly reasoning?: ModelReasoning
  readonly badge?: ModelBadge
}

export interface ModelProviderGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelCatalogModel[]
}

export interface EffortChoice {
  readonly key: string
  readonly effort: string | undefined
  readonly label: string
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface FavoriteAvailable {
  readonly ref: ModelRef
  readonly provider: ModelProviderGroup
  readonly model: ModelCatalogModel
}

/** Display id for a model row (lookup stays by value, never parsed). */
export function modelKey(ref: ModelRef): string {
  return `${ref.provider}/${ref.model}`
}

function internalKey(ref: ModelRef): string {
  return JSON.stringify([ref.provider, ref.model])
}

export function sameModel(a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return false
  return a.provider === b.provider && a.model === b.model
}

export function normalizeFavorites(raw: unknown): ModelRef[] {
  if (!Array.isArray(raw)) return []
  const out: ModelRef[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const provider = (item as { provider?: unknown }).provider
    const model = (item as { model?: unknown }).model
    if (typeof provider !== 'string' || typeof model !== 'string' || provider === '' || model === '') continue
    const key = JSON.stringify([provider, model])
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ provider, model })
  }
  return out
}

export function loadFavorites(storage: StorageLike | null | undefined): ModelRef[] {
  if (storage === null || storage === undefined) return []
  try {
    const raw = storage.getItem(FAVORITES_STORAGE_KEY)
    if (raw === null || raw === '') return []
    return normalizeFavorites(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveFavorites(storage: StorageLike | null | undefined, list: readonly ModelRef[]): boolean {
  if (storage === null || storage === undefined) return false
  try {
    storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

export function toggleFavorite(list: readonly ModelRef[], ref: ModelRef): ModelRef[] {
  if (list.some(item => sameModel(item, ref))) {
    return list.filter(item => !sameModel(item, ref))
  }
  return [...list, { provider: ref.provider, model: ref.model }]
}

export function partitionFavorites(favorites: readonly ModelRef[], groups: readonly ModelProviderGroup[]): {
  available: FavoriteAvailable[]
  unavailable: ModelRef[]
} {
  const available: FavoriteAvailable[] = []
  const unavailable: ModelRef[] = []
  for (const ref of favorites) {
    const provider = groups.find(group => group.id === ref.provider)
    const model = provider?.models.find(candidate => candidate.id === ref.model)
    if (provider !== undefined && model !== undefined) {
      available.push({ ref, provider, model })
    } else {
      unavailable.push(ref)
    }
  }
  return { available, unavailable }
}

function providerPriority(id: string): number {
  if (id === 'deepseek-account') return 0
  if (id === 'deepseek-official') return 1
  return 2
}

export function pickerGroups(
  groups: readonly ModelProviderGroup[],
  accountLabel: string,
): ModelProviderGroup[] {
  return [...groups]
    .sort((a, b) => providerPriority(a.id) - providerPriority(b.id))
    .map(group => group.id === 'deepseek-account' ? { ...group, name: accountLabel } : group)
}

export function modelSelectableAddress(address: { mode?: string } | undefined): boolean {
  return address === undefined || address.mode === 'continuable'
}

export function effortChoicesFor(
  model: ModelCatalogModel,
  providerId: string,
  providerDefaultLabel: string,
): EffortChoice[] {
  const reasoning = model.reasoning
  if (reasoning === undefined) return []
  const hidesOff = OFF_HIDDEN_PROVIDERS.has(providerId)
  const offered = hidesOff
    ? reasoning.efforts.filter(effort => effort.id !== 'off' || effort.id === reasoning.defaultEffort)
    : reasoning.efforts
  const choices: EffortChoice[] = []
  if (reasoning.defaultEffort === undefined) {
    choices.push({ key: 'provider-default', effort: undefined, label: providerDefaultLabel })
  }
  for (const effort of offered) {
    choices.push({ key: `effort:${effort.id}`, effort: effort.id, label: effort.name })
  }
  return choices
}

export function effectiveEffortOf(
  selectionReasoningEffort: string | undefined,
  model: ModelCatalogModel | undefined,
): string | undefined {
  return selectionReasoningEffort ?? model?.reasoning?.defaultEffort
}

export function effortLabelOf(
  model: ModelCatalogModel | undefined,
  effortId: string | undefined,
  fallbackLabel?: string,
): string | undefined {
  if (effortId !== undefined) {
    return model?.reasoning?.efforts.find(effort => effort.id === effortId)?.name ?? effortId
  }
  if (model?.reasoning !== undefined) return fallbackLabel
  return undefined
}

export function formatModelWithEffort(modelName: string, effortLabel?: string): string {
  return effortLabel !== undefined && effortLabel !== '' ? `${modelName} · ${effortLabel}` : modelName
}

export function rememberedEffortsLoad(
  storage: StorageLike | null | undefined,
): Record<string, string | null> {
  if (storage === null || storage === undefined) return {}
  try {
    const raw = storage.getItem(MODEL_EFFORTS_STORAGE_KEY)
    if (raw === null || raw === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const out: Record<string, string | null> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value
      else if (value === null) out[key] = null
    }
    return out
  } catch {
    return {}
  }
}

export function rememberedEffortSet(
  storage: StorageLike | null | undefined,
  ref: ModelRef,
  effortId: string | undefined,
): Record<string, string | null> {
  const current = rememberedEffortsLoad(storage)
  const key = internalKey(ref)
  const next: Record<string, string | null> = { ...current }
  if (effortId === undefined) next[key] = null
  else next[key] = effortId
  if (storage !== null && storage !== undefined) {
    try {
      storage.setItem(MODEL_EFFORTS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage full or blocked: keep the in-memory value for this page.
    }
  }
  return next
}

export function rememberedEffortFor(
  remembered: Record<string, string | null>,
  ref: ModelRef,
): string | null | undefined {
  const key = internalKey(ref)
  if (Object.prototype.hasOwnProperty.call(remembered, key)) return remembered[key]
  return undefined
}

export function filterModels(
  models: readonly ModelCatalogModel[],
  query: string,
): ModelCatalogModel[] {
  const q = query.trim().toLowerCase()
  if (q === '') return [...models]
  const prefixHits: ModelCatalogModel[] = []
  const otherHits: ModelCatalogModel[] = []
  for (const model of models) {
    const name = model.name.toLowerCase()
    const id = model.id.toLowerCase()
    if (!name.includes(q) && !id.includes(q)) continue
    if (name.startsWith(q) || id.startsWith(q)) prefixHits.push(model)
    else otherHits.push(model)
  }
  return [...prefixHits, ...otherHits]
}

export function resolveInitialProviderId(
  groups: readonly ModelProviderGroup[],
  currentProvider: string | undefined,
): string {
  if (currentProvider !== undefined && groups.some(group => group.id === currentProvider)) {
    return currentProvider
  }
  if (groups.length > 0) return groups[0].id
  return FAVORITES_TAB_ID
}

export interface ModelCommandContribution {
  readonly name: string
  readonly [extra: string]: unknown
}

export interface ModelCommandHost {
  register?: (contribution: ModelCommandContribution) => () => void
  contributions?: Map<string, ModelCommandContribution>
}

export function modelContributionAsAction(
  original: ModelCommandContribution,
  run: (session: unknown) => void,
): ModelCommandContribution {
  return {
    ...original,
    ui: { kind: 'action', run: (session: unknown) => run(session) },
    __modelFavorAction: true,
  }
}

/**
 * Replace the official `/model` popup contribution with an action that opens
 * our overlay. Handles both registration orders (plugin already registered, or
 * registers after us) and restores the original on dispose.
 */
export function installModelCommandOverride(
  commandUi: ModelCommandHost | null | undefined,
  run: (session: unknown) => void,
): () => void {
  if (commandUi === null || commandUi === undefined || typeof commandUi !== 'object') return () => {}
  const originalRegister = commandUi.register
  if (typeof originalRegister !== 'function') return () => {}
  const rawMap = commandUi.contributions as unknown
  const map = rawMap !== null && typeof rawMap === 'object'
    && typeof (rawMap as { get?: unknown }).get === 'function'
    && typeof (rawMap as { set?: unknown }).set === 'function'
    && typeof (rawMap as { has?: unknown }).has === 'function'
    ? rawMap as Map<string, ModelCommandContribution>
    : undefined

  let previousEntry: ModelCommandContribution | undefined
  let hadPrevious = false
  let installedEntry: ModelCommandContribution | undefined
  let disposed = false
  const laterReplacements: Array<{ original: ModelCommandContribution; wrapped: ModelCommandContribution }> = []

  const maybeWrap = (contribution: ModelCommandContribution): ModelCommandContribution => {
    if (contribution && contribution.name === 'model' && contribution.__modelFavorAction !== true) {
      const wrapped = modelContributionAsAction(contribution, run)
      laterReplacements.push({ original: contribution, wrapped })
      return wrapped
    }
    return contribution
  }

  const wrappedRegister = function (this: unknown, contribution: ModelCommandContribution) {
    const wrapped = maybeWrap(contribution)
    const dispose = originalRegister.call(this, wrapped)
    if (wrapped === contribution || !contribution || contribution.name !== 'model') return dispose
    const record = laterReplacements[laterReplacements.length - 1]
    return () => {
      const index = laterReplacements.indexOf(record)
      if (index >= 0) laterReplacements.splice(index, 1)
      // Our plugin may have already restored the original object in the map;
      // the official disposer only knows the wrapped object, so remove that too.
      if (map !== undefined && map.get('model') === contribution) map.delete('model')
      if (typeof dispose === 'function') dispose()
    }
  }

  if (map !== undefined && map.has('model')) {
    previousEntry = map.get('model')
    hadPrevious = true
    if (previousEntry !== undefined && previousEntry.__modelFavorAction !== true) {
      installedEntry = modelContributionAsAction(previousEntry, run)
      map.set('model', installedEntry)
    }
  }

  commandUi.register = wrappedRegister

  return () => {
    if (disposed) return
    disposed = true
    if (commandUi.register === wrappedRegister) commandUi.register = originalRegister
    if (map !== undefined) {
      if (installedEntry !== undefined && map.get('model') === installedEntry) {
        if (hadPrevious) map.set('model', previousEntry as ModelCommandContribution)
        else map.delete('model')
      }
      for (const later of laterReplacements) {
        if (map.get('model') === later.wrapped) map.set('model', later.original)
      }
    }
    installedEntry = undefined
    laterReplacements.length = 0
  }
}
