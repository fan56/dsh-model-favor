#!/usr/bin/env node
/**
 * T-11 proof-it-works guard / reverse cases.
 *
 * Imports the REAL compiled output (lib/core.js) and exercises the changed
 * branches with boundary / invalid inputs. No UI mocking: every function
 * below is the exact code path the browser bundle also uses (bundled from
 * the same src/core.ts build).
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SHADOW_PRIORITY,
  modelSelectableAddress,
  filterModels,
  normalizeFavorites,
  effortChoicesFor,
  rememberedEffortsLoad,
  installModelCommandOverride,
} from '../lib/core.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let passed = 0
let failed = 0

function check(id, fn) {
  try {
    const { expected, observed, ok } = fn()
    const okFinal = ok === undefined ? JSON.stringify(expected) === JSON.stringify(observed) : ok
    if (okFinal) {
      passed += 1
      console.log(`GUARD ${id} PASS expected=${JSON.stringify(expected)} observed=${JSON.stringify(observed)}`)
    } else {
      failed += 1
      console.log(`GUARD ${id} FAIL expected=${JSON.stringify(expected)} observed=${JSON.stringify(observed)}`)
    }
  } catch (error) {
    failed += 1
    console.log(`GUARD ${id} FAIL expected="no throw" observed=${JSON.stringify(String(error && error.stack ? error.stack : error))}`)
  }
}

check('G-SHADOW', () => ({
  expected: -10,
  observed: SHADOW_PRIORITY,
  ok: SHADOW_PRIORITY === -10 && SHADOW_PRIORITY < 0,
}))

check('G-ADDR', () => ({
  expected: { undefined: true, continuable: true, 'one-shot': false, custom: false },
  observed: {
    undefined: modelSelectableAddress(undefined),
    continuable: modelSelectableAddress({ mode: 'continuable' }),
    'one-shot': modelSelectableAddress({ mode: 'one-shot' }),
    custom: modelSelectableAddress({ mode: 'custom' }),
  },
}))

check('G-FILTER', () => {
  const models = [
    { id: 'glm-5-3', name: 'GLM-5.3' },
    { id: 'qwen4-max', name: 'Qwen 4 Max' },
  ]
  const ids = (list) => list.map(m => m.id)
  const observed = {
    blank: ids(filterModels(models, '   ')),
    glm: ids(filterModels(models, 'glm')),
    noMatch: ids(filterModels(models, 'zzz-no-match-98765')),
  }
  return {
    expected: { blank: ['glm-5-3', 'qwen4-max'], glm: ['glm-5-3'], noMatch: [] },
    observed,
  }
})

check('G-NORM', () => {
  const observed = {
    stringInput: normalizeFavorites('nope'),
    mixedInput: normalizeFavorites([
      { provider: 'a', model: 'b' },
      { provider: 'a', model: 'b' },
      { provider: '', model: 'x' },
      { provider: 1, model: 'y' },
      null,
      's',
    ]),
  }
  return {
    expected: { stringInput: [], mixedInput: [{ provider: 'a', model: 'b' }] },
    observed,
  }
})

check('G-EFFORT-NONE', () => ({
  expected: [],
  observed: effortChoicesFor({ id: 'm1', name: 'M1' }, 'alpha-cloud', '默认'),
}))

check('G-EFFORT-OFF', () => {
  const mR = {
    id: 'm2',
    name: 'M2',
    reasoning: {
      efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }],
      defaultEffort: 'high',
    },
  }
  const keys = (list) => list.map(c => c.key)
  return {
    expected: {
      deepseekAccount: ['effort:high'],
      alphaCloud: ['effort:off', 'effort:high'],
    },
    observed: {
      deepseekAccount: keys(effortChoicesFor(mR, 'deepseek-account', '默认')),
      alphaCloud: keys(effortChoicesFor(mR, 'alpha-cloud', '默认')),
    },
  }
})

check('G-REMEMBER-LOAD', () => {
  const storageOf = (value) => ({ getItem: () => value })
  return {
    expected: {
      array: {},
      mixed: { y: null, z: 'max' },
      badJson: {},
    },
    observed: {
      array: rememberedEffortsLoad(storageOf('[1,2]')),
      mixed: rememberedEffortsLoad(storageOf('{"x":5,"y":null,"z":"max"}')),
      badJson: rememberedEffortsLoad(storageOf('{bad')),
    },
  }
})

check('G-CMD-INVALID', () => {
  const first = installModelCommandOverride(null, () => {})
  const second = installModelCommandOverride({}, () => {})
  const third = installModelCommandOverride({ register: 123 }, () => {})
  const types = [typeof first, typeof second, typeof third]
  // Dispose twice on each and make sure nothing throws.
  first(); first(); second(); second(); third(); third()
  return {
    expected: ['function', 'function', 'function'],
    observed: types,
  }
})

check('G-CMD-RESTORE', () => {
  const map = new Map()
  const orig = { name: 'model', ui: { kind: 'popupSelect' } }
  map.set('model', orig)
  const host = {
    contributions: map,
    register(c) {
      map.set(c.name, c)
      return () => { if (map.get(c.name) === c) map.delete(c.name) }
    },
  }
  const origReg = host.register
  let opened = 0
  const dispose = installModelCommandOverride(host, () => { opened += 1 })
  const installed = map.get('model')
  const installedIsAction = installed.ui.kind === 'action' && installed.__modelFavorAction === true
  installed.ui.run({ sessionId: 's' })
  const openedAfterRun = opened
  const late = { name: 'model', ui: { kind: 'popupSelect' } }
  const unregLate = host.register(late)
  const lateWrapped = map.get('model')
  const lateIsWrapped = lateWrapped.__modelFavorAction === true && lateWrapped.ui.kind === 'action'
  dispose()
  const registerRestored = host.register === origReg
  const restoredIsLate = map.get('model') === late
  unregLate()
  const removedAfterUnreg = map.has('model') === false
  return {
    expected: {
      installedIsAction: true,
      openedAfterRun: 1,
      lateIsWrapped: true,
      registerRestored: true,
      restoredIsLate: true,
      removedAfterUnreg: true,
    },
    observed: {
      installedIsAction,
      openedAfterRun,
      lateIsWrapped,
      registerRestored,
      restoredIsLate,
      removedAfterUnreg,
    },
  }
})

// G-MANIFEST-GUARD needs package.json; run it directly.
{
  const pkg = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'))
  const bad = (list) => list.filter((entry) => {
    const raw = String(entry)
    if (raw.startsWith('/')) return true
    const segments = raw.split('/')
    return segments.some(seg => seg === '.proof' || seg === 'proof' || seg === 'scratch' || seg.startsWith('.'))
  })
  const cleanViolations = bad(Array.isArray(pkg.files) ? pkg.files : [])
  const dirtySample = ['lib', '.proof/t-11-verify/report.md', 'proof/x', 'scratch/y', '.hidden/z', '/abs/file']
  const dirtyViolations = bad(dirtySample)
  const expected = { cleanViolations: [], dirtyViolationCount: 5, pkgFiles: ['lib', 'cordis.patch.yml', 'icon.svg', 'README.md'] }
  const observed = { cleanViolations, dirtyViolationCount: dirtyViolations.length, pkgFiles: pkg.files }
  if (JSON.stringify(expected) === JSON.stringify(observed)) {
    passed += 1
    console.log(`GUARD G-MANIFEST-GUARD PASS expected=${JSON.stringify(expected)} observed=${JSON.stringify(observed)}`)
  } else {
    failed += 1
    console.log(`GUARD G-MANIFEST-GUARD FAIL expected=${JSON.stringify(expected)} observed=${JSON.stringify(observed)}`)
  }
}

console.log(`GUARD SUMMARY pass=${passed} fail=${failed}`)
if (failed > 0) process.exit(1)
