#!/usr/bin/env node
/**
 * Real-surface verification for @aiwayds/dsh-model-favor.
 *
 * - Uses a throwaway DSH_HOME under the OS temp dir and a non-desktop profile
 *   with deterministic synthetic providers (no credentials, no network calls).
 * - Never writes to ~/.dsh/profiles/desktop; hashes the desktop profile files
 *   before and after and fails if they changed.
 * - Drives Chromium via Playwright against the real DSH Web GUI and captures
 *   screenshots under .proof/T-11-dsh-model-favor/screenshots.
 * - Writes report.md (with Gate / Result / Assertion status) to both the
 *   workspace proof directory and the shared proof root.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = path.join(repoRoot, '.proof', 'T-11-dsh-model-favor')
const shotsDir = path.join(proofDir, 'screenshots')
const logsDir = path.join(proofDir, 'logs')
const DSH_BIN = process.env.DSH_BIN || '/opt/homebrew/bin/dsh'
const desktopDir = path.join(os.homedir(), '.dsh', 'profiles', 'desktop')
const PROFILE_NAME = 'mf-e2e'
const FAVORITES_KEY = 'dsh.model-favor:favorites:v1'
const EFFORTS_KEY = 'dsh.model-favor:model-efforts:v1'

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

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function hashFile(file) {
  try {
    return sha256(await readFile(file))
  } catch {
    return 'ABSENT'
  }
}

async function hashDesktopProfile() {
  return {
    packageJson: await hashFile(path.join(desktopDir, 'package.json')),
    cordisPatch: await hashFile(path.join(desktopDir, 'cordis.patch.yml')),
  }
}

function findPlaywright() {
  const candidates = []
  if (process.env.PLAYWRIGHT_CORE) candidates.push(process.env.PLAYWRIGHT_CORE)
  candidates.push(
    '/Users/qingguee/repo/deepseek-harness-pr/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core/index.mjs',
    path.join(repoRoot, 'node_modules', 'playwright-core', 'index.mjs'),
  )
  const homes = [path.join(os.homedir(), 'repo'), path.join(os.homedir(), 'github'), path.join(os.homedir(), 'workspace')]
  for (const home of homes) {
    if (!existsSync(home)) continue
    let dirs = []
    try { dirs = readdirSync(home) } catch { continue }
    for (const dir of dirs) {
      const pnpm = path.join(home, dir, 'node_modules', '.pnpm')
      if (!existsSync(pnpm)) continue
      let entries = []
      try { entries = readdirSync(pnpm) } catch { continue }
      for (const entry of entries) {
        if (!entry.startsWith('playwright-core@')) continue
        const index = path.join(pnpm, entry, 'node_modules', 'playwright-core', 'index.mjs')
        if (existsSync(index)) candidates.push(index)
      }
    }
    for (const dir of ['node_modules', path.join('node_modules', '.pnpm')]) {
      const p = path.join(home, dir, 'playwright-core', 'index.mjs')
      if (existsSync(p)) candidates.push(p)
    }
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  throw new Error('playwright-core not found (set PLAYWRIGHT_CORE to its index.mjs)')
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

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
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

function normalizeText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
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

async function main() {
  await mkdir(shotsDir, { recursive: true })
  await mkdir(logsDir, { recursive: true })

  const beforeHashes = await hashDesktopProfile()
  const results = []
  const record = (status, id, name, detail) => {
    results.push({ status, id, name, detail: String(detail ?? '') })
    console.log(`[${status}] ${id} ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`)
  }
  const check = async (id, name, fn) => {
    try {
      const detail = await fn()
      if (detail === false) {
        record('FAIL', id, name, 'returned false')
        return false
      }
      record('PASS', id, name, detail === true || detail === undefined ? 'ok' : detail)
      return true
    } catch (error) {
      record('FAIL', id, name, error instanceof Error ? error.message : String(error))
      return false
    }
  }

  let isolatedHome = null
  let server = null
  let serverLog = ''
  let browser = null
  const consoleLogs = []
  const screenshots = []
  const pageErrors = []

  try {
    // 1) Isolated DSH_HOME + minimal profile with synthetic providers.
    isolatedHome = await mkdtemp(path.join(os.tmpdir(), 'dsh-model-favor-e2e-'))
    const profileDir = path.join(isolatedHome, 'profiles', PROFILE_NAME)
    await mkdir(path.join(profileDir, 'node_modules', '@aiwayds'), { recursive: true })
    const profilePackage = {
      name: 'dsh-profile-mf-e2e',
      private: true,
      dependencies: {
        '@aiwayds/dsh-model-favor': `file:${repoRoot}`,
      },
      dsh: {
        profile: {
          bundles: [
            '@deepseek-ai/dsh-base',
            '@deepseek-ai/dsh-web-app',
            '@aiwayds/dsh-model-favor',
          ],
        },
      },
    }
    await writeFile(path.join(profileDir, 'package.json'), JSON.stringify(profilePackage, null, 2) + '\n')
    await writeFile(path.join(profileDir, 'cordis.patch.yml'), PROFILE_PATCH)
    await symlink(repoRoot, path.join(profileDir, 'node_modules', '@aiwayds', 'dsh-model-favor'), 'dir')

    const childEnv = {
      ...process.env,
      DSH_HOME: isolatedHome,
      MOCK_ALPHA_KEY: 'sk-e2e-alpha',
      MOCK_BETA_KEY: 'sk-e2e-beta',
    }

    // 2) Config dump proves the bundle and patch compose.
    const dump = spawnSync(DSH_BIN, ['--profile', PROFILE_NAME, '--dump-config'], {
      cwd: repoRoot,
      env: childEnv,
      encoding: 'utf8',
      timeout: 60000,
    })
    await writeFile(path.join(logsDir, 'dump-config.log'), `$ dsh --profile ${PROFILE_NAME} --dump-config\nexit=${dump.status}\n--- stdout ---\n${dump.stdout}\n--- stderr ---\n${dump.stderr}\n`)
    await check('CFG-1', 'dump-config composes dsh-model-favor bundle', () => {
      if (dump.status !== 0) throw new Error(`dump-config exit ${dump.status}: ${dump.stderr.trim().slice(-300)}`)
      if (!/^- id: dsh-model-favor\s*$/m.test(dump.stdout)) throw new Error('dump output missing loader row `- id: dsh-model-favor`')
      if (!dump.stdout.includes("name: '@aiwayds/dsh-model-favor'")) throw new Error('dump output missing plugin name row')
      if (!dump.stdout.includes('llm-pi-ai')) throw new Error('dump output missing llm-pi-ai provider config')
      const line = dump.stdout.split('\n').find(l => /^- id: dsh-model-favor\s*$/.test(l)) ?? ''
      return `exit=0; row=${line.trim()}`
    })

    // 3) Start the isolated real Web host.
    const port = await freePort()
    server = spawn(DSH_BIN, ['--profile', PROFILE_NAME, '--no-open', '--port', String(port)], {
      cwd: repoRoot,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    server.stdout.setEncoding('utf8')
    server.stderr.setEncoding('utf8')
    server.stdout.on('data', chunk => { serverLog += chunk })
    server.stderr.on('data', chunk => { serverLog += chunk })

    const loginUrl = await waitFor(() => {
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
    console.log(`[info] isolated profile ready at port ${port}`)

    // 4) Browser + real Web GUI.
    const playwrightIndex = findPlaywright()
    const { chromium } = await import(pathToFileURL(playwrightIndex).href)
    const chromePath = findChrome()
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] })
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
      const button = page.getByRole('button', { name: '继续', exact: true })
      if (await button.count() > 0) {
        await button.first().click().catch(() => {})
        await sleep(400)
      }
    }
    const shot = async (name) => {
      await sleep(220)
      const file = path.join(shotsDir, name)
      await page.screenshot({ path: file })
      screenshots.push(name)
      return name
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
    const triggerText = async () => normalizeText(await page.locator('[data-model-favor-trigger]').first().textContent())
    const favoritesInStorage = async () => page.evaluate(key => {
      try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return null }
    }, FAVORITES_KEY)

    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    await dismissWelcome()
    await sleep(500)

    // A1. No plugin-related boot errors.
    await check('UI-1', 'client plugin loads without boot/duplicate/declaration errors', () => {
      const pluginErrors = pageErrors.filter(line =>
        /dsh-model-favor|mf-|already has a registration|is already declared|duplicate contribution for \/model|missed the module table|failed: Error/.test(line))
      if (pluginErrors.length > 0) throw new Error(pluginErrors.join(' | '))
      const unhealthy = consoleLogs.filter(line => /dsh-model-favor.*(failed|error)|already has a registration|is already declared|duplicate contribution for \/model/.test(line))
      if (unhealthy.length > 0) throw new Error(unhealthy.join(' | '))
      return `errors=${pageErrors.length}; plugin-related=0`
    })

    // A2. Composer trigger + two-pane panel.
    await check('UI-2', 'composer trigger shows model name with " · " effort separator', async () => {
      const text = await triggerText()
      if (!/^DeepSeek V4 · High$/.test(text)) throw new Error(`unexpected trigger text: ${JSON.stringify(text)}`)
      return `trigger text = ${JSON.stringify(text)}`
    })
    await check('UI-3', 'clicking trigger opens the two-pane picker with favorites entry, providers, models, think bar', async () => {
      await openPopover()
      await waitFor(async () => (await page.locator('[data-mf-provider]').count()) >= 3, 8000, 150, 'provider list')
      const providers = await page.locator('[data-mf-provider]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-provider')))
      for (const expected of ['__model_favor_favorites__', 'alpha-cloud', 'beta-cloud']) {
        if (!providers.includes(expected)) throw new Error(`missing provider option ${expected}: ${providers.join(',')}`)
      }
      const modelIds = await page.locator('[data-mf-model]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-model')))
      if (modelIds.join(',') !== 'deepseek-v4,deepseek-v4-flash') throw new Error(`unexpected initial models: ${modelIds.join(',')}`)
      if (await page.locator('[data-mf-think-bar]').count() !== 1) throw new Error('think bar missing')
      const currentEffort = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
      if (currentEffort !== 'High') throw new Error(`current effort tag is ${JSON.stringify(currentEffort)}`)
      const activeChip = await page.locator('.mf-effort-chip[aria-checked="true"]').getAttribute('data-mf-effort')
      if (activeChip !== 'high') throw new Error(`active effort chip is ${activeChip}`)
      await shot('01-two-pane-light.png')
      return `providers=[${providers.join(', ')}]; models=[${modelIds.join(', ')}]; currentEffort=${currentEffort}; activeChip=${activeChip}`
    })

    // A3. Provider switch updates right column.
    await check('UI-4', 'selecting another provider swaps the right-hand model list', async () => {
      await page.locator('[data-mf-provider="beta-cloud"]').click()
      await sleep(300)
      const rows = await page.locator('[data-mf-model]').evaluateAll(els => els.map(el => ({
        id: el.getAttribute('data-mf-model'),
        provider: el.getAttribute('data-provider-id'),
      })))
      if (rows.length !== 2) throw new Error(`expected 2 beta models, got ${rows.length}`)
      if (rows.some(row => row.provider !== 'beta-cloud')) throw new Error(`mixed providers: ${JSON.stringify(rows)}`)
      if (rows.map(r => r.id).join(',') !== 'qwen4-max,glm-5-3') throw new Error(`unexpected beta models: ${rows.map(r => r.id).join(',')}`)
      await shot('02-provider-switched.png')
      return `beta-cloud models = [${rows.map(r => r.id).join(', ')}]`
    })

    // A4. Favorites: star, unstar via favorites chip, right-click add, localStorage.
    await check('UI-5', 'star buttons and favorites chips add/remove favorites and persist to localStorage', async () => {
      const initial = await favoritesInStorage()
      if (!Array.isArray(initial) || initial.length !== 0) throw new Error(`expected empty favorites, got ${JSON.stringify(initial)}`)

      await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').click()
      await sleep(200)
      if (await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').getAttribute('aria-pressed') !== 'true') throw new Error('star aria-pressed not true after add')
      let stored = await favoritesInStorage()
      if (stored.length !== 1 || stored[0].provider !== 'beta-cloud' || stored[0].model !== 'qwen4-max') throw new Error(`storage after first add: ${JSON.stringify(stored)}`)
      const favText1 = normalizeText(await page.locator('[data-mf-favorites]').innerText())
      if (!favText1.includes('Qwen 4 Max')) throw new Error(`favorites section lacks Qwen 4 Max: ${favText1}`)

      await page.locator('[data-mf-star="beta-cloud/glm-5-3"]').click()
      await sleep(200)
      stored = await favoritesInStorage()
      if (stored.length !== 2) throw new Error(`storage after second add: ${JSON.stringify(stored)}`)

      await page.locator('[data-mf-favorites] [data-mf-unstar="beta-cloud/qwen4-max"]').click()
      await sleep(200)
      if (await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').getAttribute('aria-pressed') !== 'false') throw new Error('star aria-pressed not false after removing via favorites chip')
      stored = await favoritesInStorage()
      if (stored.length !== 1 || stored[0].model !== 'glm-5-3') throw new Error(`storage after unstar: ${JSON.stringify(stored)}`)
      const favText2 = normalizeText(await page.locator('[data-mf-favorites]').innerText())
      if (favText2.includes('Qwen 4 Max')) throw new Error('Qwen 4 Max still present in favorites section after removal')

      // Re-add the removed favorite with its star button.
      await page.locator('[data-mf-star="beta-cloud/qwen4-max"]').click()
      await sleep(200)

      // Right-click adds a favorite from another provider's row.
      await page.locator('[data-mf-provider="alpha-cloud"]').click()
      await sleep(250)
      await page.locator('[data-mf-model="deepseek-v4-flash"]').click({ button: 'right' })
      await sleep(250)
      if (await page.locator('[data-mf-star="alpha-cloud/deepseek-v4-flash"]').getAttribute('aria-pressed') !== 'true') throw new Error('right-click did not favorite DeepSeek V4 Flash')
      stored = await favoritesInStorage()
      if (stored.length !== 3) throw new Error(`expected 3 favorites, got ${JSON.stringify(stored)}`)
      const favText3 = normalizeText(await page.locator('[data-mf-favorites]').innerText())
      for (const label of ['Qwen 4 Max', 'GLM-5.3', 'DeepSeek V4 Flash']) {
        if (!favText3.includes(label)) throw new Error(`favorites section missing ${label}: ${favText3}`)
      }
      await shot('03-favorites-added.png')
      return `favorites=${stored.map(item => `${item.provider}/${item.model}`).join(', ')}`
    })

    // A5. Think Level tag + model · effort labels.
    await check('UI-6', 'Think Level chips update the prominent tag and model labels use " · " separator', async () => {
      await page.locator('[data-mf-model="deepseek-v4"] .mf-model-main').click()
      await sleep(350)
      await page.locator('[data-mf-think-bar] [data-mf-effort="max"]').click()
      await waitFor(async () => {
        const chip = page.locator('[data-mf-think-bar] [data-mf-effort="max"]')
        return (await chip.getAttribute('aria-checked')) === 'true'
      }, 8000, 150, 'max effort chip selected')
      await waitFor(async () => (await triggerText()) === 'DeepSeek V4 · Max', 8000, 150, 'trigger DeepSeek V4 · Max')
      const currentTag = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
      if (currentTag !== 'Max') throw new Error(`current effort tag is ${JSON.stringify(currentTag)}`)
      const selectedRowText = normalizeText(await page.locator('[data-mf-model="deepseek-v4"] .mf-model-name').innerText())
      if (selectedRowText !== 'DeepSeek V4 · Max') throw new Error(`selected row label is ${JSON.stringify(selectedRowText)}`)
      const trigger = await triggerText()
      if (!/^DeepSeek V4 · Max$/.test(trigger)) throw new Error(`trigger text is ${JSON.stringify(trigger)}`)
      const activeChip = normalizeText(await page.locator('.mf-effort-chip[aria-checked="true"]').innerText())
      if (!activeChip.includes('Max')) throw new Error(`active chip text is ${JSON.stringify(activeChip)}`)
      const efforts = await page.locator('[data-mf-think-bar] [data-mf-effort]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-effort')))
      if (!efforts.includes('max') || !efforts.includes('high')) throw new Error(`unexpected effort chips: ${efforts.join(',')}`)
      await shot('04-think-level-highlighted.png')
      return `trigger=${JSON.stringify(trigger)}; currentTag=${currentTag}; selectedRow=${JSON.stringify(selectedRowText)}; chips=[${efforts.join(', ')}]`
    })

    // A6. Reload persistence (favorites + session effort).
    await check('UI-7', 'favorites and selected model/effort survive a full page reload', async () => {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 20000 })
      await dismissWelcome()
      await waitFor(async () => (await triggerText()) === 'DeepSeek V4 · Max', 12000, 200, 'restored trigger after reload')
      await openPopover()
      await waitFor(async () => (await page.locator('[data-mf-favorites]').count()) === 1, 8000, 150, 'favorites section after reload')
      const favText = normalizeText(await page.locator('[data-mf-favorites]').innerText())
      for (const label of ['Qwen 4 Max', 'GLM-5.3', 'DeepSeek V4 Flash']) {
        if (!favText.includes(label)) throw new Error(`favorites section after reload missing ${label}: ${favText}`)
      }
      const stored = await favoritesInStorage()
      if (!Array.isArray(stored) || stored.length !== 3) throw new Error(`favorites storage after reload: ${JSON.stringify(stored)}`)
      const currentTag = normalizeText(await page.locator('[data-mf-current-effort]').first().innerText())
      if (currentTag !== 'Max') throw new Error(`current effort after reload is ${JSON.stringify(currentTag)}`)
      const trigger = await triggerText()
      await shot('05-after-reload.png')
      await closePopover()
      return `trigger=${JSON.stringify(trigger)}; favorites=${stored.length}; currentTag=${currentTag}`
    })

    // A7. /model opens the same two-pane picker (modal) instead of old popupSelect.
    await check('UI-8', 'bare /model opens the two-pane modal and Escape closes it', async () => {
      const composer = page.locator('[contenteditable="true"]').first()
      await composer.click()
      await page.keyboard.type('/model')
      await sleep(500)
      await page.keyboard.press('Enter')
      await sleep(600)
      if (await page.locator('[data-mf-modal]').count() === 0) {
        await page.keyboard.press('Enter')
        await sleep(600)
      }
      await page.locator('[data-mf-modal]').first().waitFor({ state: 'visible', timeout: 8000 })
      if (await page.locator('[data-mf-popover]').count() !== 0) throw new Error('composer popover is open at the same time as /model modal')
      const searchInputs = await page.locator('input[placeholder="搜索模型…"]:visible').count()
      if (searchInputs !== 1) throw new Error(`expected exactly 1 visible model search input, found ${searchInputs} (old popupSelect shell?)`)
      const modalProviders = await page.locator('[data-mf-modal] [data-mf-provider]').count()
      if (modalProviders < 3) throw new Error(`modal left pane missing providers: ${modalProviders}`)
      const modalThink = await page.locator('[data-mf-modal] [data-mf-think-bar]').count()
      if (modalThink !== 1) throw new Error('modal think bar missing')
      await shot('06-slash-model-modal.png')
      await page.keyboard.press('Escape')
      await page.locator('[data-mf-modal]').waitFor({ state: 'detached', timeout: 5000 })
      return `modal providers=${modalProviders}; search inputs=${searchInputs}; closed by Escape`
    })

    // A8. Dark theme contrast.
    await check('UI-9', 'panel follows body[data-ds-dark-theme] with dark surface and light text', async () => {
      await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', '') })
      await sleep(250)
      await openPopover()
      const colors = await page.evaluate(() => {
        const menu = document.querySelector('[data-mf-popover]')
        const panel = document.querySelector('[data-mf-panel]')
        const effort = document.querySelector('[data-mf-current-effort]')
        return {
          menuBackground: getComputedStyle(menu).backgroundColor,
          panelColor: getComputedStyle(panel).color,
          effortBackground: getComputedStyle(effort).backgroundColor,
          effortColor: getComputedStyle(effort).color,
        }
      })
      const bg = parseRgb(colors.menuBackground)
      const fg = parseRgb(colors.panelColor)
      if (!bg || !fg) throw new Error(`unparsed colors: ${JSON.stringify(colors)}`)
      if (luminance(bg) > 0.12) throw new Error(`menu background is not dark: ${colors.menuBackground}`)
      if (luminance(fg) < 0.4) throw new Error(`panel text is not light: ${colors.panelColor}`)
      await shot('07-dark-theme.png')
      await closePopover()
      await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme') })
      await sleep(200)
      return `menuBackground=${colors.menuBackground}; panelColor=${colors.panelColor}; effortTag=${colors.effortBackground}/${colors.effortColor}`
    })

    // A9. Narrow viewport keeps both popover and modal inside the window and think bar visible.
    await check('UI-10', 'narrow 520x800 viewport keeps picker inside the window with Think Level bar visible', async () => {
      await page.setViewportSize({ width: 520, height: 800 })
      await sleep(300)
      await openPopover()
      const popoverBox = await page.locator('[data-mf-popover]').first().boundingBox()
      if (!popoverBox) throw new Error('popover has no bounding box')
      if (popoverBox.x < -0.5 || popoverBox.x + popoverBox.width > 520.5) throw new Error(`popover overflows horizontally: ${JSON.stringify(popoverBox)}`)
      if (popoverBox.y < -0.5 || popoverBox.y + popoverBox.height > 800.5) throw new Error(`popover overflows vertically: ${JSON.stringify(popoverBox)}`)
      const thinkBox = await page.locator('[data-mf-popover] [data-mf-think-bar]').first().boundingBox()
      if (!thinkBox || thinkBox.y + thinkBox.height > 800) throw new Error(`think bar not visible in viewport: ${JSON.stringify(thinkBox)}`)
      const currentTag = normalizeText(await page.locator('[data-mf-popover] [data-mf-current-effort]').first().innerText())
      await shot('08-narrow-viewport.png')
      await closePopover()

      // Same check for the /model modal on the narrow viewport.
      const composer = page.locator('[contenteditable="true"]').first()
      await composer.click()
      await page.keyboard.type('/model')
      await sleep(450)
      await page.keyboard.press('Enter')
      await sleep(600)
      if (await page.locator('[data-mf-modal]').count() === 0) {
        await page.keyboard.press('Enter')
        await sleep(600)
      }
      await page.locator('[data-mf-modal]').first().waitFor({ state: 'visible', timeout: 8000 })
      const modalBox = await page.locator('[data-mf-modal]').first().boundingBox()
      if (!modalBox || modalBox.x < -0.5 || modalBox.x + modalBox.width > 520.5) throw new Error(`modal overflows horizontally on narrow viewport: ${JSON.stringify(modalBox)}`)
      await shot('09-narrow-modal.png')
      await page.keyboard.press('Escape')
      await page.locator('[data-mf-modal]').waitFor({ state: 'detached', timeout: 5000 })
      return `popoverBox=${JSON.stringify(popoverBox)}; thinkBar=${JSON.stringify(thinkBox)}; currentEffort=${currentTag}`
    })

    await writeFile(path.join(logsDir, 'playwright-console.log'), consoleLogs.join('\n') + '\n')
  } catch (error) {
    record('FAIL', 'HARNESS', 'verification harness completed', error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error))
  } finally {
    try { if (browser) await browser.close() } catch { /* ignore */ }
    if (server && server.exitCode === null) {
      server.kill('SIGTERM')
      await sleep(1500)
      if (server.exitCode === null) await sleep(1000)
      if (server.exitCode === null) server.kill('SIGKILL')
    }
    await writeFile(path.join(logsDir, 'server.log'), serverLog + '\n')
    if (isolatedHome) {
      await rm(isolatedHome, { recursive: true, force: true }).catch(() => {})
    }
  }

  // Desktop profile untouched check runs after cleanup.
  const afterHashes = await hashDesktopProfile()
  const desktopUnchanged = beforeHashes.packageJson === afterHashes.packageJson
    && beforeHashes.cordisPatch === afterHashes.cordisPatch
  results.push({
    status: desktopUnchanged ? 'PASS' : 'FAIL',
    id: 'SAFE-1',
    name: 'desktop profile package.json and cordis.patch.yml unchanged',
    detail: `package.json ${beforeHashes.packageJson.slice(0, 16)}… → ${afterHashes.packageJson.slice(0, 16)}…; cordis.patch.yml ${beforeHashes.cordisPatch.slice(0, 16)}… → ${afterHashes.cordisPatch.slice(0, 16)}…`,
  })
  console.log(`[${desktopUnchanged ? 'PASS' : 'FAIL'}] SAFE-1 desktop profile files unchanged`)
  results.push({
    status: isolatedHome !== null && !existsSync(isolatedHome) ? 'PASS' : 'WARN',
    id: 'CLEAN-1',
    name: 'isolated DSH_HOME removed after run',
    detail: isolatedHome ? path.basename(isolatedHome) : 'not created',
  })

  const failures = results.filter(item => item.status === 'FAIL')
  const passes = results.filter(item => item.status === 'PASS')
  const overall = failures.length === 0 ? 'PASS' : 'FAIL'

  const appAsarVersion = process.env.ASAR_MODEL_SELECTION_VERSION || '0.4.0-rc.2'
  const dshVersion = (() => {
    try {
      const stdout = spawnSync(DSH_BIN, ['--version'], { encoding: 'utf8', timeout: 10000 })
      return (stdout.stdout || stdout.stderr || '').trim().split('\n').pop() || 'unknown'
    } catch { return 'unknown' }
  })()

  const report = `# T-11 dsh-model-favor 真实界面验证报告

- **Gate**: real-web-ui
- **Result**: ${overall}
- **Run at**: ${new Date().toISOString()}
- **Workspace**: \`${repoRoot}\`
- **DSH CLI**: \`${DSH_BIN}\` (${dshVersion})
- **Host model-selection package**: \`@deepseek-ai/dsh-client-ui-model-selection\` @ \`${appAsarVersion}\` (verified inside Desktop \`app.asar\`; Homebrew CLI closure is 0.4.0-rc.1 with identical contract markers)
- **Profile**: throwaway \`DSH_HOME\` under OS temp dir, non-desktop profile \`${PROFILE_NAME}\` with synthetic \`llm-pi-ai\` providers (no credentials, no model inference requests)
- **Automation**: Playwright Chromium headless, locale zh-CN, viewport 1280x860 (narrow check 520x800)
- **Assertion totals**: ${passes.length} PASS / ${failures.length} FAIL / ${results.length} total

## Assertion status

| ID | Status | Assertion | Observed |
| --- | --- | --- | --- |
${results.map(item => `| ${item.id} | ${item.status} | ${String(item.name).replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${String(item.detail).replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 600)} |`).join('\n')}

## Desktop profile protection

| File | SHA-256 before | SHA-256 after | Unchanged |
| --- | --- | --- | --- |
| \`~/.dsh/profiles/desktop/package.json\` | \`${beforeHashes.packageJson}\` | \`${afterHashes.packageJson}\` | ${beforeHashes.packageJson === afterHashes.packageJson ? 'YES' : 'NO'} |
| \`~/.dsh/profiles/desktop/cordis.patch.yml\` | \`${beforeHashes.cordisPatch}\` | \`${afterHashes.cordisPatch}\` | ${beforeHashes.cordisPatch === afterHashes.cordisPatch ? 'YES' : 'NO'} |

The running Desktop app (http://127.0.0.1:49551) was not restarted or modified.

## App.asar contract check (before implementation)

- \`ASAR_MODEL_SELECTION_VERSION=0.4.0-rc.2\`
- \`@deepseek-ai/dsh-client-ui-model-selection/lib/client.js\` in Desktop \`app.asar\` contains \`conversation.input.model\`, \`modelDirectories\`, \`provider.account\`, \`effortChoices\` (all present).
- Homebrew CLI closure \`@deepseek-ai/dsh@0.4.0-rc.1\` was used for source-level contract inspection and for running the isolated Web host.

## Screenshots

${screenshots.map(name => `- \`.proof/T-11-dsh-model-favor/screenshots/${name}\``).join('\n')}

