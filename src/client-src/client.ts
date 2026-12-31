/**
 * @aiwayds/dsh-model-favor browser half.
 *
 * Replaces the composer model seat (`conversation.input.model`, shadowed at a
 * lower slot priority) and the `/model` popup contribution with one two-pane
 * picker: providers on the left, models + favorites + Think Level on the right.
 *
 * Built as a classic `__ModuleLoader__.load` registration; only `react` and
 * `react-dom` are required from the host, `../core` is inlined by the build.
 */
declare function require(name: string): any

import {
  FAVORITES_STORAGE_KEY,
  FAVORITES_TAB_ID,
  MODEL_EFFORTS_STORAGE_KEY,
  SHADOW_PRIORITY,
  effortChoicesFor,
  effortLabelOf,
  filterModels,
  formatModelWithEffort,
  installModelCommandOverride,
  loadFavorites,
  modelKey,
  modelSelectableAddress,
  partitionFavorites,
  pickerGroups,
  rememberedEffortFor,
  rememberedEffortsLoad,
  rememberedEffortSet,
  resolveInitialProviderId,
  sameModel,
  saveFavorites,
  toggleFavorite,
} from '../core'

const React = require('react')
const ReactDOM = require('react-dom')
const h = React.createElement
const { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } = React
const createPortal = ReactDOM.createPortal

const NS = 'dshModelFavor'
const STYLE_ID = 'dsh-model-favor-styles'

const zh: Record<string, string> = {
  'panel.title': '选择模型',
  'favorites': '收藏',
  'favorites.empty': '暂无收藏，点击模型右侧 ☆ 或右键模型即可收藏',
  'favorites.section': '已收藏模型',
  'favorites.expand': '展开收藏',
  'favorites.collapse': '折叠收藏',
  'providers.title': 'Provider',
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
  'hint.bar': '点击模型或档位立即生效 · Esc 关闭',
  'hint.favorite': '右键模型也可收藏 / 取消收藏',
  'error.action': '模型操作失败：{message}',
  'error.sessionInUse': '当前会话已被占用，请退出其他正在运行的 DSH 后重试',
  'warning.groupLoad': '{name} 加载失败：{message}',
  'star.add': '收藏模型',
  'star.remove': '取消收藏',
  'unavailable.tag': '不可用',
  'toast.favorited': '已收藏 {name}',
  'toast.unfavorited': '已取消收藏 {name}',
  'status.loading': '正在加载模型…',
  'trigger.fallback': '请选择模型',
  'trigger.loading': '正在加载模型…',
  'trigger.aria': '选择模型，当前 {model}',
  'menu.aria': '模型与 Think Level',
}

