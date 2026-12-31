#!/usr/bin/env node
/**
 * T-11 proof-it-works real-surface probe.
 *
 * Drives the real DSH Web host (isolated DSH_HOME + deterministic synthetic
 * provider catalog, no credentials, no inference calls) with a real Chromium
 * via Playwright. Three modes:
 *   baseline  - run the pre-change host (no plugin) and capture the absent
 *               plugin surface and the untouched junk localStorage value
 *   reverse   - run with the plugin and drive invalid / boundary inputs
 *   positive  - run with the plugin and drive the real positive UI path
 *
 * Login tokens are scrubbed from all printed output.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DSH_BIN = process.env.DSH_BIN || '/opt/homebrew/bin/dsh'
const FAV_KEY = 'dsh.model-favor:favorites:v1'
const EFF_KEY = 'dsh.model-favor:model-efforts:v1'
const JUNK_JSON = '[{"provider":"beta-cloud","model":"glm-5-3"},{"provider":"beta-cloud","model":"glm-5-3"},{"provider":123},null,"bad",{"provider":"ghost","model":"gone"}]'

const PROFILE_PATCH = `# Synthetic providers for the isolated model-favor E2E profile (no network needed).
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      alpha-cloud:
        api: openai-completions
        apiKeyEnv: MOCK_ALPHA_KEY
        baseURL: http://127.0.0.1:9/v1
        displayName: Alpha Cloud
        models:
          - id: deepseek-v4
            name: DeepSeek V4
            input:
              - text
              - image
            contextWindow: 1000000
            maxTokens: 128000
            reasoningEfforts:
              low: low
              high: high
              max: max
          - id: deepseek-v4-flash
            name: DeepSeek V4 Flash
            input:
              - text
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              high: high
      beta-cloud:
        api: openai-completions
        apiKeyEnv: MOCK_BETA_KEY
        baseURL: http://127.0.0.1:9/v1
        displayName: Beta Cloud
        models:
          - id: qwen4-max
            name: Qwen 4 Max
            input:
              - text
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              medium: medium
              high: high
          - id: glm-5-3
            name: GLM-5.3
            input:
              - text
            contextWindow: 1000000
            reasoningEfforts:
              high: high
              max: max
- id: agent-default-model
  config:
    provider: alpha-cloud
    model: deepseek-v4
    reasoningEffort: high
`

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (key.startsWith('--')) {
      const name = key.slice(2)
      const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true'
      out[name] = value
      if (value !== 'true') i += 1
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const mode = args.mode || 'positive'
const repo = path.resolve(args.repo || repoRoot)
const baselineRepo = args['baseline-repo'] ? path.resolve(args['baseline-repo']) : null
const shotDir = path.resolve(args['shot-dir'] || path.join(os.tmpdir(), 'mf-proof-shots'))
const profileName = mode === 'baseline' ? 'mf-base' : mode === 'reverse' ? 'mf-rev' : 'mf-pos'

function redact(text) {
  return String(text ?? '').replace(/token=[^\s&]+/g, 'token=***')
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function normalizeText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function waitFor(fn, timeoutMs = 10000, intervalMs = 150, label = 'condition') {
  const started = Date.now()
  let lastError
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(intervalMs)
  }
  throw new Error(`timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`)
}

function findPlaywright() {
  const candidates = []
  if (process.env.PLAYWRIGHT_CORE) candidates.push(process.env.PLAYWRIGHT_CORE)
  candidates.push(
    '/Users/qingguee/repo/deepseek-harness-pr/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core/index.mjs',
    path.join(repoRoot, 'node_modules', 'playwright-core', 'index.mjs'),
  )
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  throw new Error('playwright-core not found (set PLAYWRIGHT_CORE)')
}

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH
  const cacheRoot = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  const candidates = []
  if (existsSync(cacheRoot)) {
    const entries = readdirSync(cacheRoot).filter(name => /^chromium(-\d+)?$|^chromium_headless_shell-\d+$/.test(name)).sort().reverse()
    for (const entry of entries) {
      const base = path.join(cacheRoot, entry)
      candidates.push(
        path.join(base, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        path.join(base, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        path.join(base, 'chrome-mac-arm64', 'chrome-headless-shell'),
        path.join(base, 'chrome-mac', 'chrome-headless-shell'),
      )
    }
  }
  candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('no Chromium executable found (set CHROME_PATH)')
}

function parseRgb(color) {
  const match = String(color).match(/rgba?\(([^)]+)\)/)
  if (!match) return null
  const parts = match[1].split(',').map(part => Number.parseFloat(part.trim()))
  if (parts.length < 3 || parts.some(Number.isNaN)) return null
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
}

function luminance({ r, g, b }) {
  const channel = value => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function routeOf(page) {
  try {
    const url = new URL(page.url())
    return url.origin + url.pathname
  } catch {
    return 'unknown'
  }
}

async function setupIsolatedHome(withPlugin) {
  const home = await mkdtemp(path.join(os.tmpdir(), `dsh-mf-${mode}-`))
  const profileDir = path.join(home, 'profiles', profileName)
  await mkdir(path.join(profileDir, 'node_modules', '@aiwayds'), { recursive: true })
  const pkg = {
    name: `dsh-profile-${profileName}`,
    private: true,
    dependencies: withPlugin ? { '@aiwayds/dsh-model-favor': `file:${repo}` } : {},
    dsh: {
      profile: {
        bundles: [
          '@deepseek-ai/dsh-base',
          '@deepseek-ai/dsh-web-app',
          ...(withPlugin ? ['@aiwayds/dsh-model-favor'] : []),
        ],
      },
    },
  }
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), PROFILE_PATCH)
  if (withPlugin) {
    await symlink(repo, path.join(profileDir, 'node_modules', '@aiwayds', 'dsh-model-favor'), 'dir')
  }
  return { home, profileDir }
}

async function main() {
  await mkdir(shotDir, { recursive: true })
  const withPlugin = mode !== 'baseline'

  if (mode === 'baseline') {
    if (!baselineRepo) throw new Error('--baseline-repo is required in baseline mode')
    console.log(`BASELINE repo=${baselineRepo} packageJsonExists=${existsSync(path.join(baselineRepo, 'package.json'))}`)
  }

  const { home, profileDir } = await setupIsolatedHome(withPlugin)
  const childEnv = {
    ...process.env,
    DSH_HOME: home,
    MOCK_ALPHA_KEY: 'sk-e2e-alpha',
    MOCK_BETA_KEY: 'sk-e2e-beta',
  }
  console.log(`ENV mode=${mode} profile=${profileName} cwd=${repo} isolatedHome=${path.basename(home)} plugin=${withPlugin}`)

  const dump = spawnSync(DSH_BIN, ['--profile', profileName, '--dump-config'], {
    cwd: repo,
    env: childEnv,
    encoding: 'utf8',
    timeout: 60000,
  })
  const hasModelFavorRow = /^- id: dsh-model-favor\s*$/m.test(dump.stdout || '')
  console.log(`${mode.toUpperCase()} dump exit=${dump.status} hasModelFavorRow=${hasModelFavorRow}`)
  if (mode === 'baseline') {
    if (dump.status !== 0) throw new Error(`baseline dump-config exit ${dump.status}`)
    if (hasModelFavorRow) throw new Error('baseline dump-config unexpectedly contains dsh-model-favor')
  } else {
    if (dump.status !== 0) throw new Error(`dump-config exit ${dump.status}`)
    if (!hasModelFavorRow) throw new Error('dump-config missing `- id: dsh-model-favor`')
  }

  const port = await freePort()
  let serverLog = ''
  const server = spawn(DSH_BIN, ['--profile', profileName, '--no-open', '--port', String(port)], {
    cwd: repo,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.setEncoding('utf8')
  server.stderr.setEncoding('utf8')
  server.stdout.on('data', chunk => { serverLog += chunk })
  server.stderr.on('data', chunk => { serverLog += chunk })

  let browser = null
  const consoleLogs = []
  const pageErrors = []
  let loginUrl = null
  let results = []
  let passed = 0
  let failed = 0

  const record = (status, id, detail) => {
    results.push({ status, id, detail: String(detail ?? '') })
    if (status === 'PASS') passed += 1
    else failed += 1
    console.log(`${status === 'PASS' ? mode.toUpperCase() : mode.toUpperCase()} ${id} ${status} ${redact(detail)}`)
  }

  const check = async (id, fn) => {
    try {
      const detail = await fn()
      record('PASS', id, detail)
      return true
    } catch (error) {
      record('FAIL', id, error instanceof Error ? error.message : String(error))
      return false
    }
  }

  const pluginErrors = () => [...new Set(
    [...consoleLogs, ...pageErrors].filter(line =>
      /dsh-model-favor|model-favor.*(failed|error)|already has a registration|is already declared|duplicate contribution for \/model|missed the module table|failed: Error/.test(line)),
  )]

  try {
    loginUrl = await waitFor(() => {
      const match = serverLog.match(new RegExp(`http://127\\.0\\.0\\.1:${port}/\\?token=[^\\s]+`))
      return match ? match[0] : null
    }, 40000, 200, 'Web login URL in server output')
    await waitFor(async () => {
      try {
        await fetch(loginUrl, { redirect: 'manual' })
        return true
      } catch {
        return false
      }
    }, 20000, 250, 'Web server HTTP response')
    console.log(`ORIGIN http://127.0.0.1:${port}/`)

    const pw = await import(pathToFileURL(findPlaywright()).href)
    const chromium = pw.chromium
    browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'zh-CN' })
    const page = await context.newPage()
    page.on('console', message => {
      const line = `[${message.type()}] ${message.text()}`
      consoleLogs.push(line)
      if (message.type() === 'error') pageErrors.push(line)
    })
    page.on('pageerror', error => {
      const line = `[pageerror] ${error.message}`
      consoleLogs.push(line)
      pageErrors.push(line)
    })

    const dismissWelcome = async () => {
      // The fresh-profile preview notice appears after the composer mounts,
      // so poll briefly for its 「继续」 button instead of checking once.
      const started = Date.now()
      const deadline = started + 8000
      let clicked = false
      while (Date.now() < deadline) {
        const button = page.getByRole('button', { name: '继续', exact: true })
        const count = await button.count().catch(() => 0)
        if (count > 0 && await button.first().isVisible().catch(() => false)) {
          const ok = await button.first().click({ timeout: 3000 }).then(() => true).catch(() => false)
          if (ok) { clicked = true; break }
        }
        const maskCount = await page.locator('[role="presentation"]:visible').count().catch(() => 0)
        if (maskCount === 0 && Date.now() - started > 4000) break
        await sleep(250)
      }
      if (clicked) {
        await sleep(600)
        await waitFor(async () => (await page.locator('[role="presentation"]:visible').count()) === 0, 5000, 150, 'welcome mask gone').catch(() => {})
      }
    }

    const shot = async (name) => {
      await sleep(220)
      const file = path.join(shotDir, name)
      await page.screenshot({ path: file })
      const viewport = await page.evaluate(() => `${window.innerWidth}x${window.innerHeight}`)
      console.log(`SCREENSHOT ${name} measuredViewport=${viewport} route=${routeOf(page)}`)
    }

    const openPopover = async () => {
      if (await page.locator('[data-mf-popover]').count() === 0) {
        await page.locator('[data-model-favor-trigger]').first().click({ timeout: 8000 })
      }
      await page.locator('[data-mf-popover]').first().waitFor({ state: 'visible', timeout: 8000 })
      await page.locator('[data-mf-panel]').first().waitFor({ state: 'visible', timeout: 8000 })
    }

    const closePopover = async () => {
      if (await page.locator('[data-mf-popover]').count() > 0) {
        await page.keyboard.press('Escape')
        await page.locator('[data-mf-popover]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
      }
    }

    const waitTrigger = async () => {
      await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    }
    const triggerText = async () => normalizeText(await page.locator('[data-model-favor-trigger]').first().textContent())
    const readStorage = async (key) => page.evaluate(k => localStorage.getItem(k), key)
    const countOf = async (selector) => page.locator(selector).count()
    const reloadToApp = async () => {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
      if (withPlugin) await waitTrigger()
      else await page.locator('[data-composer-card]').first().waitFor({ state: 'visible', timeout: 25000 })
      await dismissWelcome()
      await sleep(500)
    }
    const openPopoverAfterReload = async () => {
      await reloadToApp()
      await openPopover()
    }

    const composerInput = () => page.locator('[data-composer-input], [contenteditable="true"]').first()
    const runSlashModel = async () => {
      await composerInput().click()
      await page.keyboard.type('/model')
      await sleep(500)
      await page.keyboard.press('Enter')
      await sleep(600)
      if (withPlugin) {
        if (await countOf('[data-mf-modal]') === 0) {
          await page.keyboard.press('Enter')
          await sleep(600)
        }
      } else {
        const overlayCount = await countOf('[role="dialog"]:visible, [data-model-menu]:visible, [role="listbox"]:visible, [role="menu"]:visible')
        if (overlayCount === 0) {
          await page.keyboard.press('Enter')
          await sleep(600)
        }
      }
      await sleep(700)
    }

    const findOfficialTrigger = async () => {
      const info = await page.locator('[data-composer-card] button[aria-haspopup="menu"]').evaluateAll(els => els.map((el, i) => ({
        i,
        ariaLabel: el.getAttribute('aria-label'),
        title: el.getAttribute('title'),
        text: el.textContent,
      })))
      const idx = info.findIndex(x => /模型|model/i.test(x.ariaLabel || '') || /DeepSeek|GLM|Qwen/i.test(x.text || ''))
      return { idx: idx >= 0 ? idx : 0, info }
    }

    // ---------------------------------------------------------------- baseline
    if (mode === 'baseline') {
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.locator('[data-composer-card]').first().waitFor({ state: 'visible', timeout: 25000 })
      await dismissWelcome()
      await sleep(2500)

      await check('BASELINE-initial', async () => {
        const data = await page.evaluate(() => ({
          mfTriggerCount: document.querySelectorAll('[data-model-favor-trigger]').length,
          mfPanelCount: document.querySelectorAll('[data-mf-panel]').length,
          mfThinkBarCount: document.querySelectorAll('[data-mf-think-bar]').length,
          mfModelRowCount: document.querySelectorAll('[data-mf-model]').length,
        }))
        const officialTriggerText = normalizeText(await page.locator('[data-composer-card] button[aria-haspopup="menu"]').first().textContent())
        const observed = { ...data, officialTriggerText }
        console.log(`BASELINE initial ${JSON.stringify(observed)}`)
        if (data.mfTriggerCount !== 0 || data.mfPanelCount !== 0 || data.mfThinkBarCount !== 0 || data.mfModelRowCount !== 0) {
          throw new Error(`plugin surface present in baseline: ${JSON.stringify(data)}`)
        }
        return JSON.stringify(observed)
      })

      await check('BASELINE-official-picker', async () => {
        const { idx, info } = await findOfficialTrigger()
        console.log(`BASELINE officialTriggerCandidates=${JSON.stringify(info)} pickedIndex=${idx}`)
        await page.locator('[data-composer-card] button[aria-haspopup="menu"]').nth(idx).click({ timeout: 8000 })
        let open = true
        await page.locator('[data-model-menu]').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => { open = false })
        const officialTriggerText = normalizeText(await page.locator('[data-composer-card] button[aria-haspopup="menu"]').nth(idx).textContent())
        const officialTriggerHasMiddleDot = officialTriggerText.includes(' · ')
        const officialMenuText = open ? normalizeText(await page.locator('[data-model-menu]').first().innerText()).slice(0, 500) : ''
        const dataModelMenuCount = await countOf('[data-model-menu]')
        const mfPanelCount = await countOf('[data-mf-panel]')
        const mfModelRowCount = await countOf('[data-mf-model]')
        const observed = { open, officialTriggerText, officialTriggerHasMiddleDot, dataModelMenuCount, mfPanelCount, mfModelRowCount, officialMenuText }
        console.log(`BASELINE picker ${JSON.stringify(observed)}`)
        await shot('baseline-official-picker.png')
        await page.keyboard.press('Escape')
        await sleep(300)
        if (!open) throw new Error(`official picker did not open: ${JSON.stringify(observed)}`)
        if (mfPanelCount !== 0 || mfModelRowCount !== 0) throw new Error(`plugin nodes present in baseline picker: ${JSON.stringify(observed)}`)
        if (officialTriggerHasMiddleDot !== false) throw new Error(`baseline trigger unexpectedly has middle dot: ${JSON.stringify(officialTriggerText)}`)
        return JSON.stringify(observed)
      })

      await check('BASELINE-slash-model', async () => {
        await runSlashModel()
        const slash = await page.evaluate(() => ({
          mfModalCount: document.querySelectorAll('[data-mf-modal]').length,
          dataModelMenuCount: document.querySelectorAll('[data-model-menu]').length,
          visibleSearchInputs: Array.from(document.querySelectorAll('input')).filter(el => {
            const style = window.getComputedStyle(el)
            return style.display !== 'none' && style.visibility !== 'hidden' && el.getBoundingClientRect().width > 0
          }).length,
        }))
        console.log(`BASELINE slash ${JSON.stringify(slash)}`)
        await shot('baseline-slash-model.png')
        await page.keyboard.press('Escape')
        await sleep(300)
        if (slash.mfModalCount !== 0) throw new Error(`plugin modal present in baseline /model: ${JSON.stringify(slash)}`)
        return JSON.stringify(slash)
      })

      await check('BASELINE-localstorage', async () => {
        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [FAV_KEY, JUNK_JSON])
        await reloadToApp()
        const rawBack = await readStorage(FAV_KEY)
        const counts = await page.evaluate(() => ({
          mfFavChipCount: document.querySelectorAll('[data-mf-fav-chip]').length,
          mfUnavailableCount: document.querySelectorAll('[data-mf-fav-unavailable]').length,
        }))
        const rawUnchanged = rawBack === JUNK_JSON
        const observed = {
          readQuery: `localStorage.getItem('${FAV_KEY}')`,
          rawUnchanged,
          ...counts,
        }
        console.log(`BASELINE localStorage ${JSON.stringify(observed)} rawBack=${JSON.stringify(rawBack)}`)
        if (!rawUnchanged) throw new Error(`baseline junk value changed after reload: ${JSON.stringify(rawBack)}`)
        if (counts.mfFavChipCount !== 0 || counts.mfUnavailableCount !== 0) throw new Error(`baseline plugin chips present: ${JSON.stringify(counts)}`)
        return JSON.stringify(observed)
      })
    }

    // ----------------------------------------------------------------- reverse
    if (mode === 'reverse') {
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await waitTrigger()
      await dismissWelcome()
      await sleep(800)

      await check('REV-R1', async () => {
        const initialTrigger = await triggerText()
        console.log(`REVERSE R1 initialTrigger=${JSON.stringify(initialTrigger)}`)
        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [FAV_KEY, '{corrupt-json'])
        await openPopoverAfterReload()
        const corrupt = await page.evaluate(() => ({
          favChips: document.querySelectorAll('[data-mf-fav-chip]').length,
          unavailableChips: document.querySelectorAll('[data-mf-fav-unavailable]').length,
          favSectionText: (document.querySelector('[data-mf-favorites]') || {}).textContent || '',
        }))
        console.log(`REVERSE R1 corrupt=${JSON.stringify({ ...corrupt, pluginErrors: pluginErrors().length })}`)
        if (corrupt.favChips !== 0 || corrupt.unavailableChips !== 0) throw new Error(`corrupt favorites produced chips: ${JSON.stringify(corrupt)}`)
        if (!/\(0\)/.test(corrupt.favSectionText)) throw new Error(`corrupt favorites header not (0): ${JSON.stringify(corrupt.favSectionText)}`)
        if (pluginErrors().length !== 0) throw new Error(`plugin errors after corrupt favorites: ${JSON.stringify(pluginErrors())}`)

        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [FAV_KEY, JUNK_JSON])
        await openPopoverAfterReload()
        const junk = await page.evaluate(() => {
          const unavailable = document.querySelector('[data-mf-fav-unavailable="ghost/gone"]')
          return {
            favChipKeys: Array.from(document.querySelectorAll('[data-mf-fav-chip]')).map(el => el.getAttribute('data-mf-fav-chip')),
            unavailableKeys: Array.from(document.querySelectorAll('[data-mf-fav-unavailable]')).map(el => el.getAttribute('data-mf-fav-unavailable')),
            unavailableMainTag: unavailable ? (unavailable.querySelector('.mf-fav-chip-main') || {}).tagName : null,
          }
        })
        console.log(`REVERSE R1 junk=${JSON.stringify(junk)}`)
        if (junk.favChipKeys.length !== 1 || junk.favChipKeys[0] !== 'beta-cloud/glm-5-3') throw new Error(`junk available chips unexpected: ${JSON.stringify(junk)}`)
        if (junk.unavailableKeys.length !== 1 || junk.unavailableKeys[0] !== 'ghost/gone') throw new Error(`junk unavailable chips unexpected: ${JSON.stringify(junk)}`)
        if (junk.unavailableMainTag !== 'SPAN') throw new Error(`unavailable chip main is not a non-clickable SPAN: ${JSON.stringify(junk)}`)
        await shot('reverse-unavailable-favorite.png')

        const before = await triggerText()
        const beforeRaw = await readStorage(FAV_KEY)
        await page.locator('[data-mf-fav-unavailable="ghost/gone"] .mf-fav-chip-main').click()
        await sleep(400)
        const after = await triggerText()
        const afterRaw = await readStorage(FAV_KEY)
        const unchanged = before === after && beforeRaw === afterRaw
        console.log(`REVERSE R1 unavailableClick unchanged=${unchanged} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`)
        if (!unchanged) throw new Error(`clicking unavailable favorite changed state: before=${before} after=${after}`)

        await page.locator('[data-mf-unstar="ghost/gone"]').click()
        await sleep(250)
        const afterRemove = await page.evaluate((key) => ({
          unavailableCount: document.querySelectorAll('[data-mf-fav-unavailable]').length,
          storedLength: JSON.parse(localStorage.getItem(key) || '[]').length,
          stored: localStorage.getItem(key),
        }), FAV_KEY)
        console.log(`REVERSE R1 afterUnstarGhost=${JSON.stringify(afterRemove)}`)
        if (afterRemove.unavailableCount !== 0) throw new Error(`ghost favorite still shown: ${JSON.stringify(afterRemove)}`)
        if (afterRemove.storedLength !== 1) throw new Error(`stored favorites length after ghost removal not 1: ${JSON.stringify(afterRemove)}`)
        return JSON.stringify({ corrupt, junk, before, after, afterRemove })
      })

      await check('REV-R2', async () => {
        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [EFF_KEY, '{bad-efforts'])
        await openPopoverAfterReload()
        const trigger = await triggerText()
        const thinkBars = await countOf('[data-mf-think-bar]')
        const errors = pluginErrors()
        console.log(`REVERSE R2 trigger=${JSON.stringify(trigger)} thinkBars=${thinkBars} pluginErrors=${errors.length}`)
        if (!/DeepSeek V4 · High/.test(trigger)) throw new Error(`trigger after corrupt effort storage unexpected: ${JSON.stringify(trigger)}`)
        if (thinkBars !== 1) throw new Error(`think bar count after corrupt effort storage: ${thinkBars}`)
        if (errors.length !== 0) throw new Error(`plugin errors after corrupt effort storage: ${JSON.stringify(errors)}`)
        return JSON.stringify({ trigger, thinkBars, pluginErrors: errors.length })
      })

      await check('REV-R3', async () => {
        const search = page.locator('input[placeholder="搜索模型…"]:visible').first()
        await search.fill('zzz-no-match-98765')
        await sleep(200)
        const noMatchRows = await countOf('[data-mf-model]')
        const noMatchEmptyText = await page.locator('.mf-empty').first().innerText().catch(() => null)
        console.log(`REVERSE R3 noMatchEmptyText=${JSON.stringify(noMatchEmptyText)}`)
        await search.fill('zzz-no-match-360-long-string')
        await page.setViewportSize({ width: 360, height: 640 })
        await sleep(350)
        const measured = await page.evaluate(() => {
          const pop = document.querySelector('[data-mf-popover]')
          const think = pop ? pop.querySelector('[data-mf-think-bar]') : null
          const pick = (el) => {
            if (!el) return null
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }
          }
          return {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            popover: pick(pop),
            thinkBar: pick(think),
            rows: document.querySelectorAll('[data-mf-model]').length,
            emptyText: (document.querySelector('.mf-empty') || {}).textContent || null,
          }
        })
        console.log(`REVERSE R3 noMatchRows=${noMatchRows} narrow=${JSON.stringify(measured)}`)
        await shot('reverse-narrow-360.png')
        if (noMatchRows !== 0) throw new Error(`no-match search still showed ${noMatchRows} model rows`)
        if (measured.innerWidth !== 360 || measured.innerHeight !== 640) throw new Error(`measured viewport unexpected: ${JSON.stringify(measured)}`)
        const p = measured.popover
        if (!p) throw new Error('popover missing in narrow viewport')
        if (p.x < -0.5 || p.x + p.width > 360.5 || p.y < -0.5 || p.y + p.height > 640.5) throw new Error(`popover overflows 360x640: ${JSON.stringify(p)}`)
        if (!measured.thinkBar || measured.thinkBar.bottom > 640) throw new Error(`think bar not visible inside 640: ${JSON.stringify(measured.thinkBar)}`)
        if (measured.rows !== 0) throw new Error(`no-match long query still showed ${measured.rows} rows`)
        return JSON.stringify({ noMatchRows, measured })
      })
    }

    // ---------------------------------------------------------------- positive
    if (mode === 'positive') {
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await waitTrigger()
      await dismissWelcome()
      await sleep(800)

      await check('A1', async () => {
        const trigger = await triggerText()
        await openPopover()
        await waitFor(async () => (await countOf('[data-mf-provider]')) >= 3, 8000, 150, 'provider list')
        const providers = await page.locator('[data-mf-provider]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-provider')))
        const models = await page.locator('[data-mf-model]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-model')))
        const currentEffort = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
        const activeChip = await page.locator('.mf-effort-chip[aria-checked="true"]').first().getAttribute('data-mf-effort')
        const errors = pluginErrors()
        const observed = { trigger, providers, models, currentEffort, activeChip, pluginErrors: errors }
        console.log(`POSITIVE A1 observed=${JSON.stringify(observed)}`)
        await shot('positive-two-pane.png')
        if (trigger !== 'DeepSeek V4 · High') throw new Error(`trigger text unexpected: ${JSON.stringify(trigger)}`)
        if (JSON.stringify(providers) !== JSON.stringify(['__model_favor_favorites__', 'alpha-cloud', 'beta-cloud'])) throw new Error(`providers unexpected: ${JSON.stringify(providers)}`)
        if (JSON.stringify(models) !== JSON.stringify(['deepseek-v4', 'deepseek-v4-flash'])) throw new Error(`models unexpected: ${JSON.stringify(models)}`)
        if (currentEffort !== 'High') throw new Error(`current effort tag unexpected: ${JSON.stringify(currentEffort)}`)
        if (activeChip !== 'high') throw new Error(`active chip unexpected: ${activeChip}`)
        if (errors.length !== 0) throw new Error(`plugin errors: ${JSON.stringify(errors)}`)
        return JSON.stringify(observed)
      })

      await check('A2', async () => {
        await page.locator('[data-mf-provider="beta-cloud"]').click()
        await sleep(300)
        const rows = await page.locator('[data-mf-model]').evaluateAll(els => els.map(el => ({
          id: el.getAttribute('data-mf-model'),
          provider: el.getAttribute('data-provider-id'),
        })))
        const search = page.locator('input[placeholder="搜索模型…"]:visible').first()
        await search.fill('glm')
        await sleep(250)
        const filtered = await page.locator('[data-mf-model]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-model')))
        console.log(`POSITIVE A2 betaRows=${JSON.stringify(rows)} filtered=${JSON.stringify(filtered)}`)
        await shot('positive-provider-switched.png')
        if (rows.length !== 2 || rows.some(r => r.provider !== 'beta-cloud')) throw new Error(`beta rows unexpected: ${JSON.stringify(rows)}`)
        if (JSON.stringify(rows.map(r => r.id)) !== JSON.stringify(['qwen4-max', 'glm-5-3'])) throw new Error(`beta model ids unexpected: ${JSON.stringify(rows)}`)
        if (JSON.stringify(filtered) !== JSON.stringify(['glm-5-3'])) throw new Error(`filter'd glm result unexpected: ${JSON.stringify(filtered)}`)
        await search.fill('')
        await sleep(200)
        await page.locator('[data-mf-provider="alpha-cloud"]').click()
        await sleep(250)
        return JSON.stringify({ rows, filtered })
      })

      await check('A3', async () => {
        await page.locator('[data-mf-provider="beta-cloud"]').click()
        await sleep(250)
        await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').click()
        await sleep(200)
        await page.locator('[data-mf-star="beta-cloud/glm-5-3"]').click()
        await sleep(200)
        await page.locator('[data-mf-favorites] [data-mf-unstar="beta-cloud/qwen4-max"]').click()
        await sleep(200)
        await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').click()
        await sleep(200)
        await page.locator('[data-mf-provider="alpha-cloud"]').click()
        await sleep(250)
        await page.locator('[data-mf-model="deepseek-v4-flash"]').click({ button: 'right' })
        await sleep(250)
        const rawAfterOps = await readStorage(FAV_KEY)
        const stored = JSON.parse(rawAfterOps || '[]')
        const keys = stored.map(item => `${item.provider}/${item.model}`).sort()
        const expectedKeys = ['alpha-cloud/deepseek-v4-flash', 'beta-cloud/glm-5-3', 'beta-cloud/qwen4-max']
        console.log(`POSITIVE A3 readQuery="localStorage.getItem('${FAV_KEY}')" raw=${JSON.stringify(rawAfterOps)} keys=${JSON.stringify(keys)}`)
        await shot('positive-favorites.png')
        if (stored.length !== 3 || JSON.stringify(keys) !== JSON.stringify(expectedKeys)) throw new Error(`favorites storage unexpected: ${JSON.stringify(rawAfterOps)}`)

        await openPopoverAfterReload()
        const favText = normalizeText(await page.locator('[data-mf-favorites]').innerText())
        const rawAfterReload = await readStorage(FAV_KEY)
        const storedAfterReload = JSON.parse(rawAfterReload || '[]')
        const triggerAfterReload = await triggerText()
        console.log(`POSITIVE A3 afterReload favText=${JSON.stringify(favText)} storedLength=${storedAfterReload.length} trigger=${JSON.stringify(triggerAfterReload)}`)
        await shot('positive-after-reload.png')
        for (const label of ['Qwen 4 Max', 'GLM-5.3', 'DeepSeek V4 Flash']) {
          if (!favText.includes(label)) throw new Error(`favorites after reload missing ${label}: ${favText}`)
        }
        if (storedAfterReload.length !== 3) throw new Error(`stored favorites after reload length=${storedAfterReload.length}`)
        return JSON.stringify({ rawAfterOps, keys, favText, storedAfterReload: storedAfterReload.length })
      })

      await check('A4', async () => {
        await page.locator('[data-mf-provider="alpha-cloud"]').click()
        await sleep(250)
        await page.locator('[data-mf-model="deepseek-v4"] .mf-model-main').click()
        await sleep(350)
        await page.locator('[data-mf-think-bar] [data-mf-effort="max"]').click()
        await waitFor(async () => (await triggerText()) === 'DeepSeek V4 · Max', 8000, 150, 'trigger DeepSeek V4 · Max')
        const currentTag = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
        const selectedRowText = normalizeText(await page.locator('[data-mf-model="deepseek-v4"] .mf-model-name').innerText())
        const rawEff = await readStorage(EFF_KEY)
        const parsedEff = JSON.parse(rawEff || '{}')
        const effortValue = parsedEff['["alpha-cloud","deepseek-v4"]']
        console.log(`POSITIVE A4 trigger=${JSON.stringify(await triggerText())} currentTag=${currentTag} selectedRow=${JSON.stringify(selectedRowText)} effortsRaw=${JSON.stringify(rawEff)}`)
        if (currentTag !== 'Max') throw new Error(`current tag unexpected: ${JSON.stringify(currentTag)}`)
        if (selectedRowText !== 'DeepSeek V4 · Max') throw new Error(`selected row unexpected: ${JSON.stringify(selectedRowText)}`)
        if (effortValue !== 'max') throw new Error(`effort storage unexpected: ${JSON.stringify(rawEff)}`)

        await reloadToApp()
        await waitFor(async () => (await triggerText()) === 'DeepSeek V4 · Max', 12000, 200, 'restored trigger after reload')
        await openPopover()
        const tagAfter = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
        const triggerAfter = await triggerText()
        console.log(`POSITIVE A4 afterReload trigger=${JSON.stringify(triggerAfter)} currentTag=${tagAfter}`)
        await shot('positive-think-max.png')
        if (tagAfter !== 'Max') throw new Error(`current tag after reload unexpected: ${tagAfter}`)
        return JSON.stringify({ currentTag, selectedRowText, effortValue, tagAfter, triggerAfter })
      })

      await check('A5', async () => {
        await closePopover()
        await runSlashModel()
        await page.locator('[data-mf-modal]').first().waitFor({ state: 'visible', timeout: 8000 })
        const modalState = await page.evaluate(() => ({
          popoverCount: document.querySelectorAll('[data-mf-popover]').length,
          visibleSearchInputs: Array.from(document.querySelectorAll('input[placeholder="搜索模型…"]')).filter(el => el.getBoundingClientRect().width > 0).length,
          modalProviders: document.querySelectorAll('[data-mf-modal] [data-mf-provider]').length,
          modalThinkBars: document.querySelectorAll('[data-mf-modal] [data-mf-think-bar]').length,
        }))
        console.log(`POSITIVE A5 modal=${JSON.stringify(modalState)}`)
        await shot('positive-slash-model-modal.png')
        if (modalState.popoverCount !== 0) throw new Error(`popover open alongside modal: ${modalState.popoverCount}`)
        if (modalState.visibleSearchInputs !== 1) throw new Error(`visible search inputs=${modalState.visibleSearchInputs}`)
        if (modalState.modalProviders < 3) throw new Error(`modal providers=${modalState.modalProviders}`)
        if (modalState.modalThinkBars !== 1) throw new Error(`modal think bars=${modalState.modalThinkBars}`)
        await page.keyboard.press('Escape')
        await page.locator('[data-mf-modal]').waitFor({ state: 'detached', timeout: 5000 })
        return JSON.stringify(modalState)
      })

      await check('A6', async () => {
        await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', '') })
        await sleep(250)
        await openPopover()
        const colors = await page.evaluate(() => {
          const menu = document.querySelector('[data-mf-popover]')
          const panel = document.querySelector('[data-mf-panel]')
          return {
            menuBackground: getComputedStyle(menu).backgroundColor,
            panelColor: getComputedStyle(panel).color,
          }
        })
        const bgParsed = parseRgb(colors.menuBackground)
        const fgParsed = parseRgb(colors.panelColor)
        const bgLum = bgParsed ? luminance(bgParsed) : null
        const fgLum = fgParsed ? luminance(fgParsed) : null
        console.log(`POSITIVE A6 dark colors=${JSON.stringify(colors)} luminance bg=${bgLum} fg=${fgLum}`)
        if (bgLum === null || fgLum === null) throw new Error(`unparsed colors: ${JSON.stringify(colors)}`)
        if (bgLum > 0.12) throw new Error(`dark menu bg not dark: ${colors.menuBackground} lum=${bgLum}`)
        if (fgLum < 0.4) throw new Error(`dark panel text not light: ${colors.panelColor} lum=${fgLum}`)
        await shot('positive-dark-theme.png')
        await closePopover()
        await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme') })
        await sleep(200)

        await page.setViewportSize({ width: 520, height: 800 })
        await sleep(300)
        await openPopover()
        const narrow = await page.evaluate(() => {
          const pick = (el) => {
            if (!el) return null
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right }
          }
          return {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            popover: pick(document.querySelector('[data-mf-popover]')),
            thinkBar: pick(document.querySelector('[data-mf-popover] [data-mf-think-bar]')),
          }
        })
        console.log(`POSITIVE A6 narrow520=${JSON.stringify(narrow)}`)
        const pbox = narrow.popover
        if (!pbox) throw new Error('narrow popover missing')
        if (pbox.x < -0.5 || pbox.right > 520.5 || pbox.y < -0.5 || pbox.bottom > 800.5) throw new Error(`520x800 popover overflow: ${JSON.stringify(pbox)}`)
        if (!narrow.thinkBar || narrow.thinkBar.bottom > 800) throw new Error(`520x800 think bar not visible: ${JSON.stringify(narrow.thinkBar)}`)
        await shot('positive-narrow-520.png')
        await closePopover()

        await runSlashModel()
        await page.locator('[data-mf-modal]').first().waitFor({ state: 'visible', timeout: 8000 })
        const modalBox = await page.locator('[data-mf-modal]').first().boundingBox()
        console.log(`POSITIVE A6 narrowModal520=${JSON.stringify(modalBox)}`)
        if (!modalBox || modalBox.x < -0.5 || modalBox.x + modalBox.width > 520.5) throw new Error(`520 narrow modal overflow: ${JSON.stringify(modalBox)}`)
        await page.keyboard.press('Escape')
        await page.locator('[data-mf-modal]').waitFor({ state: 'detached', timeout: 5000 })
        await closePopover()
        return JSON.stringify({ colors, narrow, modalBox })
      })
    }
  } catch (error) {
    record('FAIL', 'HARNESS', error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error))
  } finally {
    try { if (browser) await browser.close() } catch { /* ignore */ }
    if (server && server.exitCode === null) {
      server.kill('SIGTERM')
      await sleep(1500)
      if (server.exitCode === null) await sleep(1000)
      if (server.exitCode === null) server.kill('SIGKILL')
    }
    const startupLines = serverLog.split('\n').filter(line => line.trim() !== '').slice(0, 12)
    console.log(`SERVER port=${port} loginUrlMatched=${loginUrl !== null} exitCode=${server.exitCode}`)
    console.log(`SERVER startup lines (redacted):\n${startupLines.map(line => redact(line)).join('\n')}`)
    if (withPlugin) {
      const errors = pluginErrors()
      console.log(`PLUGIN_ERRORS count=${errors.length}${errors.length ? ` lines=${JSON.stringify(errors)}` : ''}`)
    }
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }

  if (mode === 'baseline') {
    console.log(failed === 0 ? 'BASELINE SUMMARY PASS' : `BASELINE SUMMARY FAIL pass=${passed} fail=${failed}`)
  } else if (mode === 'reverse') {
    console.log(`REVERSE SUMMARY pass=${passed} fail=${failed}`)
  } else {
    console.log(`POSITIVE SUMMARY pass=${passed} fail=${failed}`)
  }
  if (failed > 0) process.exitCode = 1
}

main().catch(error => {
  console.error(redact(error instanceof Error ? (error.stack || error.message) : String(error)))
  process.exitCode = 1
})
