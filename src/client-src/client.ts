/**
 * @aiwayds/dsh-model-favor browser half.
 *
 * Shadows the composer model seat (`conversation.input.model`, priority -10)
 * and the `/model` popup contribution with:
 *  - a model picker anchored directly above the model trigger;
 *  - an adjacent Keycap-F Favor button (between the model trigger and the
 *    host's voice-input activity button) opening a separate Favor Models
 *    popover, sorted by usage frequency;
 *  - auto-save for every change; the model picker stays open on model click
 *    until the user clicks Done (完成), ×, Esc, or outside.
 *
 * Built as a classic `__ModuleLoader__.load` registration; only `react` and
 * `react-dom` are required from the host, `../core` is inlined by the build.
 */
declare function require(name: string): any

import {
  FAVORITES_STORAGE_KEY,
  MODEL_EFFORTS_STORAGE_KEY,
  MODEL_USAGE_STORAGE_KEY,
  SHADOW_PRIORITY,
  computePopoverPosition,
  effortChoicesFor,
  effortLabelOf,
  filterModels,
  formatModelWithEffort,
  installModelCommandOverride,
  loadFavorites,
  loadModelUsage,
  modelKey,
  modelSelectableAddress,
  partitionFavorites,
  pickerGroups,
  providerDotColor,
  recordModelUsage,
  rememberedEffortFor,
  rememberedEffortsLoad,
  rememberedEffortSet,
  resolveEffectiveEffortForModel,
  resolveInitialProviderId,
  sameModel,
  saveFavorites,
  selectionEffortFor,
  selectionForModel,
  toggleFavorite,
  usageFor,
} from '../core'

const React = require('react')
const ReactDOM = require('react-dom')
const h = React.createElement
const { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } = React
const createPortal = ReactDOM.createPortal

const NS = 'dshModelFavor'
const STYLE_ID = 'dsh-model-favor-styles'
const ALL_PROVIDERS_ID = '__all__'

const zh: Record<string, string> = {
  'panel.title': '选择模型',
  'favorites': '收藏',
  'favorites.empty': '暂无收藏，点击模型右侧 ☆ 或右键模型即可收藏',
  'favorites.section': '已收藏模型',
  'favorites.expand': '展开收藏',
  'favorites.collapse': '折叠收藏',
  'providers.title': 'Provider',
  'providers.all': '全部',
  'models.title': '模型',
  'search.placeholder': '搜索模型…',
  'search.clear': '清除搜索',
  'search.empty': '没有匹配的模型',
  'empty.models': '暂无可用模型',
  'effort.label': 'Think Level',
  'effort.none': '该模型未提供 Think Level',
  'effort.providerDefault': 'Default',
  'effort.unavailable': '当前不可用',
  'action.close': '关闭',
  'action.done': '完成',
  'action.retry': '重试',
  'hint.bar': '点击立即生效并自动保存 · 点完成或 Esc 关闭',
  'hint.favorite': '点击星标收藏 / 取消收藏',
  'error.action': '模型操作失败：{message}',
  'error.sessionInUse': '当前会话已被占用，请退出其他正在运行的 DSH 后重试',
  'warning.groupLoad': '{name} 加载失败：{message}',
  'star.add': '收藏模型',
  'star.remove': '取消收藏',
  'unavailable.tag': '不可用',
  'toast.favorited': '已收藏 {name}',
  'toast.unfavorited': '已取消收藏 {name}',
  'toast.switched': '已切换至 {name}',
  'toast.effortSaved': 'Think Level 已设为 {name}',
  'status.loading': '正在加载模型…',
  'trigger.fallback': '请选择模型',
  'trigger.loading': '正在加载模型…',
  'trigger.aria': '选择模型，当前 {model}',
  'menu.aria': '模型与 Think Level',
  'favor.title': 'Favor Models',
  'favor.subtitle': '常用模型 · 按使用频率排序',
  'favor.autoSaved': '已自动保存',
  'favor.openAria': '打开 Favor Models 常用模型',
  'favor.search': '搜索收藏模型或 Provider…',
  'favor.searchAdd': '搜索全部模型或 Provider…',
  'favor.add': '+ 添加收藏模型',
  'favor.back': '← 返回常用列表',
  'favor.current': '当前使用',
  'favor.usage': '使用 {count} 次',
  'favor.pickTitle': '切换到 {name}',
  'favor.empty.title': '还没有收藏模型',
  'favor.empty.text': '在「添加收藏模型」里点星标，常用模型会按使用频率排在这里',
  'favor.empty.action': '去添加模型',
  'favor.search.empty': '没有匹配的收藏模型',
  'favor.addEmpty': '没有匹配的模型',
  'favor.effort.aria': '修改 Think Level，立即生效',
}

const en: Record<string, string> = {
  'panel.title': 'Select model',
  'favorites': 'Favorites',
  'favorites.empty': 'No favorites yet. Click the star beside a model or right-click it to add one.',
  'favorites.section': 'Favorited models',
  'favorites.expand': 'Expand favorites',
  'favorites.collapse': 'Collapse favorites',
  'providers.title': 'Providers',
  'providers.all': 'All',
  'models.title': 'Models',
  'search.placeholder': 'Search models…',
  'search.clear': 'Clear search',
  'search.empty': 'No matching models',
  'empty.models': 'No models available',
  'effort.label': 'Think Level',
  'effort.none': 'Think Level unavailable for this model',
  'effort.providerDefault': 'Default',
  'effort.unavailable': 'Currently unavailable',
  'action.close': 'Close',
  'action.done': 'Done',
  'action.retry': 'Retry',
  'hint.bar': 'Click to apply immediately and auto-save · Done or Esc to close',
  'hint.favorite': 'Click the star to favorite / unfavorite',
  'error.action': 'Model operation failed: {message}',
  'error.sessionInUse': 'This session is in use by another running DSH instance; quit it and retry',
  'warning.groupLoad': '{name} failed to load: {message}',
  'star.add': 'Add to favorites',
  'star.remove': 'Remove from favorites',
  'unavailable.tag': 'Unavailable',
  'toast.favorited': 'Added {name} to favorites',
  'toast.unfavorited': 'Removed {name} from favorites',
  'toast.switched': 'Switched to {name}',
  'toast.effortSaved': 'Think Level set to {name}',
  'status.loading': 'Loading models…',
  'trigger.fallback': 'Select model',
  'trigger.loading': 'Loading models…',
  'trigger.aria': 'Select model, current {model}',
  'menu.aria': 'Model and Think Level',
  'favor.title': 'Favor Models',
  'favor.subtitle': 'Frequent models · sorted by usage',
  'favor.autoSaved': 'Auto-saved',
  'favor.openAria': 'Open Favor Models',
  'favor.search': 'Search favorite models or providers…',
  'favor.searchAdd': 'Search all models or providers…',
  'favor.add': '+ Add favorite model',
  'favor.back': '← Back to favorites',
  'favor.current': 'Current',
  'favor.usage': '{count} uses',
  'favor.pickTitle': 'Switch to {name}',
  'favor.empty.title': 'No favorite models yet',
  'favor.empty.text': 'Star models under "Add favorite model"; frequent ones are ranked here by usage',
  'favor.empty.action': 'Add models',
  'favor.search.empty': 'No matching favorite models',
  'favor.addEmpty': 'No matching models',
  'favor.effort.aria': 'Change Think Level, applies immediately',
}

function getStorage(): any {
  try {
    return (globalThis as any).localStorage ?? null
  } catch {
    return null
  }
}

function createFavoritesStore() {
  let list = loadFavorites(getStorage())
  const subs = new Set<() => void>()
  const emit = () => {
    subs.forEach(fn => {
      try { fn() } catch { /* subscriber error must not break others */ }
    })
  }
  return {
    getSnapshot(): typeof list { return list },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => { subs.delete(fn) }
    },
    has(ref: any) { return list.some(item => sameModel(item, ref)) },
    toggle(ref: any, label: string): boolean {
      const wasFavorite = list.some(item => sameModel(item, ref))
      list = toggleFavorite(list, ref)
      saveFavorites(getStorage(), list)
      emit()
      return !wasFavorite
    },
    reload() {
      list = loadFavorites(getStorage())
      emit()
    },
  }
}

function createRememberedStore() {
  let cache: Record<string, string | null> = rememberedEffortsLoad(getStorage())
  const subs = new Set<() => void>()
  const emit = () => {
    subs.forEach(fn => {
      try { fn() } catch { /* ignore */ }
    })
  }
  return {
    getSnapshot(): Record<string, string | null> { return cache },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => { subs.delete(fn) }
    },
    set(ref: any, effortId: string | undefined) {
      cache = rememberedEffortSet(getStorage(), ref, effortId)
      emit()
    },
    reload() {
      cache = rememberedEffortsLoad(getStorage())
      emit()
    },
  }
}

function createUsageStore() {
  let cache = loadModelUsage(getStorage())
  const subs = new Set<() => void>()
  const emit = () => {
    subs.forEach(fn => {
      try { fn() } catch { /* ignore */ }
    })
  }
  return {
    getSnapshot() { return cache },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => { subs.delete(fn) }
    },
    record(ref: any) {
      cache = recordModelUsage(getStorage(), ref)
      emit()
      return cache
    },
    reload() {
      cache = loadModelUsage(getStorage())
      emit()
    },
  }
}

function createCommandOverlayStore() {
  let state: { sessionId: string | null; seq: number } = { sessionId: null, seq: 0 }
  const subs = new Set<() => void>()
  const emit = () => { subs.forEach(fn => { try { fn() } catch { /* ignore */ } }) }
  return {
    getSnapshot() { return state },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => { subs.delete(fn) }
    },
    open(sessionId: any) {
      state = { sessionId: sessionId === undefined || sessionId === null ? null : String(sessionId), seq: state.seq + 1 }
      emit()
      try {
        window.dispatchEvent(new CustomEvent('dsh-model-favor:close-popovers'))
      } catch { /* ignore */ }
    },
    close() {
      if (state.sessionId === null) return
      state = { sessionId: null, seq: state.seq }
      emit()
    },
  }
}

const favoritesStore = createFavoritesStore()
const rememberedStore = createRememberedStore()
const usageStore = createUsageStore()
const commandOverlayStore = createCommandOverlayStore()

function StarIcon(props: any) {
  const filled = props.filled === true
  const size = props.size ?? 16
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false',
    style: { display: 'block' },
  }, h('path', {
    d: 'M12 2.2l3.09 6.26L22 9.4l-5 4.87 1.18 6.85L12 17.9l-6.18 3.22L7 14.27 2 9.4l6.91-.94L12 2.2z',
    fill: filled ? '#E8A317' : 'none',
    stroke: filled ? '#B57B00' : 'currentColor',
    strokeWidth: filled ? 1.2 : 1.6,
    strokeLinejoin: 'round',
  }))
}

function KeycapFIcon(props: any) {
  const size = props.size ?? 16
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false',
    'data-mf-keycap': '', style: { display: 'block' },
  },
    h('rect', { x: 3.4, y: 3.2, width: 17.2, height: 16.2, rx: 4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }),
    h('path', { d: 'M7.2 20.4h9.6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }),
    h('text', {
      x: 12, y: 15.1, textAnchor: 'middle', fontFamily: 'ui-sans-serif,system-ui,-apple-system,sans-serif',
      fontSize: 10.5, fontWeight: 800, fill: 'currentColor',
    }, 'F'))
}