const en: Record<string, string> = {
  'panel.title': 'Select model',
  'favorites': 'Favorites',
  'favorites.empty': 'No favorites yet. Click the star beside a model or right-click it to add one.',
  'favorites.section': 'Favorited models',
  'favorites.expand': 'Expand favorites',
  'favorites.collapse': 'Collapse favorites',
  'providers.title': 'Providers',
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
  'hint.bar': 'Click a model or level to apply immediately · Esc to close',
  'hint.favorite': 'Right-click a model to toggle favorite',
  'error.action': 'Model operation failed: {message}',
  'error.sessionInUse': 'This session is in use by another running DSH instance; quit it and retry',
  'warning.groupLoad': '{name} failed to load: {message}',
  'star.add': 'Add to favorites',
  'star.remove': 'Remove from favorites',
  'unavailable.tag': 'Unavailable',
  'toast.favorited': 'Added {name} to favorites',
  'toast.unfavorited': 'Removed {name} from favorites',
  'status.loading': 'Loading models…',
  'trigger.fallback': 'Select model',
  'trigger.loading': 'Loading models…',
  'trigger.aria': 'Select model, current {model}',
  'menu.aria': 'Model and Think Level',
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
.mf-trigger-root, .mf-panel {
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
  --mf-gold: #d99400;
  --mf-danger: var(--dsw-alias-state-error-primary, #b3261e);
  --mf-warn: var(--dsw-alias-state-warn-label, #8a5a00);
  --mf-radius: var(--dsw-radius-md, 8px);
}
body[data-ds-dark-theme] .mf-trigger-root,
body[data-ds-dark-theme] .mf-panel {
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
}
@keyframes mf-spin { to { transform: rotate(360deg); } }
@keyframes mf-pop-in { from { opacity: 0; } to { opacity: 1; } }

.mf-trigger-root { position: relative; min-width: 0; }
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
.mf-trigger-icon {
  display: var(--dsh-composer-model-icon-display, none);
  flex: 0 0 auto; line-height: 0;
}
.mf-trigger-label, .mf-trigger-effort-sep, .mf-trigger-effort {
  display: var(--dsh-composer-model-text-display, block);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mf-trigger-label { flex: 0 1 auto; }
.mf-trigger-effort-sep { flex: 0 0 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); }
.mf-trigger-effort { flex: 0 1000 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); font-weight: 600; }
.mf-trigger-chevron { flex: 0 0 auto; color: var(--dsw-alias-label-caption, var(--mf-muted)); display: inline-flex; align-items: center; }
.mf-trigger-spinner { flex: 0 0 auto; display: inline-flex; color: var(--dsw-alias-label-caption, var(--mf-muted)); }

.mf-menu {
  box-sizing: border-box; position: fixed;
  position-anchor: var(--dsh-model-anchor);
  position-area: top span-left;
  align-self: safe end; justify-self: safe end;
  position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline;
  margin: max(12px, var(--dsh-frame-overlay-top, 12px)) 12px 8px 12px;
  z-index: 1100;
  width: min(720px, calc(100vw - 24px));
  height: min(500px, calc(100dvh - 96px));
  min-height: 300px;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(20,33,43,.14));
  border-radius: var(--dsw-radius-lg, 12px);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(15,23,42,.2));
  color: var(--dsw-alias-label-primary, #1b2026);
  outline: none;
  animation: mf-pop-in 120ms ease-out;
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
  outline: none;
  animation: mf-pop-in 120ms ease-out;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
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
}

.mf-panel {
  box-sizing: border-box;
  display: flex; flex-direction: column;
  width: 100%; height: 100%; min-height: 0;
  background: var(--mf-bg); color: var(--mf-fg);
  font-size: 13px; line-height: 1.45;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
.mf-panel *, .mf-panel *::before, .mf-panel *::after { box-sizing: border-box; }

.mf-header { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--mf-border-soft); flex: 0 0 auto; }
.mf-header-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mf-title-wrap { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mf-title { font-size: 14px; font-weight: 650; letter-spacing: .01em; color: var(--mf-fg); }
.mf-current-summary { font-size: 12px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-header-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.mf-btn-done { border: 1px solid var(--mf-border); background: var(--mf-bg-soft); color: var(--mf-fg); border-radius: 7px; padding: 4px 12px; font-size: 12px; font-weight: 600; cursor: pointer; line-height: 18px; }
.mf-btn-done:hover { background: var(--mf-hover); }
.mf-btn-close { width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 7px; background: transparent; color: var(--mf-muted); font-size: 18px; line-height: 1; cursor: pointer; }
.mf-btn-close:hover { background: var(--mf-hover); color: var(--mf-fg); }

.mf-search-row { position: relative; display: flex; align-items: center; }
.mf-search { width: 100%; height: 30px; padding: 5px 30px 5px 10px; border: 1px solid var(--mf-border-soft); border-radius: 8px; background: var(--mf-bg-soft); color: var(--mf-fg); font-size: 12px; outline: none; }
.mf-search::placeholder { color: var(--mf-muted); }
.mf-search:focus { border-color: var(--mf-accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--mf-accent) 22%, transparent); }
.mf-search-clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 22px; height: 22px; border: none; border-radius: 50%; background: transparent; color: var(--mf-muted); font-size: 15px; line-height: 1; cursor: pointer; }
.mf-search-clear:hover { background: var(--mf-hover); color: var(--mf-fg); }

.mf-body { display: flex; flex: 1 1 auto; min-height: 0; }
.mf-providers { flex: 0 0 186px; width: 186px; display: flex; flex-direction: column; gap: 2px; padding: 8px 6px; border-right: 1px solid var(--mf-border-soft); background: var(--mf-bg-soft); overflow-y: auto; }
.mf-prov-item {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px;
  padding: 5px 8px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--mf-fg-2); font-size: 12.5px; text-align: left; cursor: pointer;
}
.mf-prov-item:hover { background: var(--mf-hover); color: var(--mf-fg); }
.mf-prov-item.mf-prov-selected { background: var(--mf-active); color: var(--mf-fg); font-weight: 600; border-color: var(--mf-border-soft); }
.mf-prov-icon { flex: 0 0 auto; display: inline-flex; color: var(--mf-gold); }
.mf-prov-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--mf-accent); }
.mf-prov-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-prov-count { flex: 0 0 auto; min-width: 18px; text-align: center; font-size: 10.5px; line-height: 16px; color: var(--mf-muted); background: var(--mf-bg); border: 1px solid var(--mf-border-soft); border-radius: 999px; padding: 0 5px; }
.mf-prov-divider { height: 1px; margin: 4px 4px; background: var(--mf-border-soft); flex: 0 0 auto; }