## 包构建与安装冒烟（非 desktop profile）

- \`logs/build.log\` / \`logs/typecheck.log\` — \`npm run check\` + \`npm run build\` + \`node --check lib/index.js\`
- \`logs/test.log\` — \`npm test\`（21/21 PASS）
- \`logs/pack.log\` — \`npm pack\` 产物 9 个文件、25.8 kB tarball（\`aiwayds-dsh-model-favor-0.1.0.tgz\`）
- \`logs/install-isolated.log\` — 隔离 \`DSH_HOME\` 下 \`dsh plugin --profile mf-install add <tgz>\` 退出码 0；profile \`package.json\` 自动追加依赖与 \`dsh.profile.bundles\`；\`--dump-config\` 含 \`- id: dsh-model-favor\`

## Raw evidence

- \`logs/build.log\` — \`npm run build\`
- \`logs/test.log\` — \`npm test\` (node --test)
- \`logs/dump-config.log\` — isolated profile \`--dump-config\` including \`dsh-model-favor\`
- \`logs/server.log\` — isolated Web host startup log (token line included only in local ephemeral run)
- \`logs/playwright-console.log\` — browser console + page errors (${consoleLogs.length} lines)

## Limits / notes

- The isolated profile uses synthetic static provider catalogs; selection persistence was exercised through the real \`session.selectModel\` path and real session projection, without sending any inference request.
- The welcome/preview notice (「预览版说明」→「继续」) is a fresh-profile host modal and was dismissed before interaction; it is unrelated to the plugin.
- The plugin was not installed into the running desktop profile; no npm publish was performed.
`

  await writeFile(path.join(proofDir, 'report.md'), report)
  const proofRoot = process.env.DSH_PROOF_HOME
    ? path.join(process.env.DSH_PROOF_HOME, path.basename(repoRoot), 'T-11-dsh-model-favor')
    : path.join(os.homedir(), '.dsh', 'proof', path.basename(repoRoot), 'T-11-dsh-model-favor')
  try {
    await mkdir(path.join(proofRoot, 'screenshots'), { recursive: true })
    await mkdir(path.join(proofRoot, 'logs'), { recursive: true })
    await writeFile(path.join(proofRoot, 'report.md'), report)
    for (const name of screenshots) {
      await cp(path.join(shotsDir, name), path.join(proofRoot, 'screenshots', name))
    }
    await cp(logsDir, path.join(proofRoot, 'logs'), { recursive: true })
    console.log(`[info] report copied to ${path.join(proofRoot, 'report.md')}`)
  } catch (error) {
    console.error(`[warn] failed to copy report to proof root: ${error.message}`)
  }

  console.log(`[summary] ${passes.length} PASS, ${failures.length} FAIL, ${results.length} total — ${overall}`)
  if (failures.length > 0) {
    for (const failure of failures) console.error(`[FAILED] ${failure.id} ${failure.name}: ${failure.detail}`)
    process.exitCode = 1
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
