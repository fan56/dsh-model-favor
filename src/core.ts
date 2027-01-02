/**
 * Pure logic shared by the host build and the browser bundle.
 * No DOM, no React, no module-level side effects.
 */

export const FAVORITES_STORAGE_KEY = 'dsh.model-favor:favorites:v1'
export const MODEL_EFFORTS_STORAGE_KEY = 'dsh.model-favor:model-efforts:v1'
export const MODEL_USAGE_STORAGE_KEY = 'dsh.model-favor:usage:v1'
export const FAVORITES_TAB_ID = '__model_favor_favorites__'
export const SHADOW_PRIORITY = -10
export const OFF_HIDDEN_PROVIDERS: ReadonlySet<string> = new Set(['deepseek-account', 'deepseek-official'])

export interface ModelUsageEntry {
  readonly count: number
  readonly lastUsedAt: number
}

export interface RectLike {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
  readonly width: number
  readonly height: number
}

export interface PopoverPositionOptions {
  readonly desiredWidth: number
  readonly desiredHeight: number
  readonly minHeightAbove?: number
  readonly gap?: number
  readonly margin?: number
  readonly topSafe?: number
}

export interface PopoverPositionResult {
  readonly placement: 'above' | 'below'
  readonly left: number
  readonly width: number
  readonly maxHeight: number
  readonly bottom?: number
  readonly top?: number
}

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

export function loadModelUsage(
  storage: StorageLike | null | undefined,
): Record<string, ModelUsageEntry> {
  if (storage === null || storage === undefined) return {}
  try {
    const raw = storage.getItem(MODEL_USAGE_STORAGE_KEY)
    if (raw === null || raw === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const out: Record<string, ModelUsageEntry> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue
      const count = (value as { count?: unknown }).count
      const lastUsedAt = (value as { lastUsedAt?: unknown }).lastUsedAt
      if (typeof count !== 'number' || !Number.isFinite(count) || !Number.isInteger(count) || count < 0) continue
      if (typeof lastUsedAt !== 'number' || !Number.isFinite(lastUsedAt) || lastUsedAt < 0) continue
      out[key] = { count, lastUsedAt }
    }
    return out
  } catch {
    return {}
  }
}

export function recordModelUsage(
  storage: StorageLike | null | undefined,
  ref: ModelRef,
  now = Date.now(),
): Record<string, ModelUsageEntry> {
  const current = loadModelUsage(storage)
  const key = internalKey(ref)
  const prev = Object.prototype.hasOwnProperty.call(current, key) ? current[key] : undefined
  const safeNow = typeof now === 'number' && Number.isFinite(now) && now >= 0 ? now : 0
  const next: Record<string, ModelUsageEntry> = {
    ...current,
    [key]: {
      count: (prev ? prev.count : 0) + 1,
      lastUsedAt: safeNow,
    },
  }
  if (storage !== null && storage !== undefined) {
    try {
      storage.setItem(MODEL_USAGE_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage full or blocked: keep the in-memory value for this page.
    }
  }
  return next
}

export function usageFor(
  usageMap: Record<string, ModelUsageEntry>,
  ref: ModelRef,
): ModelUsageEntry {
  const key = internalKey(ref)
  if (Object.prototype.hasOwnProperty.call(usageMap, key)) return usageMap[key]
  return { count: 0, lastUsedAt: 0 }
}

export function sortFavoritesByUsage(
  available: readonly FavoriteAvailable[],
  usageMap: Record<string, ModelUsageEntry>,
): FavoriteAvailable[] {
  return available
    .map((item, index) => ({ item, index, usage: usageFor(usageMap, item.ref) }))
    .sort((a, b) => {
      if (b.usage.count !== a.usage.count) return b.usage.count - a.usage.count
      if (b.usage.lastUsedAt !== a.usage.lastUsedAt) return b.usage.lastUsedAt - a.usage.lastUsedAt
      return a.index - b.index
    })
    .map(entry => entry.item)
}

export function resolveEffectiveEffortForModel(
  model: ModelCatalogModel | undefined,
  remembered: Record<string, string | null>,
  ref: ModelRef,
  fallbackLabel?: string,
): { effortId: string | undefined; label: string | undefined; hasReasoning: boolean } {
  const hasReasoning = model?.reasoning !== undefined
  if (!hasReasoning) {
    return { effortId: undefined, label: undefined, hasReasoning: false }
  }
  const rememberedEffort = rememberedEffortFor(remembered, ref)
  let effortId: string | undefined
  if (rememberedEffort === null) {
    effortId = undefined
  } else if (typeof rememberedEffort === 'string') {
    effortId = model.reasoning!.efforts.some(e => e.id === rememberedEffort)
      ? rememberedEffort
      : model.reasoning!.defaultEffort
  } else {
    effortId = model.reasoning!.defaultEffort
  }
  return {
    effortId,
    label: effortLabelOf(model, effortId, fallbackLabel),
    hasReasoning: true,
  }
}

export function selectionEffortFor(
  model: ModelCatalogModel,
  providerId: string,
  remembered: Record<string, string | null>,
): string | undefined {
  return resolveEffectiveEffortForModel(model, remembered, {
    provider: providerId,
    model: model.id,
  }).effortId
}

export interface ModelSelectionLike {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

export function selectionForModel(
  model: ModelCatalogModel,
  providerId: string,
  remembered: Record<string, string | null>,
  effortOverride?: string,
): ModelSelectionLike {
  const effort = effortOverride !== undefined
    ? effortOverride
    : selectionEffortFor(model, providerId, remembered)
  const selection: { provider: string; model: string; reasoningEffort?: string } = {
    provider: providerId,
    model: model.id,
  }
  if (effort !== undefined && effort !== '') selection.reasoningEffort = effort
  return selection
}

const PROVIDER_DOT_COLORS = [
  '#3b82f6', '#10a37f', '#8b5cf6', '#f59e0b', '#ec4899',
  '#06b6d4', '#ef4444', '#84cc16', '#6366f1', '#14b8a6',
] as const

export function providerDotColor(providerId: string): string {
  let hash = 0
  for (let i = 0; i < providerId.length; i++) {
    hash = (hash * 31 + providerId.charCodeAt(i)) >>> 0
  }
  return PROVIDER_DOT_COLORS[hash % PROVIDER_DOT_COLORS.length]
}

export function computePopoverPosition(
  triggerRect: RectLike,
  viewport: { width: number; height: number },
  options: PopoverPositionOptions,
): PopoverPositionResult {
  const gap = options.gap ?? 8
  const margin = options.margin ?? 12
  const topSafe = options.topSafe ?? 12
  const minHeightAbove = options.minHeightAbove ?? 200

  const width = Math.min(options.desiredWidth, Math.max(240, viewport.width - margin * 2))
  const left = Math.round(Math.max(margin, Math.min(triggerRect.left, viewport.width - width - margin)))

  const spaceAbove = triggerRect.top - topSafe - gap
  const spaceBelow = viewport.height - triggerRect.bottom - margin - gap

  if (spaceAbove >= minHeightAbove || spaceAbove >= spaceBelow) {
    return {
      placement: 'above',
      left,
      width,
      bottom: Math.max(margin, Math.round(viewport.height - triggerRect.top + gap)),
      maxHeight: Math.max(160, Math.floor(Math.min(options.desiredHeight, spaceAbove))),
    }
  }

  return {
    placement: 'below',
    left,
    width,
    top: Math.max(margin, Math.round(triggerRect.bottom + gap)),
    maxHeight: Math.max(160, Math.floor(Math.min(options.desiredHeight, spaceBelow))),
  }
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