.mf-models-col { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.mf-models-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 12px 10px; display: flex; flex-direction: column; gap: 10px; }

.mf-favorites-section { flex: 0 0 auto; border: 1px solid var(--mf-border-soft); background: var(--mf-bg-soft); border-radius: 10px; padding: 8px 9px; }
.mf-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; font-weight: 650; color: var(--mf-fg-2); }
.mf-section-title { display: inline-flex; align-items: center; gap: 5px; }
.mf-section-title .mf-star-glyph { color: var(--mf-gold); display: inline-flex; }
.mf-section-toggle { border: none; background: transparent; color: var(--mf-muted); font-size: 11px; cursor: pointer; padding: 2px 4px; border-radius: 5px; }
.mf-section-toggle:hover { background: var(--mf-hover); color: var(--mf-fg); }
.mf-fav-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.mf-fav-chip { display: inline-flex; align-items: center; max-width: 100%; border: 1px solid var(--mf-border); border-radius: 8px; background: var(--mf-bg); overflow: hidden; }
.mf-fav-chip-unavailable { opacity: 0.7; border-style: dashed; }
.mf-fav-chip-main { border: none; background: transparent; color: var(--mf-fg); font-size: 12px; padding: 5px 2px 5px 9px; cursor: pointer; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-fav-chip-main:hover:not(:disabled) { color: var(--mf-accent); }
.mf-fav-chip-main:disabled { cursor: default; opacity: 0.65; }
.mf-fav-chip-unavailable .mf-fav-chip-main { cursor: default; }
.mf-fav-chip-star { border: none; background: transparent; padding: 4px 6px 4px 2px; display: inline-flex; align-items: center; cursor: pointer; color: var(--mf-muted); }
.mf-fav-chip-star:hover { background: var(--mf-hover); }

.mf-group-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--mf-muted); padding: 0 2px; margin-bottom: -4px; }
.mf-models-list { display: flex; flex-direction: column; gap: 3px; }
.mf-model-row { display: flex; align-items: center; gap: 2px; border: 1px solid transparent; border-radius: 8px; padding: 0 4px 0 0; }
.mf-model-row:hover { background: var(--mf-hover); }
.mf-model-row[data-selected="true"] { background: var(--mf-active); border-color: var(--mf-border-soft); }
.mf-model-main { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 6px 8px; border: none; border-radius: 8px; background: transparent; color: var(--mf-fg); font-size: 13px; text-align: left; cursor: pointer; }
.mf-model-main:disabled { cursor: default; opacity: 0.6; }
.mf-model-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-model-row[data-selected="true"] .mf-model-name { font-weight: 600; }
.mf-model-badge { flex: 0 0 auto; font-size: 10px; line-height: 15px; padding: 0 5px; border-radius: 4px; border: 1px solid var(--mf-border); color: var(--mf-muted); }
.mf-model-sub { flex: 0 0 auto; font-size: 11px; color: var(--mf-muted); }
.mf-model-check { flex: 0 0 auto; width: 16px; display: inline-flex; align-items: center; justify-content: center; color: var(--mf-accent); }
.mf-star-btn { flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 7px; background: transparent; color: var(--mf-muted); cursor: pointer; opacity: 0.7; transition: opacity 120ms ease, background 120ms ease; }
.mf-star-btn:hover { background: var(--mf-hover); opacity: 1; }
.mf-model-row:hover .mf-star-btn, .mf-star-btn:focus-visible, .mf-star-btn[aria-pressed="true"] { opacity: 1; }
.mf-star-btn:focus-visible { outline: 2px solid var(--mf-accent); outline-offset: 1px; }