function CheckIcon(props: any) {
  const size = props.size ?? 14
  return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false', style: { display: 'block' } },
    h('path', { d: 'M4.5 12.5l5 5 10-11', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

function ModelsIcon() {
  return h('svg', { viewBox: '0 0 24 24', width: 15, height: 15, 'aria-hidden': 'true', focusable: 'false', style: { display: 'block' } },
    h('rect', { x: 3, y: 4, width: 7, height: 7, rx: 1.6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
    h('rect', { x: 14, y: 4, width: 7, height: 7, rx: 1.6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
    h('rect', { x: 3, y: 13, width: 7, height: 7, rx: 1.6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
    h('rect', { x: 14, y: 13, width: 7, height: 7, rx: 1.6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }))
}

function ChevronIcon(props: any) {
  return h('svg', { viewBox: '0 0 24 24', width: 13, height: 13, 'aria-hidden': 'true', focusable: 'false', style: { display: 'block', transform: props.open ? 'rotate(180deg)' : 'none', transition: 'transform 120ms ease' } },
    h('path', { d: 'M6 9l6 6 6-6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

function Spinner() {
  return h('span', {
    'aria-hidden': 'true',
    style: { display: 'inline-block', width: 12, height: 12, borderRadius: '50%', border: '2px solid currentColor', borderTopColor: 'transparent', animation: 'mf-spin 0.8s linear infinite' },
  })
}

const CSS = `
.mf-seat, .mf-menu, .mf-modal-card, .mf-effort-menu {
  --mf-bg: var(--dsw-alias-bg-layer-1, #ffffff);
  --mf-bg-soft: var(--dsw-alias-bg-layer-2, #f5f6f8);
  --mf-surface: var(--dsw-alias-bg-module-platform, #ffffff);
  --mf-fg: var(--dsw-alias-label-primary, #1b2026);
  --mf-fg-2: var(--dsw-alias-label-secondary, #48525c);
  --mf-muted: var(--dsw-alias-label-tertiary, #6b7682);
  --mf-border: var(--dsw-alias-border-l1, rgba(20, 33, 43, 0.14));
  --mf-border-soft: var(--dsw-alias-border-l4, rgba(20, 33, 43, 0.08));
  --mf-hover: var(--dsw-alias-interactive-bg-hover, rgba(20, 33, 43, 0.06));
  --mf-active: var(--dsw-alias-interactive-bg-active, rgba(20, 33, 43, 0.10));
  --mf-accent: var(--dsw-alias-button-info-fill, #0b6bcb);
  --mf-accent-fg: var(--dsw-alias-label-on-color, #ffffff);
  --mf-accent-soft: color-mix(in srgb, var(--mf-accent) 13%, transparent);
  --mf-green: #0f7b4f;
  --mf-green-soft: rgba(15, 123, 79, 0.12);
  --mf-gold: #d99400;
  --mf-danger: var(--dsw-alias-state-error-primary, #b3261e);
  --mf-warn: var(--dsw-alias-state-warn-label, #8a5a00);
  --mf-radius: var(--dsw-radius-md, 8px);
}
body[data-ds-dark-theme] .mf-seat,
body[data-ds-dark-theme] .mf-menu,
body[data-ds-dark-theme] .mf-modal-card,
body[data-ds-dark-theme] .mf-effort-menu {
  --mf-bg: var(--dsw-alias-bg-layer-1, #181c20);
  --mf-bg-soft: var(--dsw-alias-bg-layer-2, #20262c);
  --mf-surface: var(--dsw-alias-bg-module-platform, #181c20);
  --mf-fg: var(--dsw-alias-label-primary, #e8eef2);
  --mf-fg-2: var(--dsw-alias-label-secondary, #b7c3cb);
  --mf-muted: var(--dsw-alias-label-tertiary, #8b98a3);
  --mf-border: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.16));
  --mf-border-soft: var(--dsw-alias-border-l4, rgba(255, 255, 255, 0.08));
  --mf-hover: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.07));
  --mf-active: var(--dsw-alias-interactive-bg-active, rgba(255, 255, 255, 0.12));
  --mf-accent: var(--dsw-alias-button-info-fill, #4c9aff);
  --mf-accent-fg: var(--dsw-alias-label-on-color, #08131f);
  --mf-accent-soft: color-mix(in srgb, var(--mf-accent) 18%, transparent);
  --mf-green: #45d99a;
  --mf-green-soft: rgba(69, 217, 154, 0.14);
  --mf-gold: #e8a317;
}
@keyframes mf-spin { to { transform: rotate(360deg); } }
@keyframes mf-pop-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes mf-save-flash {
  0% { transform: scale(1); }
  30% { transform: scale(1.08); box-shadow: 0 0 0 4px var(--mf-green-soft); }
  100% { transform: scale(1); }
}

/* ---------- composer seat: model trigger + adjacent Keycap-F Favor button ---------- */
.mf-seat { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.mf-trigger {
  display: flex; align-items: center; gap: 4px; min-width: 0;
  max-width: 380px; height: 28px; padding: 0 4px 0 8px;
  border: none; border-radius: var(--dsw-radius-sm, 6px); outline: none;
  background: transparent; color: var(--dsw-alias-label-secondary, #48525c);
  font-size: 13px; line-height: 20px; font-weight: 400; cursor: pointer;
}
.mf-trigger:hover:not(:disabled) { background: var(--mf-hover, var(--dsw-alias-interactive-bg-hover, rgba(20,33,43,.06))); }
.mf-trigger:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #0b6bcb)); }
.mf-trigger:disabled { color: var(--dsw-alias-label-dimmed, var(--mf-muted)); cursor: default; }
.mf-trigger-icon { display: var(--dsh-composer-model-icon-display, none); flex: 0 0 auto; line-height: 0; }
.mf-trigger-label, .mf-trigger-effort-sep, .mf-trigger-effort {
  display: var(--dsh-composer-model-text-display, block);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mf-trigger-label { flex: 0 1 auto; }
.mf-trigger-effort-sep { flex: 0 0 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); }
.mf-trigger-effort { flex: 0 1000 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); font-weight: 600; }
.mf-trigger-chevron { flex: 0 0 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); display: inline-flex; align-items: center; }
.mf-trigger-spinner { flex: 0 0 auto; display: inline-flex; color: var(--dsw-alias-label-caption, var(--mf-muted)); }
.mf-fav-btn {
  flex: 0 0 auto; width: 28px; height: 28px; padding: 0; border: none; border-radius: 7px;
  display: inline-flex; align-items: center; justify-content: center;
  background: transparent; color: var(--dsw-alias-label-secondary, #48525c); cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
.mf-fav-btn:hover:not(:disabled) { background: var(--mf-hover, var(--dsw-alias-interactive-bg-hover, rgba(20,33,43,.06))); }
.mf-fav-btn:focus-visible { outline: 2px solid var(--mf-accent, #0b6bcb); outline-offset: 1px; }
.mf-fav-btn:disabled { opacity: 0.55; cursor: default; }
.mf-fav-btn-active { background: var(--mf-accent-soft, rgba(11,107,203,.10)); color: var(--mf-accent, #0b6bcb); }

/* ---------- popover surface (fixed above the model button, positioned inline) ---------- */
.mf-menu {
  box-sizing: border-box; position: fixed; z-index: 1100;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--mf-bg); border: 1px solid var(--mf-border);
  border-radius: var(--dsw-radius-lg, 14px);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(15,23,42,.2));
  color: var(--mf-fg);
  outline: none; animation: mf-pop-in 120ms ease-out;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
}
.mf-modal-backdrop {
  position: fixed; inset: 0; z-index: 1150;
  display: flex; align-items: center; justify-content: center;
  padding: 16px; background: rgba(10, 14, 20, 0.42);
}
.mf-modal-card {
  box-sizing: border-box;
  width: min(720px, calc(100vw - 32px));
  height: min(520px, calc(100dvh - 48px));
  min-height: 300px;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(20,33,43,.14));
  border-radius: var(--dsw-radius-lg, 14px);
  box-shadow: var(--dsw-elevation-prominent, 0 24px 64px rgba(15,23,42,.28));
  color: var(--dsw-alias-label-primary, #1b2026);
  outline: none; animation: mf-pop-in 120ms ease-out;
  --mf-bg: var(--dsw-alias-bg-layer-1, #ffffff);
  --mf-bg-soft: var(--dsw-alias-bg-layer-2, #f5f6f8);
  --mf-surface: var(--dsw-alias-bg-module-platform, #ffffff);
  --mf-fg: var(--dsw-alias-label-primary, #1b2026);
  --mf-fg-2: var(--dsw-alias-label-secondary, #48525c);
  --mf-muted: var(--dsw-alias-label-tertiary, #6b7682);
  --mf-border: var(--dsw-alias-border-l1, rgba(20, 33, 43, 0.14));
  --mf-border-soft: var(--dsw-alias-border-l4, rgba(20, 33, 43, 0.08));
  --mf-hover: var(--dsw-alias-interactive-bg-hover, rgba(20, 33, 43, 0.06));
  --mf-active: var(--dsw-alias-interactive-bg-active, rgba(20, 33, 43, 0.10));
  --mf-accent: var(--dsw-alias-button-info-fill, #0b6bcb);
  --mf-accent-fg: var(--dsw-alias-label-on-color, #ffffff);
  --mf-accent-soft: color-mix(in srgb, var(--mf-accent) 13%, transparent);
  --mf-green: #0f7b4f;
  --mf-green-soft: rgba(15, 123, 79, 0.12);
  --mf-gold: #d99400;
  --mf-danger: var(--dsw-alias-state-error-primary, #b3261e);
  --mf-warn: var(--dsw-alias-state-warn-label, #8a5a00);
}
body[data-ds-dark-theme] .mf-menu,
body[data-ds-dark-theme] .mf-modal-card {
  background: var(--dsw-alias-bg-layer-1, #181c20);
  border-color: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.16));
  color: var(--dsw-alias-label-primary, #e8eef2);
  --mf-bg: var(--dsw-alias-bg-layer-1, #181c20);
  --mf-bg-soft: var(--dsw-alias-bg-layer-2, #20262c);
  --mf-fg: var(--dsw-alias-label-primary, #e8eef2);
  --mf-fg-2: var(--dsw-alias-label-secondary, #b7c3cb);
  --mf-muted: var(--dsw-alias-label-tertiary, #8b98a3);
  --mf-border: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.16));
  --mf-border-soft: var(--dsw-alias-border-l4, rgba(255, 255, 255, 0.08));
  --mf-hover: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.07));
  --mf-active: var(--dsw-alias-interactive-bg-active, rgba(255, 255, 255, 0.12));
  --mf-accent: var(--dsw-alias-button-info-fill, #4c9aff);
  --mf-accent-fg: var(--dsw-alias-label-on-color, #08131f);
  --mf-accent-soft: color-mix(in srgb, var(--mf-accent) 18%, transparent);
  --mf-green: #45d99a;
  --mf-green-soft: rgba(69, 217, 154, 0.14);
  --mf-gold: #e8a317;
}

.mf-panel {
  box-sizing: border-box;
  display: flex; flex-direction: column;
  width: 100%; height: 100%; min-height: 0; max-height: 100%; flex: 1 1 auto;
  background: var(--mf-bg); color: var(--mf-fg);
  font-size: 13px; line-height: 1.45;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
.mf-panel *, .mf-panel *::before, .mf-panel *::after { box-sizing: border-box; }
.mf-fpage *, .mf-fpage *::before, .mf-fpage *::after { box-sizing: border-box; }

.mf-header { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--mf-border-soft); flex: 0 0 auto; }
.mf-header-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mf-title-wrap { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mf-title { font-size: 14px; font-weight: 650; letter-spacing: .01em; color: var(--mf-fg); }
.mf-current-summary { font-size: 12px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-header-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.mf-autosave {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600;
  color: var(--mf-green); background: var(--mf-green-soft); border-radius: 999px;
  padding: 3px 8px; white-space: nowrap;
}
.mf-autosave::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.mf-autosave-flash { animation: mf-save-flash .85s ease; }
.mf-btn-close { width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 7px; background: transparent; color: var(--mf-muted); font-size: 18px; line-height: 1; cursor: pointer; }
.mf-btn-close:hover { background: var(--mf-hover); color: var(--mf-fg); }
.mf-btn-done {
  height: 26px; display: inline-flex; align-items: center; justify-content: center;
  padding: 0 12px; border: 1px solid var(--mf-accent); border-radius: 7px;
  background: var(--mf-bg); color: var(--mf-accent); font-size: 12px; font-weight: 600;
  line-height: 1; cursor: pointer; font-family: inherit; white-space: nowrap;
}
.mf-btn-done:hover { background: var(--mf-accent-soft); }
.mf-btn-close:focus-visible, .mf-btn:focus-visible, .mf-btn-done:focus-visible { outline: 2px solid var(--mf-accent); outline-offset: 1px; }

.mf-search-row { position: relative; display: flex; align-items: center; flex: 0 0 auto; }
.mf-search { width: 100%; height: 30px; padding: 5px 30px 5px 10px; border: 1px solid var(--mf-border-soft); border-radius: 8px; background: var(--mf-bg-soft); color: var(--mf-fg); font-size: 12px; outline: none; }
.mf-search::placeholder { color: var(--mf-muted); }
.mf-search:focus { border-color: var(--mf-accent); box-shadow: 0 0 0 2px var(--mf-accent-soft); }
.mf-search-clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 22px; height: 22px; border: none; border-radius: 50%; background: transparent; color: var(--mf-muted); font-size: 15px; line-height: 1; cursor: pointer; }
.mf-search-clear:hover { background: var(--mf-hover); color: var(--mf-fg); }

.mf-body { display: flex; flex: 1 1 auto; min-height: 0; }
.mf-providers { flex: 0 0 172px; width: 172px; display: flex; flex-direction: column; gap: 2px; padding: 8px 6px; border-right: 1px solid var(--mf-border-soft); background: var(--mf-bg-soft); overflow-y: auto; }
.mf-prov-item {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px;
  padding: 5px 8px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--mf-fg-2); font-size: 12.5px; text-align: left; cursor: pointer; font-family: inherit;
}
.mf-prov-item:hover { background: var(--mf-hover); color: var(--mf-fg); }
.mf-prov-item.mf-prov-selected { background: var(--mf-active); color: var(--mf-fg); font-weight: 600; border-color: var(--mf-border-soft); }
.mf-prov-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--mf-accent); }
.mf-prov-name { flex: 1 1 auto; min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 1.3; }
.mf-prov-count { flex: 0 0 auto; min-width: 18px; text-align: center; font-size: 10.5px; line-height: 16px; color: var(--mf-muted); background: var(--mf-bg); border: 1px solid var(--mf-border-soft); border-radius: 999px; padding: 0 5px; }
.mf-prov-divider { height: 1px; margin: 4px 4px; background: var(--mf-border-soft); flex: 0 0 auto; }

.mf-models-col { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.mf-models-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 12px 10px; display: flex; flex-direction: column; gap: 3px; }

.mf-models-list { display: flex; flex-direction: column; gap: 3px; }
.mf-model-row { display: flex; align-items: center; gap: 2px; border: 1px solid transparent; border-radius: 8px; padding: 0 4px 0 0; }
.mf-model-row:hover { background: var(--mf-hover); }
.mf-model-row[data-selected="true"] { background: var(--mf-active); border-color: var(--mf-border-soft); }
.mf-model-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-height: 38px; padding: 5px 8px; border: none; border-radius: 8px; background: transparent; color: var(--mf-fg); font-size: 13px; text-align: left; cursor: pointer; font-family: inherit; }
.mf-model-main:disabled { cursor: default; opacity: 0.6; }
.mf-model-line { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.mf-model-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-model-row[data-selected="true"] .mf-model-name { font-weight: 600; }
.mf-model-dot { color: var(--mf-muted); font-size: 12px; flex: none; }
.mf-model-eff-inline { flex: none; font-size: 12px; color: var(--mf-fg-2); font-weight: 600; }
.mf-model-badge { flex: 0 0 auto; font-size: 10px; line-height: 15px; padding: 0 5px; border-radius: 4px; border: 1px solid var(--mf-border); color: var(--mf-muted); }
.mf-model-sub { flex: 0 0 auto; max-width: 100%; font-size: 11px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-model-check { flex: 0 0 auto; width: 16px; display: inline-flex; align-items: center; justify-content: center; color: var(--mf-accent); }
.mf-star-btn { flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 7px; background: transparent; color: var(--mf-muted); cursor: pointer; opacity: 0.75; transition: opacity 120ms ease, background 120ms ease; }
.mf-star-btn:hover { background: var(--mf-hover); opacity: 1; color: var(--mf-gold); }
.mf-model-row:hover .mf-star-btn, .mf-star-btn:focus-visible, .mf-star-btn[aria-pressed="true"], .mf-fav-row .mf-star-btn { opacity: 1; color: var(--mf-gold); }
.mf-star-btn:focus-visible { outline: 2px solid var(--mf-accent); outline-offset: 1px; }

.mf-think-bar { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px 9px; border-top: 1px solid var(--mf-border-soft); background: var(--mf-bg-soft); }
.mf-think-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mf-think-label { flex: 0 0 auto; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--mf-muted); }
.mf-effort-current { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; padding: 3px 12px; border-radius: 999px; background: var(--mf-accent); color: var(--mf-accent-fg); font-size: 12.5px; font-weight: 750; line-height: 18px; letter-spacing: .01em; white-space: nowrap; box-shadow: 0 1px 3px rgba(0, 0, 0, .18); }
.mf-effort-current-none { background: var(--mf-bg); color: var(--mf-muted); font-weight: 500; box-shadow: none; border: 1px solid var(--mf-border-soft); }
.mf-think-summary { flex: 1 1 auto; min-width: 0; margin-left: auto; text-align: right; font-size: 12px; color: var(--mf-fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-effort-options { display: flex; flex-wrap: wrap; gap: 6px; }
.mf-effort-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 11px; border-radius: 999px; border: 1px solid var(--mf-border); background: var(--mf-bg); color: var(--mf-fg-2); font-size: 12px; line-height: 16px; cursor: pointer; transition: background 100ms ease, color 100ms ease; font-family: inherit; }
.mf-effort-chip:hover:not(:disabled) { background: var(--mf-hover); color: var(--mf-fg); }
.mf-effort-chip-active { background: var(--mf-accent); border-color: var(--mf-accent); color: var(--mf-accent-fg); font-weight: 700; }
.mf-effort-chip-active:hover:not(:disabled) { background: var(--mf-accent); color: var(--mf-accent-fg); }
.mf-effort-chip:disabled { opacity: 0.55; cursor: default; }
.mf-hint-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 10.5px; color: var(--mf-muted); }

.mf-error, .mf-warning { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 7px; font-size: 11.5px; line-height: 16px; flex: 0 0 auto; margin: 8px 12px 0; }
.mf-error { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(179, 38, 30, 0.12)); color: var(--mf-danger); }
.mf-warning { background: var(--mf-bg-soft); color: var(--mf-warn); border: 1px solid var(--mf-border-soft); }
.mf-retry { flex: 0 0 auto; border: none; background: transparent; color: inherit; font-weight: 650; padding: 0; cursor: pointer; text-decoration: underline; }
.mf-status, .mf-empty { padding: 18px 6px; color: var(--mf-muted); font-size: 12.5px; text-align: center; }
.mf-toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 1400; padding: 7px 14px; border-radius: 999px; background: #1f2933; color: #ffffff; font-size: 12px; box-shadow: 0 8px 24px rgba(0, 0, 0, .28); pointer-events: none; white-space: nowrap; max-width: calc(100vw - 24px); overflow: hidden; text-overflow: ellipsis; }
body[data-ds-dark-theme] .mf-toast { background: #e8eef4; color: #14181d; }

/* ---------- Favor Models page (independent popover content) ---------- */
.mf-fpage {
  display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; width: 100%; height: 100%;
  background: var(--mf-bg); color: var(--mf-fg); font-size: 13px; line-height: 1.45; text-align: left;
  -webkit-font-smoothing: antialiased;
}
.mf-fp-header { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px 9px 16px; }
.mf-fp-title-wrap { display: flex; align-items: center; gap: 9px; min-width: 0; }
.mf-fp-icon { flex: 0 0 auto; width: 32px; height: 32px; border-radius: 9px; background: var(--mf-accent-soft); color: var(--mf-accent); display: inline-flex; align-items: center; justify-content: center; }
.mf-fp-title { font-size: 15px; font-weight: 750; line-height: 1.25; }
.mf-fp-sub { font-size: 11.5px; color: var(--mf-muted); margin-top: 1px; }
.mf-fp-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 0 14px 9px 16px; border-bottom: 1px solid var(--mf-border-soft); }
.mf-fp-search { position: relative; flex: 1 1 auto; min-width: 0; display: flex; align-items: center; }
.mf-add-btn { flex: 0 0 auto; height: 30px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--mf-accent); background: var(--mf-accent-soft); color: var(--mf-accent); font-size: 12.5px; font-weight: 650; font-family: inherit; cursor: pointer; white-space: nowrap; }
.mf-add-btn:hover { filter: brightness(1.04); }
.mf-add-btn:focus-visible, .mf-back-btn:focus-visible, .mf-effort-pill:focus-visible, .mf-effort-option:focus-visible, .mf-fav-main:focus-visible, .mf-add-star:focus-visible { outline: 2px solid var(--mf-accent); outline-offset: 1px; }
.mf-back-btn { flex: 0 0 auto; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--mf-border); background: transparent; color: var(--mf-fg); font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; white-space: nowrap; }
.mf-back-btn:hover { background: var(--mf-hover); }

.mf-fav-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 14px 14px; display: flex; flex-direction: column; gap: 8px; }
.mf-fav-row {
  position: relative; display: grid;
  grid-template-columns: 26px minmax(120px, 1fr) minmax(160px, 1.15fr) auto;
  align-items: center; gap: 8px; padding: 10px 10px 10px 8px;
  border: 1px solid var(--mf-border-soft); border-radius: 12px; background: var(--mf-bg);
}
.mf-fav-row:hover { border-color: var(--mf-border); background: var(--mf-bg-soft); }
.mf-fav-row-current { border-color: var(--mf-accent); box-shadow: inset 3px 0 0 var(--mf-accent); background: var(--mf-bg-soft); }
.mf-fav-row-unavailable { opacity: 0.75; border-style: dashed; }
.mf-fav-rank {
  width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  font-size: 11.5px; font-weight: 800; color: var(--mf-muted); background: var(--mf-bg-soft); border: 1px solid var(--mf-border-soft); flex: none;
}
.mf-rank-1 { background: rgba(232, 163, 23, .18); color: #b57b00; }
.mf-rank-2 { background: rgba(120, 134, 150, .18); color: #5d6b7a; }
.mf-rank-3 { background: rgba(196, 122, 66, .18); color: #a55a22; }
body[data-ds-dark-theme] .mf-rank-1 { color: #f0b63c; }
body[data-ds-dark-theme] .mf-rank-2 { color: #a9b7c4; }
body[data-ds-dark-theme] .mf-rank-3 { color: #d9925c; }

.mf-fav-main {
  min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  padding: 2px 3px; border: none; border-radius: 6px; background: transparent; color: var(--mf-fg);
  font-family: inherit; text-align: left; cursor: pointer;
}
.mf-fav-main:hover:not(:disabled) .mf-fav-name-text { color: var(--mf-accent); }
.mf-fav-main:disabled { cursor: default; }
.mf-fav-main-disabled { cursor: default; }
.mf-fav-name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; max-width: 100%; font-size: 14px; font-weight: 680; line-height: 1.25; }
.mf-fav-name-text { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-current-badge { flex: 0 0 auto; font-size: 10.5px; font-weight: 700; color: var(--mf-green); background: var(--mf-green-soft); border-radius: 999px; padding: 1px 6px; white-space: nowrap; }
.mf-fav-id { max-width: 100%; font-size: 11px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-fav-meta { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.mf-provider-pill {
  display: inline-flex; align-items: flex-start; gap: 5px; max-width: 100%; min-width: 0;
  font-size: 12px; color: var(--mf-fg-2); background: var(--mf-bg-soft); border: 1px solid var(--mf-border-soft);
  border-radius: 10px; padding: 2px 8px 2px 7px;
}
.mf-pdot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; margin-top: 5px; }
.mf-provider-pill-name { min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 1.3; }
.mf-fav-usage { display: flex; align-items: center; gap: 6px; padding-left: 3px; font-size: 11px; color: var(--mf-muted); white-space: nowrap; }
.mf-usage-bar { flex: 0 0 auto; width: 44px; height: 4px; border-radius: 2px; background: var(--mf-bg-soft); border: 1px solid var(--mf-border-soft); overflow: hidden; }
.mf-usage-bar i { display: block; height: 100%; border-radius: 2px; background: linear-gradient(90deg, var(--mf-accent), #8b5cf6); }
.mf-fav-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.mf-effort-pill {
  display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 8px;
  border-radius: 9px; border: 1px solid var(--mf-accent); background: var(--mf-accent-soft); color: var(--mf-fg);
  font-size: 12px; font-weight: 650; font-family: inherit; cursor: pointer; white-space: nowrap;
}
.mf-effort-pill:hover:not(:disabled) { filter: brightness(1.05); }
.mf-effort-pill:disabled { opacity: 0.6; cursor: default; }
.mf-effort-pill[aria-expanded="true"] { box-shadow: 0 0 0 3px var(--mf-accent-soft); }
.mf-effort-prefix { font-size: 8.5px; font-weight: 800; letter-spacing: .07em; color: var(--mf-accent); }
.mf-effort-val { text-transform: capitalize; }
.mf-effort-caret { font-size: 10px; color: var(--mf-muted); }

.mf-effort-menu {
  position: fixed; z-index: 1300; display: flex; flex-direction: column; gap: 2px;
  padding: 6px; background: var(--mf-bg); border: 1px solid var(--mf-border);
  border-radius: 12px; box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(15,23,42,.2));
  box-sizing: border-box;
}
.mf-effort-option {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  border: none; background: transparent; color: var(--mf-fg); font-family: inherit;
  font-size: 12.5px; padding: 6px 9px; border-radius: 8px; cursor: pointer; text-align: left; white-space: nowrap;
}
.mf-effort-option:hover { background: var(--mf-hover); }
.mf-effort-option-active { background: var(--mf-accent-soft); color: var(--mf-accent); font-weight: 700; }

.mf-add-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 10px 8px 12px; border: 1px solid var(--mf-border-soft); border-radius: 12px; background: var(--mf-bg);
}
.mf-add-row:hover { border-color: var(--mf-border); background: var(--mf-bg-soft); }
.mf-add-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mf-add-name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; font-weight: 650; }
.mf-fav-tag { flex: none; font-size: 10px; font-weight: 700; color: var(--mf-gold); background: rgba(217, 148, 0, .14); border-radius: 999px; padding: 1px 6px; }
.mf-add-sub { font-size: 11px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.mf-fp-empty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 26px 16px 30px; text-align: center; color: var(--mf-muted); }
.mf-empty-art { width: 42px; height: 42px; border-radius: 13px; background: var(--mf-bg-soft); color: var(--mf-muted); display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--mf-border-soft); }
.mf-empty-title { font-size: 13.5px; font-weight: 650; color: var(--mf-fg); }
.mf-empty-text { max-width: 320px; font-size: 12px; line-height: 1.5; }

@media (max-width: 720px) {
  .mf-providers { flex-basis: 132px; width: 132px; padding: 6px 4px; }
  .mf-models-scroll { padding: 8px 9px; }
  .mf-think-bar { padding: 9px 10px 8px; }
  .mf-think-summary { display: none; }
  .mf-fav-row {
    grid-template-columns: 24px minmax(0, 1fr) auto;
    grid-template-areas: "rank main actions" "rank meta actions";
    row-gap: 5px;
  }
  .mf-fav-rank { grid-area: rank; }
  .mf-fav-main { grid-area: main; }
  .mf-fav-meta { grid-area: meta; }
  .mf-fav-actions { grid-area: actions; }
  .mf-effort-prefix { display: none; }
  .mf-effort-pill { padding: 0 7px; }
  .mf-fp-toolbar { flex-wrap: wrap; }
  .mf-fp-search { flex-basis: 100%; order: 3; }
  .mf-add-btn, .mf-back-btn { order: 1; }
}

@media (max-width: 400px) {
  .mf-providers { flex-basis: 108px; width: 108px; }
  .mf-fav-list { padding: 8px 9px 10px; }
  .mf-fav-row { padding: 9px 8px; gap: 6px; }
  .mf-fp-header { padding: 10px 10px 8px 12px; }
  .mf-fp-toolbar { padding: 0 10px 8px 12px; }
  .mf-fp-icon { display: none; }
}
`

function applyTemplate(template: string, params: Record<string, unknown> | undefined): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (_m: string, key: string) => {
    const value = params[key]
    return value === undefined || value === null ? '' : String(value)
  })
}

function renderBadge(model: any, resolveText: (text: any) => string): any {
  if (model.badge === undefined || model.badge === null) return null
  let text = ''
  try { text = resolveText(model.badge.text) } catch { text = typeof model.badge.text === 'string' ? model.badge.text : '' }
  if (!text) return null
  return h('span', { className: 'mf-model-badge' }, text)
}

function findCurrentChoice(groups: any[], current: any): any {
  if (current === null || current === undefined) return undefined
  for (const group of groups) {
    for (const model of group.models) {
      if (group.id === current.provider && model.id === current.model) return { group, model }
    }
  }
  return undefined
}

function useToast() {
  const [toast, setToast] = useState(null as { seq: number; text: string } | null)
  const seqRef = useRef(0)
  useEffect(() => {
    if (toast === null) return
    const timer = setTimeout(() => setToast(null), 2400)
    return () => clearTimeout(timer)
  }, [toast])
  const showToast = useCallback((text: string) => {
    seqRef.current += 1
    setToast({ seq: seqRef.current, text })
  }, [])
  return { toast, showToast }
}

function renderToast(toast: any): any {
  if (toast === null || toast === undefined || typeof document === 'undefined') return null
  return createPortal(h('div', { key: toast.seq, className: 'mf-toast', 'data-mf-toast': '', role: 'status' }, toast.text), document.body)
}

function sortedFavoriteKeys(favorites: any[], usageMap: any): string[] {
  return favorites
    .map((item, index) => ({ item, index, u: usageFor(usageMap, item) }))
    .sort((a, b) => {
      if (b.u.count !== a.u.count) return b.u.count - a.u.count
      if (b.u.lastUsedAt !== a.u.lastUsedAt) return b.u.lastUsedAt - a.u.lastUsedAt
      return a.index - b.index
    })
    .map(entry => modelKey(entry.item))
}

function popoverStyle(pos: any): any {
  const style: any = {
    position: 'fixed',
    left: Math.round(pos.left) + 'px',
    width: Math.round(pos.width) + 'px',
    maxHeight: Math.round(pos.maxHeight) + 'px',
  }
  if (pos.placement === 'above') style.bottom = Math.round(pos.bottom) + 'px'
  else style.top = Math.round(pos.top) + 'px'
  return style
}

/* ====================================================================== */
/* Model picker (composer popover + /model modal)                          */
/* ====================================================================== */

function PickerPanel(props: any) {
  const {
    t, accountName, directory, load, select, resolveText, locked, onRequestClose,
  } = props

  const state = useSyncExternalStore(
    (fn: () => void) => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const favorites = useSyncExternalStore(
    (fn: () => void) => favoritesStore.subscribe(fn),
    () => favoritesStore.getSnapshot(),
  )
  const remembered = useSyncExternalStore(
    (fn: () => void) => rememberedStore.subscribe(fn),
    () => rememberedStore.getSnapshot(),
  )

  const [query, setQuery] = useState('')
  const [activeLeftId, setActiveLeftId] = useState(null as string | null)
  const [errorText, setErrorText] = useState(null as string | null)
  const [saveSeq, setSaveSeq] = useState(0)
  const { toast, showToast } = useToast()

  useEffect(() => {
    try { load() } catch { /* surfaced on the store */ }
  }, [load])

  const groups = useMemo(() => pickerGroups(state.groups, accountName), [state.groups, accountName])
  const filteredGroups = useMemo(() => {
    if (query.trim() === '') return groups
    return groups
      .map((group: any) => ({ ...group, models: filterModels(group.models, query) }))
      .filter((group: any) => group.models.length > 0)
  }, [groups, query])

  const current = state.current
  const currentChoice = useMemo(() => findCurrentChoice(groups, current), [groups, current])

  const effectiveEffort = current !== null && current !== undefined
    ? (current.reasoningEffort ?? currentChoice?.model.reasoning?.defaultEffort)
    : undefined
  const effortLabel = currentChoice === undefined
    ? (current !== null && current !== undefined ? state.retainedEffort : undefined)
    : currentChoice.model.reasoning === undefined
      ? state.retainedEffort
      : effortLabelOf(currentChoice.model, effectiveEffort, t('effort.providerDefault'))

  const busy = state.pending !== null || state.status === 'selecting'
  const lockedNow = Boolean(locked) || busy

  const leftId = useMemo(() => {
    if (activeLeftId === ALL_PROVIDERS_ID) return ALL_PROVIDERS_ID
    if (activeLeftId !== null && filteredGroups.some((g: any) => g.id === activeLeftId)) return activeLeftId
    if (filteredGroups.length === 0) return activeLeftId !== null ? activeLeftId : '__none__'
    const auto = resolveInitialProviderId(filteredGroups, current?.provider)
    return filteredGroups.some((g: any) => g.id === auto) ? auto : filteredGroups[0].id
  }, [activeLeftId, filteredGroups, current])

  const listed = useMemo(() => {
    const out: Array<{ group: any; model: any }> = []
    if (leftId === ALL_PROVIDERS_ID) {
      for (const group of filteredGroups) {
        for (const model of group.models) out.push({ group, model })
      }
      return out
    }
    const group = filteredGroups.find((g: any) => g.id === leftId)
    if (group !== undefined) {
      for (const model of group.models) out.push({ group, model })
    }
    return out
  }, [leftId, filteredGroups])

  const reportFailure = useCallback((result: any) => {
    if (result === undefined || result === null || result.ok === true) return
    const error = result.error ?? {}
    const message = error.code === 'session/writer-held'
      ? t('error.sessionInUse')
      : t('error.action', { message: `${error.code ?? 'error'}: ${error.message ?? ''}` })
    setErrorText(message)
  }, [t])

  const submitSelection = useCallback((selection: any, onSuccess?: () => void) => {
    setErrorText(null)
    let promise: any
    try { promise = select(selection) } catch (error: any) {
      setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      return
    }
    const succeed = () => {
      setSaveSeq(v => v + 1)
      if (typeof onSuccess === 'function') onSuccess()
    }
    if (promise && typeof promise.then === 'function') {
      promise.then((result: any) => {
        if (result === undefined || result === null || result.ok === true) succeed()
        else reportFailure(result)
      }).catch((error: any) => {
        setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      })
    } else {
      succeed()
    }
  }, [select, reportFailure, t])

  const toggleFav = useCallback((ref: any, label: string) => {
    const nowFavorite = favoritesStore.toggle(ref, label)
    setSaveSeq(v => v + 1)
    showToast(t(nowFavorite ? 'toast.favorited' : 'toast.unfavorited', { name: label }))
  }, [t, showToast])

  const chooseModel = useCallback((group: any, model: any) => {
    if (lockedNow) return
    const selection = selectionForModel(model, group.id, remembered)
    const eff = selection.reasoningEffort ?? model.reasoning?.defaultEffort
    const label = effortLabelOf(model, eff, t('effort.providerDefault'))
    submitSelection(selection, () => {
      usageStore.record({ provider: group.id, model: model.id })
      showToast(t('toast.switched', { name: formatModelWithEffort(model.name, label) }))
    })
  }, [lockedNow, remembered, submitSelection, t, showToast])

  const chooseEffort = useCallback((choice: any) => {
    if (lockedNow || current === null || current === undefined) return
    rememberedStore.set({ provider: current.provider, model: current.model }, choice.effort)
    setSaveSeq(v => v + 1)
    if (choice.effort === effectiveEffort) return
    const selection: any = { provider: current.provider, model: current.model }
    if (choice.effort !== undefined) selection.reasoningEffort = choice.effort
    submitSelection(selection)
  }, [lockedNow, current, effectiveEffort, submitSelection])

  const currentLabel = currentChoice !== undefined
    ? currentChoice.model.name
    : (state.status === 'loading' || state.status === 'idle'
      ? t('trigger.loading')
      : (current === null || current === undefined ? t('trigger.fallback') : t('effort.unavailable')))
  const currentFullLabel = formatModelWithEffort(currentLabel, effortLabel)
  const summaryLabel = currentFullLabel

  const currentTagLabel = currentChoice === undefined
    ? (current !== null && current !== undefined
      ? (state.retainedEffort ?? t('effort.unavailable'))
      : t('effort.none'))
    : (effortLabel ?? t('effort.none'))
  const hasEffortLabel = currentChoice !== undefined && effortLabel !== undefined

  const effortChoices = currentChoice !== undefined
    ? effortChoicesFor(currentChoice.model, currentChoice.group.id, t('effort.providerDefault'))
    : []

  const renderStarButton = (ref: any, name: string, isFav: boolean) => h('button', {
    type: 'button',
    className: 'mf-star-btn',
    'data-mf-star': modelKey(ref),
    'aria-pressed': isFav ? 'true' : 'false',
    'aria-label': `${t(isFav ? 'star.remove' : 'star.add')} ${name}`,
    title: t(isFav ? 'star.remove' : 'star.add'),
    onClick: (event: any) => {
      event.preventDefault()
      event.stopPropagation()
      toggleFav(ref, name)
    },
  }, h(StarIcon, { filled: isFav }))

  const renderModelRow = (group: any, model: any) => {
    const ref = { provider: group.id, model: model.id }
    const isFav = favorites.some((item: any) => sameModel(item, ref))
    const selected = current !== null && current !== undefined && current.provider === group.id && current.model === model.id
    const pending = state.pending !== null && state.pending !== undefined
      && state.pending.provider === group.id && state.pending.model === model.id
    const resolved = resolveEffectiveEffortForModel(model, remembered, ref, t('effort.providerDefault'))
    const rowEffort = resolved.hasReasoning
      ? (resolved.label ?? t('effort.providerDefault'))
      : undefined
    return h('div', {
      key: `${group.id}/${model.id}`,
      className: 'mf-model-row',
      'data-mf-model': model.id,
      'data-provider-id': group.id,
      'data-selected': selected ? 'true' : 'false',
      title: model.description ?? model.name,
      onContextMenu: (event: any) => {
        event.preventDefault()
        event.stopPropagation()
        toggleFav(ref, model.name)
      },
    },
      h('button', {
        type: 'button',
        className: 'mf-model-main',
        role: 'menuitemradio',
        'aria-checked': selected ? 'true' : 'false',
        disabled: lockedNow,
        onClick: () => chooseModel(group, model),
      },
        h('span', { className: 'mf-model-line' },
          h('span', { className: 'mf-model-name' }, model.name),
          rowEffort !== undefined
            ? h(React.Fragment, null,
              h('span', { className: 'mf-model-dot' }, '·'),
              h('span', { className: 'mf-model-eff-inline' }, rowEffort))
            : null),
        h('span', { className: 'mf-model-sub' }, `${group.name} · ${model.id}`),
        renderBadge(model, resolveText)),
      h('span', { className: 'mf-model-check' },
        pending ? h(Spinner) : (selected ? h(CheckIcon) : null)),
      renderStarButton(ref, model.name, isFav))
  }

  const renderProviderList = () => {
    const totalCount = filteredGroups.reduce((sum: number, g: any) => sum + g.models.length, 0)
    const items: any[] = [
      h('button', {
        key: ALL_PROVIDERS_ID,
        type: 'button',
        role: 'option',
        'aria-selected': leftId === ALL_PROVIDERS_ID ? 'true' : 'false',
        'data-mf-provider': ALL_PROVIDERS_ID,
        className: 'mf-prov-item' + (leftId === ALL_PROVIDERS_ID ? ' mf-prov-selected' : ''),
        onClick: () => setActiveLeftId(ALL_PROVIDERS_ID),
      },
        h('span', { className: 'mf-prov-name' }, t('providers.all')),
        h('span', { className: 'mf-prov-count' }, String(totalCount))),
      h('div', { key: 'divider', className: 'mf-prov-divider', 'aria-hidden': 'true' }),
    ]
    for (const group of filteredGroups) {
      const selected = leftId === group.id
      const hasCurrent = current !== null && current !== undefined && current.provider === group.id
      items.push(h('button', {
        key: group.id,
        type: 'button',
        role: 'option',
        'aria-selected': selected ? 'true' : 'false',
        'data-mf-provider': group.id,
        className: 'mf-prov-item' + (selected ? ' mf-prov-selected' : ''),
        title: group.name,
        onClick: () => setActiveLeftId(group.id),
      },
        hasCurrent ? h('span', { className: 'mf-prov-dot', 'aria-hidden': 'true' }) : null,
        h('span', { className: 'mf-prov-name' }, group.name),
        h('span', { className: 'mf-prov-count' }, String(group.models.length))))
    }
    return h('div', {
      className: 'mf-providers',
      role: 'listbox',
      'aria-label': t('providers.title'),
    }, items)
  }

  const renderThinkBar = () => h('div', { className: 'mf-think-bar', 'data-mf-think-bar': '' },
    h('div', { className: 'mf-think-head' },
      h('span', { className: 'mf-think-label' }, t('effort.label')),
      h('span', {
        className: 'mf-effort-current' + (hasEffortLabel ? '' : ' mf-effort-current-none'),
        'data-mf-current-effort': effectiveEffort ?? '',
        title: currentTagLabel,
      }, currentTagLabel),
      h('span', { className: 'mf-think-summary', 'data-mf-think-summary': '' }, summaryLabel)),
    effortChoices.length > 0
      ? h('div', { className: 'mf-effort-options', role: 'radiogroup', 'aria-label': t('effort.label') },
        effortChoices.map((choice: any) => {
          const checked = currentChoice !== undefined && choice.effort === effectiveEffort
          return h('button', {
            key: choice.key,
            type: 'button',
            role: 'radio',
            'aria-checked': checked ? 'true' : 'false',
            'data-mf-effort': choice.effort === undefined ? '__default__' : choice.effort,
            className: 'mf-effort-chip' + (checked ? ' mf-effort-chip-active' : ''),
            disabled: lockedNow || current === null || current === undefined,
            title: choice.label,
            onClick: () => chooseEffort(choice),
          },
            checked ? h(CheckIcon, { size: 12 }) : null,
            h('span', null, choice.label))
        }))
      : null,
    h('div', { className: 'mf-hint-row' },
      h('span', null, t('hint.bar')),
      h('span', null, t('hint.favorite'))))

  return h('div', { className: 'mf-panel', 'data-mf-panel': '', role: 'document' },
    h('div', { className: 'mf-header' },
      h('div', { className: 'mf-header-top' },
        h('div', { className: 'mf-title-wrap' },
          h('div', { className: 'mf-title' }, t('panel.title')),
          h('div', { className: 'mf-current-summary', 'data-mf-summary': '', title: currentFullLabel }, summaryLabel)),
        h('div', { className: 'mf-header-actions' },
          h('span', {
            key: 'save-' + saveSeq,
            className: 'mf-autosave' + (saveSeq > 0 ? ' mf-autosave-flash' : ''),
            'data-mf-autosave': '',
          }, t('favor.autoSaved')),
          h('button', {
            type: 'button',
            className: 'mf-btn-done',
            'data-mf-done': '',
            'aria-label': t('action.done'),
            title: t('action.done'),
            onClick: onRequestClose,
          }, t('action.done')),
          h('button', {
            type: 'button',
            className: 'mf-btn-close',
            'data-mf-close': '',
            'aria-label': t('action.close'),
            title: t('action.close'),
            onClick: onRequestClose,
          }, h('span', { 'aria-hidden': 'true' }, '×')))),
      h('div', { className: 'mf-search-row' },
        h('input', {
          type: 'text',
          role: 'searchbox',
          className: 'mf-search',
          'data-mf-model-search': '',
          'aria-label': t('search.placeholder'),
          placeholder: t('search.placeholder'),
          value: query,
          spellCheck: false,
          autoComplete: 'off',
          onChange: (event: any) => setQuery(event.target.value),
        }),
        query !== ''
          ? h('button', {
            type: 'button',
            className: 'mf-search-clear',
            'aria-label': t('search.clear'),
            title: t('search.clear'),
            onClick: () => setQuery(''),
          }, '×')
          : null)),
    errorText !== null
      ? h('div', { className: 'mf-error', role: 'alert' },
        h('span', null, errorText),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => setErrorText(null) }, t('action.close')))
      : null,
    state.error !== null && state.error !== undefined && !busy
      ? h('div', { className: 'mf-error', role: 'alert' },
        h('span', null, t('error.action', { message: state.error })),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))
      : null,
    (state.failures ?? []).map((failure: any) => h('div', {
      key: failure.id,
      className: 'mf-warning',
      role: 'status',
    },
      h('span', null, t('warning.groupLoad', { name: failure.name, message: failure.message })),
      h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))),
    h('div', { className: 'mf-body' },
      renderProviderList(),
      h('div', { className: 'mf-models-col' },
        h('div', { className: 'mf-models-scroll', 'data-mf-models-scroll': '' },
          state.status === 'loading' && state.groups.length === 0
            ? h('div', { className: 'mf-status', role: 'status' }, t('status.loading'))
            : null,
          listed.length === 0
            ? h('div', { className: 'mf-empty' }, query.trim() !== '' ? t('search.empty') : t('empty.models'))
            : h('div', { className: 'mf-models-list' }, listed.map(({ group, model }) => renderModelRow(group, model)))),
        renderThinkBar())),
    renderToast(toast))
}

/* ====================================================================== */
/* Favor Models page (separate popover sorted by usage frequency)          */
/* ====================================================================== */

function FavorModelsPage(props: any) {
  const {
    t, accountName, directory, load, select, resolveText, locked, onRequestClose,
  } = props

  const state = useSyncExternalStore(
    (fn: () => void) => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const favorites = useSyncExternalStore(
    (fn: () => void) => favoritesStore.subscribe(fn),
    () => favoritesStore.getSnapshot(),
  )
  const remembered = useSyncExternalStore(
    (fn: () => void) => rememberedStore.subscribe(fn),
    () => rememberedStore.getSnapshot(),
  )
  const usage = useSyncExternalStore(
    (fn: () => void) => usageStore.subscribe(fn),
    () => usageStore.getSnapshot(),
  )

  const [query, setQuery] = useState('')
  const [view, setView] = useState('favorites' as 'favorites' | 'add')
  const [effortMenu, setEffortMenu] = useState(null as { key: string; style: any } | null)
  const [errorText, setErrorText] = useState(null as string | null)
  const [saveSeq, setSaveSeq] = useState(0)
  const [orderSnapshot] = useState(() => sortedFavoriteKeys(favorites, usage))
  const { toast, showToast } = useToast()

  useEffect(() => {
    try { load() } catch { /* surfaced on the store */ }
  }, [load])

  useEffect(() => {
    if (effortMenu === null) return
    const onKey = (event: any) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      event.stopImmediatePropagation()
      setEffortMenu(null)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [effortMenu])

  useEffect(() => {
    if (effortMenu === null) return
    const onDown = (event: any) => {
      const target = event.target
      if (!target || !target.closest) return
      if (target.closest('[data-mf-effort-portal]')) return
      if (target.closest('[data-mf-effort-trigger]')) return
      setEffortMenu(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [effortMenu])

  const groups = useMemo(() => pickerGroups(state.groups, accountName), [state.groups, accountName])
  const current = state.current
  const busy = state.pending !== null || state.status === 'selecting'
  const lockedNow = Boolean(locked) || busy

  const partitioned = useMemo(() => partitionFavorites(favorites, groups), [favorites, groups])

  const ordered = useMemo(() => {
    const ranked = partitioned.available.map((item: any) => {
      const key = modelKey(item.ref)
      const idx = orderSnapshot.indexOf(key)
      return {
        item,
        idx: idx >= 0 ? idx : Number.MAX_SAFE_INTEGER,
        usage: usageFor(usage, item.ref),
      }
    })
    ranked.sort((a: any, b: any) => {
      if (a.idx !== b.idx) return a.idx - b.idx
      if (b.usage.count !== a.usage.count) return b.usage.count - a.usage.count
      if (b.usage.lastUsedAt !== a.usage.lastUsedAt) return b.usage.lastUsedAt - a.usage.lastUsedAt
      return 0
    })
    return ranked.map((entry: any) => entry.item)
  }, [partitioned, orderSnapshot, usage])

  const reportFailure = useCallback((result: any) => {
    if (result === undefined || result === null || result.ok === true) return
    const error = result.error ?? {}
    const message = error.code === 'session/writer-held'
      ? t('error.sessionInUse')
      : t('error.action', { message: `${error.code ?? 'error'}: ${error.message ?? ''}` })
    setErrorText(message)
  }, [t])

  const submitSelection = useCallback((selection: any, onSuccess?: () => void) => {
    setErrorText(null)
    let promise: any
    try { promise = select(selection) } catch (error: any) {
      setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      return
    }
    const succeed = () => {
      setSaveSeq(v => v + 1)
      if (typeof onSuccess === 'function') onSuccess()
    }
    if (promise && typeof promise.then === 'function') {
      promise.then((result: any) => {
        if (result === undefined || result === null || result.ok === true) succeed()
        else reportFailure(result)
      }).catch((error: any) => {
        setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      })
    } else {
      succeed()
    }
  }, [select, reportFailure, t])

  const toggleFav = useCallback((ref: any, label: string) => {
    const nowFavorite = favoritesStore.toggle(ref, label)
    setSaveSeq(v => v + 1)
    showToast(t(nowFavorite ? 'toast.favorited' : 'toast.unfavorited', { name: label }))
  }, [t, showToast])

  const chooseFavorite = useCallback((provider: any, model: any) => {
    if (lockedNow) return
    const selection = selectionForModel(model, provider.id, remembered)
    const eff = selection.reasoningEffort ?? model.reasoning?.defaultEffort
    const label = effortLabelOf(model, eff, t('effort.providerDefault'))
    submitSelection(selection, () => {
      usageStore.record({ provider: provider.id, model: model.id })
      showToast(t('toast.switched', { name: formatModelWithEffort(model.name, label) }))
      onRequestClose()
    })
  }, [lockedNow, remembered, submitSelection, onRequestClose, t, showToast])

  const openEffortMenu = (event: any, item: any) => {
    event.stopPropagation()
    const key = modelKey(item.ref)
    if (effortMenu !== null && effortMenu.key === key) {
      setEffortMenu(null)
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const choices = effortChoicesFor(item.model, item.provider.id, t('effort.providerDefault'))
    const est = 16 + choices.length * 34
    const margin = 12
    const width = 148
    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
    const below = window.innerHeight - rect.bottom - margin
    const style: any = { position: 'fixed', left: Math.round(left) + 'px', width: width + 'px', zIndex: 1300 }
    if (below < est && rect.top - margin > est) style.bottom = Math.round(window.innerHeight - rect.top + 6) + 'px'
    else style.top = Math.round(rect.bottom + 6) + 'px'
    setEffortMenu({ key, style })
  }

  const chooseRowEffort = (provider: any, model: any, choice: any) => {
    if (lockedNow) return
    const ref = { provider: provider.id, model: model.id }
    const before = selectionEffortFor(model, provider.id, remembered)
    rememberedStore.set(ref, choice.effort)
    setSaveSeq(v => v + 1)
    setEffortMenu(null)
    const label = effortLabelOf(model, choice.effort ?? model.reasoning?.defaultEffort, t('effort.providerDefault'))
    showToast(t('toast.effortSaved', { name: formatModelWithEffort(model.name, label) }))
    if (current !== null && current !== undefined && current.provider === provider.id && current.model === model.id) {
      if (choice.effort !== before) {
        const selection: any = { provider: provider.id, model: model.id }
        if (choice.effort !== undefined) selection.reasoningEffort = choice.effort
        submitSelection(selection)
      }
    }
  }

  const q = query.trim().toLowerCase()
  const activeEffortKey = (model: any, ref: any): string | undefined => {
    const raw = rememberedEffortFor(remembered, ref)
    if (raw === null) return undefined
    if (typeof raw === 'string' && model.reasoning !== undefined
      && model.reasoning.efforts.some((e: any) => e.id === raw)) return raw
    return model.reasoning !== undefined ? model.reasoning.defaultEffort : undefined
  }

  const loading = (state.status === 'loading' || state.status === 'idle') && state.groups.length === 0

  /* ----- header / toolbar ----- */
  const header = h('div', { className: 'mf-fp-header' },
    h('div', { className: 'mf-fp-title-wrap' },
      h('span', { className: 'mf-fp-icon', 'data-mf-favor-icon': '' }, h(KeycapFIcon, { size: 18 })),
      h('div', null,
        h('div', { className: 'mf-fp-title' }, t('favor.title')),
        h('div', { className: 'mf-fp-sub' }, t('favor.subtitle')))),
    h('div', { className: 'mf-header-actions' },
      h('span', {
        key: 'save-' + saveSeq,
        className: 'mf-autosave' + (saveSeq > 0 ? ' mf-autosave-flash' : ''),
        'data-mf-autosave': '',
      }, t('favor.autoSaved')),
      h('button', {
        type: 'button',
        className: 'mf-btn-close',
        'data-mf-close-favor': '',
        'aria-label': t('action.close'),
        title: t('action.close'),
        onClick: onRequestClose,
      }, h('span', { 'aria-hidden': 'true' }, '×'))))

  const toolbar = h('div', { className: 'mf-fp-toolbar' },
    view === 'add'
      ? h('button', {
        type: 'button',
        className: 'mf-back-btn',
        'data-mf-back-favorites': '',
        onClick: () => { setView('favorites'); setQuery(''); setEffortMenu(null) },
      }, t('favor.back'))
      : null,
    h('div', { className: 'mf-fp-search' },
      h('input', {
        type: 'text',
        role: 'searchbox',
        className: 'mf-search',
        'data-mf-fp-search': '',
        'aria-label': view === 'add' ? t('favor.searchAdd') : t('favor.search'),
        placeholder: view === 'add' ? t('favor.searchAdd') : t('favor.search'),
        value: query,
        spellCheck: false,
        autoComplete: 'off',
        onChange: (event: any) => setQuery(event.target.value),
      }),
      query !== ''
        ? h('button', {
          type: 'button',
          className: 'mf-search-clear',
          'aria-label': t('search.clear'),
          title: t('search.clear'),
          onClick: () => setQuery(''),
        }, '×')
        : null),
    view === 'favorites'
      ? h('button', {
        type: 'button',
        className: 'mf-add-btn',
        'data-mf-add-favorite': '',
        onClick: () => { setView('add'); setQuery(''); setEffortMenu(null) },
      }, t('favor.add'))
      : null)

  /* ----- favorites view ----- */
  const buildFavoritesNodes = () => {
    if (loading) return [h('div', { key: 'loading', className: 'mf-empty' }, t('status.loading'))]
    if (favorites.length === 0) {
      return [h('div', { key: 'empty', className: 'mf-fp-empty', 'data-mf-fav-empty': '' },
        h('span', { className: 'mf-empty-art', 'aria-hidden': 'true' }, h(KeycapFIcon, { size: 22 })),
        h('span', { className: 'mf-empty-title' }, t('favor.empty.title')),
        h('span', { className: 'mf-empty-text' }, t('favor.empty.text')),
        h('button', {
          type: 'button',
          className: 'mf-add-btn',
          'data-mf-empty-add': '',
          onClick: () => { setView('add'); setQuery('') },
        }, t('favor.empty.action')))]
    }

    const nodes: any[] = []
    let maxCount = 1
    for (const item of ordered) {
      const c = usageFor(usage, item.ref).count
      if (c > maxCount) maxCount = c
    }
    ordered.forEach((item: any, index: number) => {
      const provider = item.provider
      const model = item.model
      const ref = item.ref
      const key = modelKey(ref)
      if (q !== '' && `${model.name} ${model.id} ${provider.name}`.toLowerCase().indexOf(q) < 0) return
      const u = usageFor(usage, ref)
      const resolved = resolveEffectiveEffortForModel(model, remembered, ref, t('effort.providerDefault'))
      const effLabel = resolved.label ?? t('effort.providerDefault')
      const isCur = current !== null && current !== undefined
        && current.provider === provider.id && current.model === model.id
      const menuOpen = effortMenu !== null && effortMenu.key === key
      const pct = u.count === 0 ? 0 : Math.max(8, Math.round((u.count / maxCount) * 100))
      nodes.push(h('div', {
        key,
        className: 'mf-fav-row' + (isCur ? ' mf-fav-row-current' : ''),
        'data-mf-fav-row': key,
        'data-mf-fav-model': model.id,
        'data-provider-id': provider.id,
        'data-mf-fav-rank': index + 1,
      },
        h('span', {
          className: 'mf-fav-rank mf-rank-' + Math.min(index + 1, 4),
          'aria-label': '#' + (index + 1),
        }, String(index + 1)),
        h('button', {
          type: 'button',
          className: 'mf-fav-main',
          'data-mf-fav-pick': key,
          disabled: lockedNow,
          title: t('favor.pickTitle', { name: model.name }),
          onClick: () => chooseFavorite(provider, model),
        },
          h('span', { className: 'mf-fav-name' },
            h('span', { className: 'mf-fav-name-text' }, model.name),
            isCur ? h('span', { className: 'mf-current-badge' }, '✓ ' + t('favor.current')) : null),
          h('span', { className: 'mf-fav-id' }, model.id)),
        h('div', { className: 'mf-fav-meta' },
          h('span', { className: 'mf-provider-pill', title: provider.name },
            h('span', { className: 'mf-pdot', style: { background: providerDotColor(provider.id) } }),
            h('span', { className: 'mf-provider-pill-name' }, provider.name)),
          h('span', { className: 'mf-fav-usage' },
            h('span', { className: 'mf-usage-bar', 'aria-hidden': 'true' }, h('i', { style: { width: pct + '%' } })),
            h('span', { 'data-mf-usage': u.count }, t('favor.usage', { count: u.count })))),
        h('div', { className: 'mf-fav-actions' },
          h('button', {
            type: 'button',
            className: 'mf-effort-pill',
            'data-mf-effort-trigger': key,
            'aria-haspopup': 'menu',
            'aria-expanded': menuOpen ? 'true' : 'false',
            disabled: lockedNow || model.reasoning === undefined,
            title: t('favor.effort.aria'),
            onClick: (event: any) => openEffortMenu(event, item),
          },
            h('span', { className: 'mf-effort-prefix', 'aria-hidden': 'true' }, 'THINK'),
            h('span', { className: 'mf-effort-val', 'data-mf-effort-val': key }, effLabel),
            h('span', { className: 'mf-effort-caret', 'aria-hidden': 'true' }, '▾')),
          h('button', {
            type: 'button',
            className: 'mf-star-btn',
            'data-mf-unstar': key,
            'aria-pressed': 'true',
            'aria-label': `${t('star.remove')} ${model.name}`,
            title: t('star.remove'),
            onClick: (event: any) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFav(ref, model.name)
            },
          }, h(StarIcon, { filled: true, size: 16 })))))
    })

    for (const ref of partitioned.unavailable) {
      if (q !== '' && `${ref.model} ${ref.provider}`.toLowerCase().indexOf(q) < 0) continue
      const key = modelKey(ref)
      nodes.push(h('div', {
        key: 'unavail:' + key,
        className: 'mf-fav-row mf-fav-row-unavailable',
        'data-mf-fav-unavailable': key,
      },
        h('span', { className: 'mf-fav-rank mf-rank-4', 'aria-hidden': 'true' }, '—'),
        h('span', { className: 'mf-fav-main mf-fav-main-disabled' },
          h('span', { className: 'mf-fav-name' },
            h('span', { className: 'mf-fav-name-text' }, ref.model),
            h('span', { className: 'mf-model-badge' }, t('unavailable.tag'))),
          h('span', { className: 'mf-fav-id' }, ref.provider)),
        h('div', { className: 'mf-fav-meta' },
          h('span', { className: 'mf-provider-pill' },
            h('span', { className: 'mf-pdot', style: { background: providerDotColor(ref.provider) } }),
            h('span', { className: 'mf-provider-pill-name' }, ref.provider))),
        h('div', { className: 'mf-fav-actions' },
          h('button', {
            type: 'button',
            className: 'mf-star-btn',
            'data-mf-unstar': key,
            'aria-pressed': 'true',
            'aria-label': `${t('star.remove')} ${ref.model}`,
            title: t('star.remove'),
            onClick: (event: any) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFav(ref, ref.model)
            },
          }, h(StarIcon, { filled: true, size: 16 })))))
    }

    if (nodes.length === 0) {
      return [h('div', { key: 'search-empty', className: 'mf-empty' }, t('favor.search.empty'))]
    }
    return nodes
  }

  /* ----- add view ----- */
  const buildAddNodes = () => {
    if (loading) return [h('div', { key: 'loading', className: 'mf-empty' }, t('status.loading'))]
    const nodes: any[] = []
    for (const group of groups) {
      for (const model of group.models) {
        if (q !== '' && `${model.name} ${model.id} ${group.name}`.toLowerCase().indexOf(q) < 0) continue
        const ref = { provider: group.id, model: model.id }
        const key = modelKey(ref)
        const fav = favorites.some((item: any) => sameModel(item, ref))
        const effNames = model.reasoning !== undefined
          ? model.reasoning.efforts.map((e: any) => e.name).join(' / ')
          : t('effort.none')
        nodes.push(h('div', { key, className: 'mf-add-row', 'data-mf-add-row': key },
          h('div', { className: 'mf-add-info' },
            h('span', { className: 'mf-add-name' },
              model.name,
              fav ? h('span', { className: 'mf-fav-tag' }, t('favorites')) : null),
            h('span', { className: 'mf-add-sub' }, `${group.name} · ${model.id} · ${effNames}`)),
          h('button', {
            type: 'button',
            className: 'mf-star-btn',
            'data-mf-add-star': key,
            'aria-pressed': fav ? 'true' : 'false',
            'aria-label': `${t(fav ? 'star.remove' : 'star.add')} ${model.name}`,
            title: t(fav ? 'star.remove' : 'star.add'),
            onClick: (event: any) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFav(ref, model.name)
            },
          }, h(StarIcon, { filled: fav, size: 16 }))))
      }
    }
    if (nodes.length === 0) return [h('div', { key: 'search-empty', className: 'mf-empty' }, t('favor.addEmpty'))]
    return nodes
  }

  /* ----- effort menu portal ----- */
  let effortPortal: any = null
  if (effortMenu !== null && typeof document !== 'undefined') {
    const item = partitioned.available.find((entry: any) => modelKey(entry.ref) === effortMenu.key)
    if (item !== undefined) {
      const choices = effortChoicesFor(item.model, item.provider.id, t('effort.providerDefault'))
      const activeKey = activeEffortKey(item.model, item.ref)
      effortPortal = createPortal(h('div', {
        className: 'mf-effort-menu',
        'data-mf-effort-portal': '',
        'data-mf-effort-key': effortMenu.key,
        role: 'menu',
        'aria-label': t('favor.effort.aria'),
        style: effortMenu.style,
      }, choices.map((choice: any) => {
        const active = choice.effort === activeKey
        return h('button', {
          key: choice.key,
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': active ? 'true' : 'false',
          'data-mf-effort-option': choice.effort === undefined ? '__default__' : choice.effort,
          className: 'mf-effort-option' + (active ? ' mf-effort-option-active' : ''),
          onClick: (event: any) => {
            event.stopPropagation()
            chooseRowEffort(item.provider, item.model, choice)
          },
        },
          h('span', null, choice.label),
          active ? h(CheckIcon, { size: 12 }) : null)
      })), document.body)
    }
  }

  const listNodes = view === 'add' ? buildAddNodes() : buildFavoritesNodes()

  return h('div', { className: 'mf-fpage', 'data-mf-favor-page': '', role: 'document' },
    header,
    errorText !== null
      ? h('div', { className: 'mf-error', role: 'alert' },
        h('span', null, errorText),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => setErrorText(null) }, t('action.close')))
      : null,
    state.error !== null && state.error !== undefined && !busy
      ? h('div', { className: 'mf-error', role: 'alert' },
        h('span', null, t('error.action', { message: state.error })),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))
      : null,
    (state.failures ?? []).map((failure: any) => h('div', {
      key: failure.id,
      className: 'mf-warning',
      role: 'status',
    },
      h('span', null, t('warning.groupLoad', { name: failure.name, message: failure.message })),
      h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))),
    toolbar,
    h('div', { className: 'mf-fav-list', 'data-mf-fav-list': '' }, listNodes),
    effortPortal,
    renderToast(toast))
}

/* ====================================================================== */
/* Composer seat: model trigger + Keycap-F Favor button + both popovers    */
/* ====================================================================== */

function ModelFavorSeat(props: any) {
  const {
    locked, available, directory, load, select, resolveText, t, accountName,
  } = props
  const state = useSyncExternalStore(
    (fn: () => void) => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const [openPanel, setOpenPanel] = useState(null as 'model' | 'favor' | null)
  const [pos, setPos] = useState(null as any)
  const [favorPos, setFavorPos] = useState(null as any)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const favorBtnRef = useRef(null)
  const menuRef = useRef(null)
  const favorMenuRef = useRef(null)
  const rawId = useId()
  const anchorId = '--dsh-model-favor-' + String(rawId).replace(/[^a-zA-Z0-9_-]/g, '')

  const closePanel = useCallback((focus?: 'model' | 'favor') => {
    setOpenPanel(null)
    const target = focus === 'favor' ? favorBtnRef.current : triggerRef.current
    if (target && target.focus) {
      try { target.focus() } catch { /* ignore */ }
    }
  }, [])

  const computeFor = useCallback((which: 'model' | 'favor'): any => {
    const node = triggerRef.current
    if (!node) return null
    const rect = node.getBoundingClientRect()
    const viewport = { width: window.innerWidth, height: window.innerHeight }
    return which === 'model'
      ? computePopoverPosition(rect, viewport, { desiredWidth: 560, desiredHeight: 500 })
      : computePopoverPosition(rect, viewport, { desiredWidth: 620, desiredHeight: 560 })
  }, [])

  const toggleModelPanel = useCallback(() => {
    if (openPanel === 'model') {
      closePanel('model')
      return
    }
    const next = computeFor('model')
    if (next === null) return
    setPos(next)
    try { load() } catch { /* surfaced on the store */ }
    setOpenPanel('model')
  }, [openPanel, computeFor, closePanel, load])

  const toggleFavorPanel = useCallback(() => {
    if (openPanel === 'favor') {
      closePanel('favor')
      return
    }
    const next = computeFor('favor')
    if (next === null) return
    setFavorPos(next)
    try { load() } catch { /* surfaced on the store */ }
    setOpenPanel('favor')
  }, [openPanel, computeFor, closePanel, load])

  useEffect(() => {
    if (openPanel === null) return
    const onReflow = () => {
      const next = computeFor(openPanel)
      if (next === null) return
      if (openPanel === 'model') setPos(next)
      else setFavorPos(next)
    }
    window.addEventListener('resize', onReflow)
    window.addEventListener('scroll', onReflow, true)
    return () => {
      window.removeEventListener('resize', onReflow)
      window.removeEventListener('scroll', onReflow, true)
    }
  }, [openPanel, computeFor])

  useEffect(() => {
    if (openPanel === null) return
    const onPointerDown = (event: any) => {
      const target = event.target
      if (target !== null && target !== undefined && target.closest) {
        if (rootRef.current && rootRef.current.contains && rootRef.current.contains(target)) return
        if (openPanel === 'model' && menuRef.current && menuRef.current.contains && menuRef.current.contains(target)) return
        if (openPanel === 'favor' && favorMenuRef.current && favorMenuRef.current.contains && favorMenuRef.current.contains(target)) return
        if (target.closest('[data-mf-effort-portal]')) return
      }
      closePanel()
    }
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape') closePanel(openPanel)
    }
    const onClosePopovers = () => { setOpenPanel(null) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('dsh-model-favor:close-popovers', onClosePopovers)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('dsh-model-favor:close-popovers', onClosePopovers)
    }
  }, [openPanel, closePanel])

  const groups = useMemo(() => pickerGroups(state.groups, accountName), [state.groups, accountName])
  const current = state.current
  const currentChoice = useMemo(() => findCurrentChoice(groups, current), [groups, current])

  const effectiveEffort = current !== null && current !== undefined
    ? (current.reasoningEffort ?? currentChoice?.model.reasoning?.defaultEffort)
    : undefined
  const effortLabel = currentChoice === undefined
    ? (current !== null && current !== undefined ? state.retainedEffort : undefined)
    : currentChoice.model.reasoning === undefined
      ? state.retainedEffort
      : effortLabelOf(currentChoice.model, effectiveEffort, t('effort.providerDefault'))

  const waiting = currentChoice === undefined && (state.status === 'loading' || state.status === 'idle')
  const modelLabel = waiting
    ? t('trigger.loading')
    : (currentChoice !== undefined
      ? currentChoice.model.name
      : (current === null || current === undefined ? t('trigger.fallback') : t('effort.unavailable')))
  const fullLabel = formatModelWithEffort(modelLabel, effortLabel)
  const busy = state.pending !== null && state.pending !== undefined

  if (!available) return null

  const modelOpen = openPanel === 'model'
  const favorOpen = openPanel === 'favor'

  const modelPopover = modelOpen && pos !== null && typeof document !== 'undefined'
    ? createPortal(h('div', {
      ref: menuRef,
      className: 'mf-menu',
      'data-mf-popover': '',
      'data-placement': pos.placement,
      role: 'dialog',
      'aria-modal': 'false',
      'aria-label': t('panel.title'),
      style: popoverStyle(pos),
    }, h(PickerPanel, {
      t, accountName, directory, load, select, resolveText,
      locked: Boolean(locked),
      mode: 'popover',
      onRequestClose: () => closePanel('model'),
    })), document.body)
    : null

  const favorPopover = favorOpen && favorPos !== null && typeof document !== 'undefined'
    ? createPortal(h('div', {
      ref: favorMenuRef,
      className: 'mf-menu mf-favor-menu',
      'data-mf-favor-popover': '',
      'data-placement': favorPos.placement,
      role: 'dialog',
      'aria-modal': 'false',
      'aria-label': 'Favor Models',
      style: popoverStyle(favorPos),
    }, h(FavorModelsPage, {
      t, accountName, directory, load, select, resolveText,
      locked: Boolean(locked),
      mode: 'popover',
      onRequestClose: () => closePanel('favor'),
    })), document.body)
    : null

  return h('div', { ref: rootRef, className: 'mf-seat', 'data-mf-seat': '' },
    h('button', {
      ref: triggerRef,
      type: 'button',
      className: 'mf-trigger',
      'data-model-favor-trigger': '',
      style: { '--dsh-model-anchor': anchorId } as any,
      'aria-haspopup': 'dialog',
      'aria-expanded': modelOpen ? 'true' : 'false',
      'aria-label': t('trigger.aria', { model: fullLabel }),
      title: fullLabel,
      disabled: Boolean(locked),
      onClick: toggleModelPanel,
    },
      h('span', { className: 'mf-trigger-icon', 'aria-hidden': 'true' }, h(ModelsIcon)),
      h('span', { className: 'mf-trigger-label', 'data-mf-trigger-label': '' }, modelLabel),
      effortLabel !== undefined
        ? h(React.Fragment, null,
          h('span', { className: 'mf-trigger-effort-sep' }, ' · '),
          h('span', { className: 'mf-trigger-effort', 'data-mf-trigger-effort': '' }, effortLabel))
        : null,
      busy
        ? h('span', { className: 'mf-trigger-spinner' }, h(Spinner))
        : h('span', { className: 'mf-trigger-chevron', 'aria-hidden': 'true' }, h(ChevronIcon, { open: modelOpen }))),
    h('button', {
      ref: favorBtnRef,
      type: 'button',
      className: 'mf-fav-btn' + (favorOpen ? ' mf-fav-btn-active' : ''),
      'data-mf-favor-btn': '',
      'aria-haspopup': 'dialog',
      'aria-expanded': favorOpen ? 'true' : 'false',
      'aria-label': t('favor.openAria'),
      title: 'Favor Models',
      disabled: Boolean(locked),
      onClick: toggleFavorPanel,
    }, h(KeycapFIcon, { size: 16 })),
    modelPopover,
    favorPopover)
}

function ModelFavorOverlay(props: any) {
  const {
    sessionId, t, available, directory, load, select, resolveText, accountName,
  } = props
  const overlay = useSyncExternalStore(
    (fn: () => void) => commandOverlayStore.subscribe(fn),
    () => commandOverlayStore.getSnapshot(),
  )
  const isOpen = overlay.sessionId !== null && overlay.sessionId === String(sessionId)

  useEffect(() => {
    if (!isOpen) return
    try { load() } catch { /* surfaced on the store */ }
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape') commandOverlayStore.close()
    }
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('dsh-model-favor:close-popovers', commandOverlayStore.close)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('dsh-model-favor:close-popovers', commandOverlayStore.close)
    }
  }, [isOpen, load, overlay.seq])

  useEffect(() => {
    return () => {
      const snap = commandOverlayStore.getSnapshot()
      if (snap.sessionId !== null && snap.sessionId === String(sessionId)) commandOverlayStore.close()
    }
  }, [sessionId])

  if (!available || !isOpen) return null
  const close = () => commandOverlayStore.close()
  return createPortal(h('div', {
    className: 'mf-modal-backdrop',
    'data-mf-modal-backdrop': '',
    onMouseDown: (event: any) => {
      if (event.target === event.currentTarget) close()
    },
  },
    h('div', {
      className: 'mf-modal-card',
      'data-mf-modal': '',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': t('panel.title'),
    }, h(PickerPanel, {
      t, accountName, directory, load, select, resolveText,
      locked: false,
      mode: 'modal',
      onRequestClose: close,
    }))), document.body)
}

export const name = 'dsh-model-favor-client'
export const inject: string[] = []

export function apply(ctx: any): void {
  ctx.inject(['slots', 'locale', 'commandUi', 'modelDirectories', 'sessions'], (scope: any) => {
    scope.effect(() => scope.locale.register(NS, { zh, en }), 'dsh-model-favor: dictionaries')

    scope.effect(() => {
      if (typeof document === 'undefined' || document.head === null) return () => {}
      let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
      if (style === null) {
        style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
      }
      return () => {
        if (style && style.parentNode) style.parentNode.removeChild(style)
      }
    }, 'dsh-model-favor: styles')

    scope.effect(() => {
      if (typeof window === 'undefined') return () => {}
      const onStorage = (event: any) => {
        if (event === undefined || event === null || event.key === null || event.key === undefined
          || event.key === FAVORITES_STORAGE_KEY) favoritesStore.reload()
        if (event === undefined || event === null || event.key === null || event.key === undefined
          || event.key === MODEL_EFFORTS_STORAGE_KEY) rememberedStore.reload()
        if (event === undefined || event === null || event.key === null || event.key === undefined
          || event.key === MODEL_USAGE_STORAGE_KEY) usageStore.reload()
      }
      window.addEventListener('storage', onStorage)
      return () => window.removeEventListener('storage', onStorage)
    }, 'dsh-model-favor: storage sync')

    const accountName = (() => {
      try { return scope.locale.bind('model')('provider.account') || 'DeepSeek 账号' } catch { return 'DeepSeek 账号' }
    })()
    let localeT: any = null
    try {
      const bound = scope.locale.bind(NS)
      localeT = (key: string, params?: any) => applyTemplate(bound(key), params)
    } catch { /* fallback below */ }

    const overrides = new Map<any, any>()
    const sessionFaces = (sessionId: any) => {
      if (overrides.has(sessionId)) return overrides.get(sessionId)
      const directory = scope.modelDirectories.directoryFor(sessionId)
      const available = modelSelectableAddress(scope.sessions.subagentAddress(sessionId))
      const face = {
        available,
        directory: directory.store,
        load: () => {
          if (!available) return
          try {
            const result = directory.load()
            if (result && typeof result.catch === 'function') result.catch(() => { /* surfaced on the store */ })
          } catch { /* surfaced on the store */ }
        },
        select: (selection: any) => available ? directory.select(selection) : Promise.resolve(undefined),
        resolveText: (text: any) => {
          try { return scope.locale.resolveText(text) } catch { return typeof text === 'string' ? text : '' }
        },
        accountName,
      }
      overrides.set(sessionId, face)
      return face
    }

    const slotT = (key: string, params?: any) => {
      if (localeT !== null) return localeT(key, params)
      return applyTemplate(zh[key] ?? key, params)
    }

    scope.slots.inject('conversation.input.model', () => scope.slots.register({
      name: 'conversation.input.model',
      priority: SHADOW_PRIORITY,
      locale: NS,
      inject: (sessionId: any) => sessionFaces(sessionId),
    }, ModelFavorSeat))

    scope.slots.inject('conversation.input.overlay', () => scope.slots.register({
      name: 'conversation.input.overlay',
      id: 'model-favor-command-overlay',
      order: 2,
      locale: NS,
      inject: (sessionId: any) => sessionFaces(sessionId),
    }, ModelFavorOverlay))

    scope.effect(() => installModelCommandOverride(scope.commandUi, (session: any) => {
      const sessionId = session && session.sessionId !== undefined ? session.sessionId : null
      if (sessionId !== null) commandOverlayStore.open(sessionId)
    }), 'dsh-model-favor: /model override')

    // Expose helpers for unit tests without affecting runtime behavior.
    try {
      ctx.__modelFavorTest = { favoritesStore, rememberedStore, usageStore, commandOverlayStore, slotT }
    } catch { /* context may be frozen */ }
  })
}