.mf-think-bar { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px 9px; border-top: 1px solid var(--mf-border-soft); background: var(--mf-bg-soft); }
.mf-think-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mf-think-label { flex: 0 0 auto; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--mf-muted); }
.mf-effort-current { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; padding: 3px 12px; border-radius: 999px; background: var(--mf-accent); color: var(--mf-accent-fg); font-size: 12.5px; font-weight: 750; line-height: 18px; letter-spacing: .01em; white-space: nowrap; box-shadow: 0 1px 3px rgba(0, 0, 0, .18); }
.mf-effort-current-none { background: var(--mf-bg); color: var(--mf-muted); font-weight: 500; box-shadow: none; border: 1px solid var(--mf-border-soft); }
.mf-think-summary { flex: 1 1 auto; min-width: 0; margin-left: auto; text-align: right; font-size: 12px; color: var(--mf-fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-effort-options { display: flex; flex-wrap: wrap; gap: 6px; }
.mf-effort-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 11px; border-radius: 999px; border: 1px solid var(--mf-border); background: var(--mf-bg); color: var(--mf-fg-2); font-size: 12px; line-height: 16px; cursor: pointer; transition: background 100ms ease, color 100ms ease; }
.mf-effort-chip:hover:not(:disabled) { background: var(--mf-hover); color: var(--mf-fg); }
.mf-effort-chip-active { background: var(--mf-accent); border-color: var(--mf-accent); color: var(--mf-accent-fg); font-weight: 700; }
.mf-effort-chip-active:hover:not(:disabled) { background: var(--mf-accent); color: var(--mf-accent-fg); }
.mf-effort-chip:disabled { opacity: 0.55; cursor: default; }
.mf-hint-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 10.5px; color: var(--mf-muted); }

.mf-error, .mf-warning { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 7px; font-size: 11.5px; line-height: 16px; flex: 0 0 auto; }
.mf-error { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(179, 38, 30, 0.12)); color: var(--mf-danger); }
.mf-warning { background: var(--mf-bg-soft); color: var(--mf-warn); border: 1px solid var(--mf-border-soft); }
.mf-retry { flex: 0 0 auto; border: none; background: transparent; color: inherit; font-weight: 650; padding: 0; cursor: pointer; text-decoration: underline; }
.mf-status, .mf-empty { padding: 12px 6px; color: var(--mf-muted); font-size: 12.5px; text-align: center; }
.mf-toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 1300; padding: 7px 14px; border-radius: 999px; background: #1f2933; color: #ffffff; font-size: 12px; box-shadow: 0 8px 24px rgba(0, 0, 0, .28); pointer-events: none; white-space: nowrap; }
body[data-ds-dark-theme] .mf-toast { background: #e8eef4; color: #14181d; }

@media (max-width: 720px) {
  .mf-menu { width: calc(100vw - 16px); height: min(480px, calc(100dvh - 48px)); margin-left: 8px; margin-right: 8px; }
  .mf-providers { flex-basis: 142px; width: 142px; padding: 6px 4px; }
  .mf-models-scroll { padding: 8px 9px; }
  .mf-think-bar { padding: 9px 10px 8px; }
  .mf-think-summary { display: none; }
  .mf-fav-chip-main { max-width: 130px; }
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
  const [favCollapsed, setFavCollapsed] = useState(false)
  const [toast, setToast] = useState(null as { seq: number; text: string } | null)
  const [errorText, setErrorText] = useState(null as string | null)
  const toastSeq = useRef(0)

  useEffect(() => {
    try { load() } catch { /* surfaced on the store */ }
  }, [load])

  useEffect(() => {
    if (toast === null) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  const groups = useMemo(() => pickerGroups(state.groups, accountName), [state.groups, accountName])
  const filteredGroups = useMemo(() => {
    if (query.trim() === '') return groups
    return groups
      .map((group: any) => ({ ...group, models: filterModels(group.models, query) }))
      .filter((group: any) => group.models.length > 0)
  }, [groups, query])

  const current = state.current
  const currentChoice = useMemo(() => {
    if (current === null || current === undefined) return undefined
    for (const group of groups) {
      for (const model of group.models) {
        if (group.id === current.provider && model.id === current.model) return { group, model }
      }
    }
    return undefined
  }, [groups, current])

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
    if (activeLeftId === FAVORITES_TAB_ID) return FAVORITES_TAB_ID
    const searchEmpty = query.trim() !== '' && filteredGroups.length === 0
    if (activeLeftId !== null && filteredGroups.some((g: any) => g.id === activeLeftId)) return activeLeftId
    if (searchEmpty) return '__model_favor_no_search_match__'
    if (activeLeftId !== null) return filteredGroups.length > 0 ? filteredGroups[0].id : FAVORITES_TAB_ID
    const auto = resolveInitialProviderId(groups, current?.provider)
    if (filteredGroups.some((g: any) => g.id === auto)) return auto
    return filteredGroups.length > 0 ? filteredGroups[0].id : FAVORITES_TAB_ID
  }, [activeLeftId, filteredGroups, groups, current, query])

  const activeGroup = leftId === FAVORITES_TAB_ID
    ? undefined
    : filteredGroups.find((g: any) => g.id === leftId)

  const partitioned = useMemo(() => partitionFavorites(favorites, groups), [favorites, groups])

  const reportFailure = useCallback((result: any) => {
    if (result === undefined || result === null || result.ok === true) return
    const error = result.error ?? {}
    const message = error.code === 'session/writer-held'
      ? t('error.sessionInUse')
      : t('error.action', { message: `${error.code ?? 'error'}: ${error.message ?? ''}` })
    setErrorText(message)
  }, [t])

  const submitSelection = useCallback((selection: any) => {
    setErrorText(null)
    let promise: any
    try { promise = select(selection) } catch (error: any) {
      setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      return
    }
    if (promise && typeof promise.then === 'function') {
      promise.then(reportFailure).catch((error: any) => {
        setErrorText(t('error.action', { message: error && error.message ? error.message : String(error) }))
      })
    }
  }, [select, reportFailure, t])

  const toggleFav = useCallback((ref: any, label: string) => {
    const nowFavorite = favoritesStore.toggle(ref, label)
    setToast({ seq: ++toastSeq.current, text: t(nowFavorite ? 'toast.favorited' : 'toast.unfavorited', { name: label }) })
  }, [t])

  const chooseModel = useCallback((group: any, model: any) => {
    if (lockedNow) return
    setToast(null)
    const ref = { provider: group.id, model: model.id }
    let effort: string | undefined
    const rememberedEffort = rememberedEffortFor(remembered, ref)
    if (rememberedEffort === null) {
      effort = undefined
    } else if (typeof rememberedEffort === 'string') {
      effort = rememberedEffort
    } else {
      effort = model.reasoning?.defaultEffort
    }
    if (effort !== undefined && model.reasoning !== undefined
      && !model.reasoning.efforts.some((e: any) => e.id === effort)) {
      effort = model.reasoning.defaultEffort
    }
    const selection: any = { provider: group.id, model: model.id }
    if (effort !== undefined) selection.reasoningEffort = effort
    submitSelection(selection)
  }, [lockedNow, remembered, submitSelection])

  const chooseEffort = useCallback((choice: any) => {
    if (lockedNow || current === null || current === undefined) return
    setToast(null)
    rememberedStore.set({ provider: current.provider, model: current.model }, choice.effort)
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
    disabled: false,
    onClick: (event: any) => {
      event.preventDefault()
      event.stopPropagation()
      toggleFav(ref, name)
    },
  }, h(StarIcon, { filled: isFav }))

  const renderModelRow = (group: any, model: any, options?: any) => {
    const ref = { provider: group.id, model: model.id }
    const isFav = favorites.some((item: any) => sameModel(item, ref))
    const selected = current !== null && current !== undefined && current.provider === group.id && current.model === model.id
    const pending = state.pending !== null && state.pending !== undefined
      && state.pending.provider === group.id && state.pending.model === model.id
    const rowText = formatModelWithEffort(model.name, selected && hasEffortLabel ? effortLabel : undefined)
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
        h('span', { className: 'mf-model-name' }, rowText),
        renderBadge(model, resolveText),
        options && options.showProvider
          ? h('span', { className: 'mf-model-sub' }, group.name)
          : null,
        h('span', { className: 'mf-model-check' },
          pending ? h(Spinner) : (selected ? h(CheckIcon) : null))),
      renderStarButton(ref, model.name, isFav))
  }

  const renderFavoritesSection = () => h('div', { className: 'mf-favorites-section', 'data-mf-favorites': '' },
    h('div', { className: 'mf-section-head' },
      h('span', { className: 'mf-section-title' },
        h('span', { className: 'mf-star-glyph' }, h(StarIcon, { filled: true, size: 13 })),
        `${t('favorites.section')} (${favorites.length})`),
      h('button', {
        type: 'button',
        className: 'mf-section-toggle',
        'aria-expanded': favCollapsed ? 'false' : 'true',
        'aria-label': t(favCollapsed ? 'favorites.expand' : 'favorites.collapse'),
        onClick: () => setFavCollapsed(v => !v),
      }, favCollapsed ? t('favorites.expand') : t('favorites.collapse'))),
    favCollapsed ? null : (favorites.length === 0
      ? h('div', { className: 'mf-empty' }, t('favorites.empty'))
      : h('div', { className: 'mf-fav-chips' },
        partitioned.available.map((fav: any) => h('div', {
          key: modelKey(fav.ref),
          className: 'mf-fav-chip',
          'data-mf-fav-chip': modelKey(fav.ref),
        },
          h('button', {
            type: 'button',
            className: 'mf-fav-chip-main',
            disabled: lockedNow,
            title: `${fav.provider.name} · ${fav.model.name}`,
            onClick: () => chooseModel(fav.provider, fav.model),
          }, fav.model.name),
          h('button', {
            type: 'button',
            className: 'mf-fav-chip-star',
            'data-mf-unstar': modelKey(fav.ref),
            'aria-label': `${t('star.remove')} ${fav.model.name}`,
            title: t('star.remove'),
            onClick: (event: any) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFav(fav.ref, fav.model.name)
            },
          }, h(StarIcon, { filled: true, size: 14 })))),
        partitioned.unavailable.map((ref: any) => h('div', {
          key: modelKey(ref),
          className: 'mf-fav-chip mf-fav-chip-unavailable',
          'data-mf-fav-unavailable': modelKey(ref),
        },
          h('span', { className: 'mf-fav-chip-main', title: `${ref.provider}/${ref.model}` },
            `${ref.model} · ${t('unavailable.tag')}`),
          h('button', {
            type: 'button',
            className: 'mf-fav-chip-star',
            'data-mf-unstar': modelKey(ref),
            'aria-label': `${t('star.remove')} ${ref.model}`,
            title: t('star.remove'),
            onClick: (event: any) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFav(ref, ref.model)
            },
          }, h(StarIcon, { filled: true, size: 14 })))))))

  const renderFavoritesTab = () => {
    const rows: any[] = []
    for (const fav of partitioned.available) rows.push(renderModelRow(fav.provider, fav.model, { showProvider: true }))
    for (const ref of partitioned.unavailable) {
      const isFav = true
      rows.push(h('div', {
        key: modelKey(ref),
        className: 'mf-model-row',
        'data-mf-favorite-unavailable': modelKey(ref),
      },
        h('button', { type: 'button', className: 'mf-model-main', disabled: true },
          h('span', { className: 'mf-model-name' }, ref.model),
          h('span', { className: 'mf-model-badge' }, t('unavailable.tag')),
          h('span', { className: 'mf-model-sub' }, ref.provider)),
        renderStarButton(ref, ref.model, isFav)))
    }
    return h('div', { className: 'mf-models-list', 'data-mf-favorites-list': '' },
      rows.length === 0 ? h('div', { className: 'mf-empty' }, t('favorites.empty')) : rows)
  }

  const renderProviderModels = () => {
    if (activeGroup === undefined) {
      return h('div', { className: 'mf-empty' }, query.trim() !== '' ? t('search.empty') : t('empty.models'))
    }
    const models = activeGroup.models
    return [
      h('div', { key: 'group-title', className: 'mf-group-title' },
        h('span', null, activeGroup.name),
        h('span', null, String(models.length))),
      h('div', { key: 'group-models', className: 'mf-models-list' },
        models.length === 0
          ? h('div', { className: 'mf-empty' }, query.trim() !== '' ? t('search.empty') : t('empty.models'))
          : models.map((model: any) => renderModelRow(activeGroup, model))),
    ]
  }

  const renderLeft = () => h('div', {
    className: 'mf-providers',
    role: 'listbox',
    'aria-label': t('providers.title'),
  },
    h('button', {
      type: 'button',
      role: 'option',
      'aria-selected': leftId === FAVORITES_TAB_ID ? 'true' : 'false',
      'data-mf-provider': FAVORITES_TAB_ID,
      className: 'mf-prov-item' + (leftId === FAVORITES_TAB_ID ? ' mf-prov-selected' : ''),
      onClick: () => setActiveLeftId(FAVORITES_TAB_ID),
    },
      h('span', { className: 'mf-prov-icon' }, h(StarIcon, { filled: true, size: 14 })),
      h('span', { className: 'mf-prov-name' }, t('favorites')),
      h('span', { className: 'mf-prov-count' }, String(favorites.length))),
    h('div', { className: 'mf-prov-divider', 'aria-hidden': 'true' }),
    filteredGroups.map((group: any) => {
      const selected = leftId === group.id
      const count = query.trim() === '' ? group.models.length : group.models.length
      const hasCurrent = current !== null && current !== undefined && current.provider === group.id
      return h('button', {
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
        h('span', { className: 'mf-prov-count' }, String(count)))
    }))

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
          h('button', { type: 'button', className: 'mf-btn-done', onClick: onRequestClose }, t('action.done')),
          h('button', {
            type: 'button',
            className: 'mf-btn-close',
            'aria-label': t('action.close'),
            title: t('action.close'),
            onClick: onRequestClose,
          }, h('span', { 'aria-hidden': 'true' }, '×')))),
      h('div', { className: 'mf-search-row' },
        h('input', {
          type: 'text',
          role: 'searchbox',
          className: 'mf-search',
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
      ? h('div', { className: 'mf-error', role: 'alert', style: { margin: '8px 12px 0' } },
        h('span', null, errorText),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => setErrorText(null) }, t('action.close')))
      : null,
    state.error !== null && state.error !== undefined && !busy
      ? h('div', { className: 'mf-error', role: 'alert', style: { margin: '8px 12px 0' } },
        h('span', null, t('error.action', { message: state.error })),
        h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))
      : null,
    (state.failures ?? []).map((failure: any) => h('div', {
      key: failure.id,
      className: 'mf-warning',
      style: { margin: '8px 12px 0' },
      role: 'status',
    },
      h('span', null, t('warning.groupLoad', { name: failure.name, message: failure.message })),
      h('button', { type: 'button', className: 'mf-retry', onClick: () => { try { load() } catch { /* ignore */ } } }, t('action.retry')))),
    h('div', { className: 'mf-body' },
      renderLeft(),
      h('div', { className: 'mf-models-col' },
        h('div', { className: 'mf-models-scroll', 'data-mf-models-scroll': '' },
          state.status === 'loading' && state.groups.length === 0
            ? h('div', { className: 'mf-status', role: 'status' }, t('status.loading'))
            : null,
          leftId === FAVORITES_TAB_ID
            ? renderFavoritesTab()
            : [
              renderFavoritesSection(),
              renderProviderModels(),
            ]),
        renderThinkBar())),
    toast !== null
      ? h('div', { key: toast.seq, className: 'mf-toast', 'data-mf-toast': '', role: 'status' }, toast.text)
      : null)
}

function ModelFavorSeat(props: any) {
  const {
    locked, available, directory, load, select, resolveText, t, accountName,
  } = props
  const state = useSyncExternalStore(
    (fn: () => void) => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)
  const rawId = useId()
  const anchorId = '--dsh-model-favor-' + String(rawId).replace(/[^a-zA-Z0-9_-]/g, '')

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: any) => {
      const target = event.target
      if (rootRef.current && rootRef.current.contains && rootRef.current.contains(target)) return
      if (menuRef.current && menuRef.current.contains && menuRef.current.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape') {
        setOpen(false)
        const node = triggerRef.current
        if (node && node.focus) node.focus()
      }
    }
    const onClosePopovers = () => setOpen(false)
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
  }, [open])

  const groups = useMemo(() => pickerGroups(state.groups, accountName), [state.groups, accountName])
  const current = state.current
  const currentChoice = useMemo(() => {
    if (current === null || current === undefined) return undefined
    for (const group of groups) {
      for (const model of group.models) {
        if (group.id === current.provider && model.id === current.model) return { group, model }
      }
    }
    return undefined
  }, [groups, current])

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

  const toggleOpen = () => {
    if (locked) return
    if (!open) {
      try { load() } catch { /* surfaced on the store */ }
      setOpen(true)
    } else {
      setOpen(false)
    }
  }
  const closeAndFocus = () => {
    setOpen(false)
    const node = triggerRef.current
    if (node && node.focus) node.focus()
  }

  return h('div', { ref: rootRef, className: 'mf-trigger-root' },
    h('button', {
      ref: triggerRef,
      type: 'button',
      className: 'mf-trigger',
      'data-model-favor-trigger': '',
      'aria-haspopup': 'dialog',
      'aria-expanded': open ? 'true' : 'false',
      'aria-label': t('trigger.aria', { model: fullLabel }),
      title: fullLabel,
      disabled: Boolean(locked),
      onClick: toggleOpen,
    },
      h('span', { className: 'mf-trigger-icon', 'aria-hidden': 'true' }, h(ModelsIcon)),
      h('span', { className: 'mf-trigger-label' }, modelLabel),
      effortLabel !== undefined
        ? h(React.Fragment, null,
          h('span', { className: 'mf-trigger-effort-sep' }, ' · '),
          h('span', { className: 'mf-trigger-effort', 'data-mf-trigger-effort': '' }, effortLabel))
        : null,
      busy
        ? h('span', { className: 'mf-trigger-spinner' }, h(Spinner))
        : h('span', { className: 'mf-trigger-chevron', 'aria-hidden': 'true' }, h(ChevronIcon, { open }))),
    open
      ? createPortal(h('div', {
        ref: menuRef,
        className: 'mf-menu',
        'data-mf-popover': '',
        role: 'dialog',
        'aria-modal': 'false',
        'aria-label': t('panel.title'),
        style: { '--dsh-model-anchor': anchorId, anchorName: anchorId },
      }, h(PickerPanel, {
        t, accountName, directory, load, select, resolveText,
        locked: Boolean(locked),
        mode: 'popover',
        onRequestClose: closeAndFocus,
      })), document.body)
      : null)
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
    return () => document.removeEventListener('keydown', onKeyDown)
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
      ctx.__modelFavorTest = { favoritesStore, rememberedStore, commandOverlayStore, slotT }
    } catch { /* context may be frozen */ }
  })
}
