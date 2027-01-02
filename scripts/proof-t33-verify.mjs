#!/usr/bin/env node
/**
 * T-33 v0.2.0 real-surface verification against an isolated DSH Web GUI.
 *
 * - Uses a throwaway DSH_HOME under the OS temp dir and a non-desktop profile
 *   with deterministic synthetic providers (no credentials, no network calls).
 * - Never writes to ~/.dsh/profiles/desktop; hashes the desktop profile files
 *   before and after and fails if they changed.
 * - Drives Chromium via Playwright against the real DSH Web GUI (with the
 *   official voice-input bundle mounted so the Favor button position between
 *   the model button and the voice microphone can be measured).
 * - Writes raw logs and screenshots to the proof directory (default:
 *   ~/.dsh/proof/dsh-dsh-model-favor-2/proof/t-33-verify).
 *
 * Modes:
 *   node scripts/proof-t33-verify.mjs                 # positive A1..A8 run
 *   node scripts/proof-t33-verify.mjs --mode=baseline --baseline-repo=/tmp/pre-change
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const argOf = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const MODE = argOf('mode', 'positive')
const BASELINE_REPO = argOf('baseline-repo', '')
const PROOF_DIR = process.env.MF_T33_PROOF_DIR || path.join(os.homedir(), '.dsh', 'proof', 'dsh-dsh-model-favor-2', 'proof', 't-33-verify')
const DSH_BIN = process.env.DSH_BIN || '/opt/homebrew/bin/dsh'
const desktopDir = path.join(os.homedir(), '.dsh', 'profiles', 'desktop')

const PROFILE_NAME = MODE === 'baseline' ? 'mf-t33-baseline' : 'mf-t33-e2e'
const FAVORITES_KEY = 'dsh.model-favor:favorites:v1'
const EFFORTS_KEY = 'dsh.model-favor:model-efforts:v1'
const USAGE_KEY = 'dsh.model-favor:usage:v1'
const T0 = 1767225600000

const PROFILE_PATCH = `# Synthetic providers for the isolated model-favor T-33 E2E profile (no network needed).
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
          - id: glm-5-4
            name: GLM-5.4
            input:
              - text
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              high: high
              max: max
- id: agent-default-model
  config:
    provider: beta-cloud
    model: qwen4-max
    reasoningEffort: medium
`

const PRESET = {
  favorites: [
    { provider: 'beta-cloud', model: 'qwen4-max' },
    { provider: 'alpha-cloud', model: 'deepseek-v4' },
    { provider: 'alpha-cloud', model: 'deepseek-v4-flash' },
    { provider: 'beta-cloud', model: 'glm-5-3' },
  ],
  efforts: {
    '["beta-cloud","qwen4-max"]': 'medium',
    '["alpha-cloud","deepseek-v4"]': 'high',
    '["alpha-cloud","deepseek-v4-flash"]': 'low',
    '["beta-cloud","glm-5-3"]': 'high',
  },
  usage: {
    '["beta-cloud","qwen4-max"]': { count: 20, lastUsedAt: T0 + 200 },
    '["alpha-cloud","deepseek-v4"]': { count: 19, lastUsedAt: T0 + 400 },
    '["alpha-cloud","deepseek-v4-flash"]': { count: 5, lastUsedAt: T0 + 100 },
    '["beta-cloud","glm-5-3"]': { count: 1, lastUsedAt: T0 + 3 },
  },
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}
async function hashFile(file) {
  try { return sha256(await readFile(file)) } catch { return 'ABSENT' }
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
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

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
function expect(cond, message) {
  if (!cond) throw new Error(message)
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

async function prepareProfile(repoDir, isolatedHome, withVoice) {
  const profileDir = path.join(isolatedHome, 'profiles', PROFILE_NAME)
  await mkdir(path.join(profileDir, 'node_modules', '@aiwayds'), { recursive: true })
  const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
  if (withVoice) bundles.push('@deepseek-ai/dsh-experimental-voice-input-bundle')
  bundles.push('@aiwayds/dsh-model-favor')
  const profilePackage = {
    name: MODE === 'baseline' ? 'dsh-profile-mf-t33-baseline' : 'dsh-profile-mf-t33-e2e',
    private: true,
    dependencies: { '@aiwayds/dsh-model-favor': `file:${repoDir}` },
    dsh: { profile: { bundles } },
  }
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify(profilePackage, null, 2) + '\n')
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), PROFILE_PATCH)
  await symlink(repoDir, path.join(profileDir, 'node_modules', '@aiwayds', 'dsh-model-favor'), 'dir')
  return profileDir
}

async function bootHost(repoDir, isolatedHome, proofDir, log, withVoice) {
  await prepareProfile(repoDir, isolatedHome, withVoice)
  const childEnv = {
    ...process.env,
    DSH_HOME: isolatedHome,
    MOCK_ALPHA_KEY: 'sk-e2e-alpha',
    MOCK_BETA_KEY: 'sk-e2e-beta',
  }
  const dump = spawnSync(DSH_BIN, ['--profile', PROFILE_NAME, '--dump-config'], {
    cwd: repoDir, env: childEnv, encoding: 'utf8', timeout: 60000,
  })
  await writeFile(path.join(proofDir, MODE === 'baseline' ? 'baseline-dump-config.log' : 'dump-config.log'), `$ dsh --profile ${PROFILE_NAME} --dump-config\nexit=${dump.status}\n--- stdout ---\n${dump.stdout}\n--- stderr ---\n${dump.stderr}\n`)
  log(`dump-config exit=${dump.status} has-model-favor=${/^- id: dsh-model-favor\s*$/m.test(dump.stdout)} has-voice=${dump.stdout.includes('ui-voice-input')}`)
  if (dump.status !== 0) throw new Error(`dump-config failed: ${dump.stderr.slice(-400)}`)

  const port = await freePort()
  const server = spawn(DSH_BIN, ['--profile', PROFILE_NAME, '--no-open', '--port', String(port)], {
    cwd: repoDir, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverLog = ''
  server.stdout.setEncoding('utf8')
  server.stderr.setEncoding('utf8')
  server.stdout.on('data', chunk => { serverLog += chunk })
  server.stderr.on('data', chunk => { serverLog += chunk })
  try {
    const loginUrl = await waitFor(() => {
      const match = serverLog.match(new RegExp(`http://127\\.0\\.0\\.1:${port}/\\?token=[^\\s]+`))
      return match ? match[0] : null
    }, 45000, 200, 'Web login URL in server output')
    await waitFor(async () => {
      try { await fetch(loginUrl, { redirect: 'manual' }); return true } catch { return false }
    }, 20000, 250, 'Web server HTTP response')
    return { server, loginUrl, port, getServerLog: () => serverLog }
  } catch (error) {
    await writeFile(path.join(proofDir, MODE === 'baseline' ? 'baseline-server.log' : 'server.log'), serverLog)
    throw error
  }
}

async function runBaseline() {
  const proofDir = PROOF_DIR
  await mkdir(proofDir, { recursive: true })
  const logLines = []
  const log = (line) => { logLines.push(line); console.log(line) }
  if (!BASELINE_REPO || !existsSync(BASELINE_REPO)) throw new Error('baseline mode needs --baseline-repo=<dir>')
  log(`mode=baseline baselineRepo=${BASELINE_REPO} proofDir=${proofDir}`)
  const isolatedHome = await mkdtemp(path.join(os.tmpdir(), 'dsh-mf-t33-baseline-'))
  let server = null
  let browser = null
  let logLinesWritten = false
  const writeLog = async () => {
    if (logLinesWritten) return
    logLinesWritten = true
    await writeFile(path.join(proofDir, '00-pre-change.log'), logLines.join('\n') + '\n')
  }
  try {
    const boot = await bootHost(BASELINE_REPO, isolatedHome, proofDir, log, false)
    server = boot.server
    log(`isolated baseline profile ready at port ${boot.port}`)
    const { chromium } = await import(pathToFileURL(findPlaywright()).href)
    browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', err => errors.push('pageerror: ' + err.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push('console.error: ' + msg.text()) })
    await page.goto(boot.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    const continueBtn = page.getByRole('button', { name: '继续', exact: true })
    if (await continueBtn.count() > 0) { await continueBtn.first().click().catch(() => {}); await sleep(400) }
    await sleep(500)

    const before = await page.evaluate(() => ({
      triggerText: (document.querySelector('[data-model-favor-trigger]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      favorBtnCount: document.querySelectorAll('[data-mf-favor-btn]').length,
      favorPopoverCount: document.querySelectorAll('[data-mf-favor-popover]').length,
      favorPageCount: document.querySelectorAll('[data-mf-favor-page]').length,
      usageKey: localStorage.getItem('dsh.model-favor:usage:v1'),
    }))
    log(`baseline-before: ${JSON.stringify(before)}`)

    await page.locator('[data-model-favor-trigger]').first().click({ timeout: 8000 })
    await page.locator('[data-mf-popover]').first().waitFor({ state: 'visible', timeout: 8000 })
    await sleep(500)
    const after = await page.evaluate(() => {
      const pop = document.querySelector('[data-mf-popover]')
      const trig = document.querySelector('[data-model-favor-trigger]')
      const pr = pop.getBoundingClientRect()
      const tr = trig.getBoundingClientRect()
      const buttons = Array.from(pop.querySelectorAll('button'))
      return {
        popRect: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height },
        triggerRect: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom },
        vw: innerWidth, vh: innerHeight,
        placementAttr: pop.getAttribute('data-placement'),
        doneButtonCount: buttons.filter(b => (b.textContent || '').trim() === '完成').length,
        buttonTexts: buttons.map(b => (b.textContent || '').trim()).filter(Boolean).slice(0, 12),
        providerCount: pop.querySelectorAll('[data-mf-provider]').length,
        favoritesTab: !!pop.querySelector('[data-mf-provider="__model_favor_favorites__"]'),
        modelPopoverCount: document.querySelectorAll('[data-mf-popover]').length,
      }
    })
    log(`baseline-popover: ${JSON.stringify(after)}`)
    await sleep(200)
    await page.screenshot({ path: path.join(proofDir, 'baseline-model-popover.png') })
    await writeFile(path.join(proofDir, 'baseline-server.log'), boot.getServerLog())
    log(`baseline-checks: favorBtnCount=${before.favorBtnCount} doneButtonCount=${after.doneButtonCount} placementAttr=${after.placementAttr} horizontalShift=${(after.popRect.left - after.triggerRect.left).toFixed(1)} bottomVsTriggerTop=${(after.popRect.bottom - after.triggerRect.top).toFixed(1)} usageKey=${before.usageKey} favoritesTab=${after.favoritesTab}`)
    log(`baseline-page-errors: ${errors.length}`)
    for (const e of errors) log(`  ${e}`)
    log('BASELINE_COLLECTION_DONE')
    await writeLog()
  } catch (error) {
    log('BASELINE_FAILED: ' + (error && error.stack ? error.stack : String(error)))
    await writeLog()
    throw error
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) { try { server.kill('SIGTERM') } catch { /* ignore */ } }
    await rm(isolatedHome, { recursive: true, force: true }).catch(() => {})
  }
}

async function runPositive() {
  const proofDir = PROOF_DIR
  await mkdir(proofDir, { recursive: true })
  const logLines = []
  const negLines = []
  const log = (line) => { logLines.push(line); console.log(line) }
  const neg = (line) => { negLines.push(line); log('REVERSE ' + line) }
  const status = {}
  const shots = []

  const beforeHashes = await hashDesktopProfile()
  log(`desktop-hashes-before: ${JSON.stringify(beforeHashes)}`)

  let isolatedHome = null
  let server = null
  let browser = null
  const pageErrors = []
  const consoleErrors = []
  let wroteLogs = false
  const writeLogs = async () => {
    if (wroteLogs) return
    wroteLogs = true
    await writeFile(path.join(proofDir, '02-run.log'), logLines.join('\n') + '\n')
    await writeFile(path.join(proofDir, '03-negative-case.log'), negLines.join('\n') + '\n')
  }

  try {
    isolatedHome = await mkdtemp(path.join(os.tmpdir(), 'dsh-mf-t33-e2e-'))
    const boot = await bootHost(repoRoot, isolatedHome, proofDir, log, true)
    server = boot.server
    log(`isolated positive profile ready at port ${boot.port}`)

    const { chromium } = await import(pathToFileURL(findPlaywright()).href)
    browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
    const page = await context.newPage()
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[console.error] ${msg.text()}`)
      }
    })
    page.on('pageerror', err => { pageErrors.push(`[pageerror] ${err.message}`) })

    const dismissWelcome = async () => {
      const button = page.getByRole('button', { name: '继续', exact: true })
      if (await button.count() > 0) {
        await button.first().click().catch(() => {})
        await sleep(400)
      }
    }
    const shot = async (name) => {
      await sleep(220)
      await page.screenshot({ path: path.join(proofDir, name) })
      shots.push(name)
      log(`shot: ${name}`)
      return name
    }
    const triggerLoc = () => page.locator('[data-model-favor-trigger]').first()
    const triggerText = async () => normalizeText(await triggerLoc().textContent())
    const closeWithEscape = async () => {
      await page.keyboard.press('Escape')
      await sleep(250)
    }
    const openModelPanel = async () => {
      if (await page.locator('[data-mf-popover]').count() === 0) {
        await triggerLoc().scrollIntoViewIfNeeded().catch(() => {})
        await triggerLoc().click({ timeout: 8000 })
      }
      await page.locator('[data-mf-popover]').first().waitFor({ state: 'visible', timeout: 8000 })
    }
    const openFavorPanel = async () => {
      if (await page.locator('[data-mf-favor-page]').count() === 0) {
        await page.locator('[data-mf-favor-btn]').first().click({ timeout: 8000 })
      }
      await page.locator('[data-mf-favor-page]').first().waitFor({ state: 'visible', timeout: 8000 })
    }
    const applyPreset = async (preset) => {
      await page.evaluate(({ keys, presetData }) => {
        localStorage.setItem(keys.favorites, JSON.stringify(presetData.favorites))
        localStorage.setItem(keys.efforts, JSON.stringify(presetData.efforts))
        localStorage.setItem(keys.usage, JSON.stringify(presetData.usage))
      }, { keys: { favorites: FAVORITES_KEY, efforts: EFFORTS_KEY, usage: USAGE_KEY }, presetData: preset })
    }
    const reloadAndWait = async () => {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
      await dismissWelcome()
      await sleep(450)
    }

    await page.goto(boot.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    await dismissWelcome()
    await sleep(500)
    log(`boot: trigger=${JSON.stringify(await triggerText())} voiceButtons=${await page.locator('button[aria-label="开始录音"], button[aria-label="打开语音输入引导"]').count()}`)

    // Preset favorites / remembered efforts / usage counts, then reload so the module stores pick them up.
    await applyPreset(PRESET)
    await reloadAndWait()
    log(`preset-applied: trigger=${JSON.stringify(await triggerText())}`)

    const check = async (id, deps, name, fn) => {
      if (deps.some(d => status[d] !== 'PASS')) {
        status[id] = 'NOT RUN'
        log(`[NOT RUN] ${id} ${name} — prerequisite ${deps.filter(d => status[d] !== 'PASS').join(',')} not PASS; not attempted; no evidence file`)
        return false
      }
      try {
        const detail = await fn()
        status[id] = 'PASS'
        log(`[PASS] ${id} ${name} — ${detail ?? ''}`)
        return true
      } catch (error) {
        status[id] = 'FAIL'
        log(`[FAIL] ${id} ${name} — ${error && error.stack ? error.stack : String(error)}`)
        return false
      }
    }

    /* ---------------- A1 ---------------- */
    await check('A1', [], 'Favor entry sits between the model button and the voice microphone with a Keycap-F icon', async () => {
      await page.locator('[data-mf-favor-btn]').first().waitFor({ state: 'visible', timeout: 15000 })
      const info = await page.evaluate(() => {
        const pick = (el) => {
          if (!el) return null
          const b = el.getBoundingClientRect()
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }
        }
        const voiceBtn = Array.from(document.querySelectorAll('button[aria-label]')).find(el => {
          const label = el.getAttribute('aria-label') || ''
          return ['开始录音', '打开语音输入引导', 'Start recording', 'Open voice input setup'].some(l => label.includes(l))
        })
        const fav = document.querySelector('[data-mf-favor-btn]')
        const seat = document.querySelector('[data-mf-seat]')
        return {
          model: pick(document.querySelector('[data-model-favor-trigger]')),
          favor: pick(fav),
          voice: voiceBtn ? { ...pick(voiceBtn), label: voiceBtn.getAttribute('aria-label') } : null,
          keycap: !!(fav && fav.querySelector('svg[data-mf-keycap]')),
          seatOrder: seat ? Array.from(seat.children).map(c => c.hasAttribute('data-model-favor-trigger') ? 'model' : c.hasAttribute('data-mf-favor-btn') ? 'favor' : c.tagName) : [],
          allVoiceLabels: Array.from(document.querySelectorAll('button[aria-label]')).map(el => el.getAttribute('aria-label')).filter(l => /语音|录音|voice|microphone|dictate/i.test(l || '')).slice(0, 6),
        }
      })
      expect(info.model, 'model trigger rect missing')
      expect(info.favor, 'favor button rect missing')
      expect(info.voice, `voice input button not found; labels=${JSON.stringify(info.allVoiceLabels)}`)
      expect(info.keycap, 'favor button lacks a [data-mf-keycap] SVG')
      expect(info.model.right <= info.favor.left + 0.5, `favor must be right of model trigger: ${JSON.stringify(info)}`)
      expect(info.favor.right <= info.voice.left + 0.5, `favor must be left of voice button: ${JSON.stringify(info)}`)
      const gap1 = info.favor.left - info.model.right
      const gap2 = info.voice.left - info.favor.right
      expect(gap1 >= 0 && gap1 <= 16, `model->favor gap ${gap1} not in 0..16`)
      expect(gap2 >= 0 && gap2 <= 16, `favor->voice gap ${gap2} not in 0..16`)
      return `model.right=${info.model.right.toFixed(1)} favor=${info.favor.left.toFixed(1)}..${info.favor.right.toFixed(1)} voice.left=${info.voice.left.toFixed(1)} voiceLabel=${JSON.stringify(info.voice.label)} gaps=${gap1.toFixed(1)}/${gap2.toFixed(1)} keycap=true seat=[${info.seatOrder.join(',')}]`
    })

    /* ---------------- A2 ---------------- */
    await check('A2', ['A1'], 'Model popover sits directly above the model button and has no Save/Done buttons', async () => {
      await openModelPanel()
      const m = await page.evaluate(() => {
        const pop = document.querySelector('[data-mf-popover]')
        const trig = document.querySelector('[data-model-favor-trigger]')
        const pr = pop.getBoundingClientRect()
        const tr = trig.getBoundingClientRect()
        return {
          placement: pop.getAttribute('data-placement'),
          pop: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height },
          trig: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom },
          buttons: Array.from(pop.querySelectorAll('button')).map(b => (b.textContent || '').trim()).filter(Boolean),
          autosave: !!pop.querySelector('[data-mf-autosave]'),
        }
      })
      expect(m.placement === 'above', `placement must be above, got ${m.placement}`)
      expect(m.pop.bottom <= m.trig.top - 4, `pop.bottom ${m.pop.bottom} must be <= trigger.top-4 (${m.trig.top - 4})`)
      expect(m.pop.bottom >= m.trig.top - 24, `pop.bottom ${m.pop.bottom} must hug trigger.top ${m.trig.top} (>= top-24)`)
      expect(m.pop.left < m.trig.right && m.pop.right > m.trig.left, `horizontal overlap required: pop=${JSON.stringify(m.pop)} trig=${JSON.stringify(m.trig)}`)
      expect(!m.buttons.some(t => t.includes('保存') || t.includes('完成')), `popover buttons must not contain 保存/完成: ${JSON.stringify(m.buttons.slice(0, 6))}`)
      expect(m.autosave, 'autosave pill [data-mf-autosave] missing in model popover')
      await shot('04-model-popover-above.png')
      await closeWithEscape()
      expect(await page.locator('[data-mf-popover]').count() === 0, 'Escape must close model popover')
      return `placement=${m.placement} pop.bottom=${m.pop.bottom.toFixed(1)} trigger.top=${m.trig.top.toFixed(1)} pop.left=${m.pop.left.toFixed(1)} pop.right=${m.pop.right.toFixed(1)} width=${m.pop.width} height=${m.pop.height.toFixed(1)} autosave=true buttonsWithoutSaveDone=true`
    })

    /* ---------------- A3 ---------------- */
    await check('A3', ['A1'], 'Favor icon opens a separate Favor Models popover above the model button', async () => {
      await openFavorPanel()
      const m = await page.evaluate(() => {
        const pageEl = document.querySelector('[data-mf-favor-page]')
        const pop = document.querySelector('[data-mf-favor-popover]')
        const trig = document.querySelector('[data-model-favor-trigger]')
        const fr = pageEl.getBoundingClientRect()
        const pr = pop.getBoundingClientRect()
        const tr = trig.getBoundingClientRect()
        return {
          pageVisible: fr.width > 0 && fr.height > 0,
          modelPopoverPresent: !!document.querySelector('[data-mf-popover]'),
          placement: pop.getAttribute('data-placement'),
          pop: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height },
          page: { left: fr.left, right: fr.right, top: fr.top, bottom: fr.bottom },
          trig: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom },
          vw: innerWidth, vh: innerHeight,
        }
      })
      expect(m.pageVisible, 'favor page is not visible')
      expect(!m.modelPopoverPresent, 'model popover must be closed/unmounted while favor page is open')
      expect(m.placement === 'above', `favor popover placement must be above, got ${m.placement}`)
      expect(m.pop.bottom <= m.trig.top - 4, `favor pop bottom ${m.pop.bottom} must be <= trigger.top-4 (${m.trig.top - 4})`)
      expect(m.pop.bottom >= m.trig.top - 24, `favor pop bottom ${m.pop.bottom} must hug trigger.top ${m.trig.top}`)
      expect(m.page.left >= 0 && m.page.right <= m.vw && m.page.top >= 0 && m.page.bottom <= m.vh, `favor page must fit viewport: ${JSON.stringify({ page: m.page, vw: m.vw, vh: m.vh })}`)
      await shot('05-favor-page-light.png')
      return `placement=${m.placement} pop.bottom=${m.pop.bottom.toFixed(1)} trigger.top=${m.trig.top.toFixed(1)} pop.left=${m.pop.left.toFixed(1)} pop.right=${m.pop.right.toFixed(1)} page=${Math.round(m.page.left)}..${Math.round(m.page.right)} x ${Math.round(m.page.top)}..${Math.round(m.page.bottom)} viewport=${m.vw}x${m.vh} modelPopoverPresent=false`
    })

    /* ---------------- A4 ---------------- */
    await check('A4', ['A1'], 'Favor page rows are sorted by usage frequency and show model, Provider, Think Level and usage count', async () => {
      await openFavorPanel()
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[data-mf-fav-row]')).map(row => ({
        key: row.getAttribute('data-mf-fav-row'),
        rank: row.getAttribute('data-mf-fav-rank'),
        count: Number(row.querySelector('[data-mf-usage]').getAttribute('data-mf-usage')),
        name: row.querySelector('.mf-fav-name-text').textContent,
        provider: row.querySelector('.mf-provider-pill-name').textContent,
        effort: row.querySelector('.mf-effort-val').textContent,
        text: row.innerText,
      })))
      const keys = rows.map(r => r.key)
      const counts = rows.map(r => r.count)
      expect(JSON.stringify(keys) === JSON.stringify([
        'beta-cloud/qwen4-max',
        'alpha-cloud/deepseek-v4',
        'alpha-cloud/deepseek-v4-flash',
        'beta-cloud/glm-5-3',
      ]), `unexpected favorite order: ${JSON.stringify(keys)}`)
      expect(JSON.stringify(counts) === JSON.stringify([20, 19, 5, 1]), `unexpected counts: ${JSON.stringify(counts)}`)
      for (const r of rows) {
        expect(r.text.includes(r.name), `row ${r.key} text lacks model name ${r.name}`)
        expect(r.text.includes(r.provider), `row ${r.key} text lacks provider ${r.provider}`)
        expect(r.text.includes(r.effort), `row ${r.key} text lacks effort ${r.effort}`)
        expect(r.text.includes(`使用 ${r.count} 次`), `row ${r.key} text lacks usage 使用 ${r.count} 次: ${r.text}`)
      }
      const favorButtons = await page.evaluate(() => Array.from(document.querySelectorAll('[data-mf-favor-page] button')).map(b => (b.textContent || '').trim()).filter(Boolean))
      expect(!favorButtons.some(t => t.includes('保存') || t.includes('完成')), `favor page must not have 保存/完成 buttons: ${JSON.stringify(favorButtons.slice(0, 8))}`)

      // reverse: no-match search shows zero rows and an explicit empty message
      await page.locator('[data-mf-fp-search]').fill('zzz-no-match-98765')
      await sleep(300)
      const noMatchRows = await page.locator('[data-mf-fav-row]').count()
      const listText = normalizeText(await page.locator('[data-mf-fav-list]').innerText())
      expect(noMatchRows === 0, `no-match search must render 0 rows, got ${noMatchRows}`)
      expect(listText.includes('没有匹配的收藏模型'), `no-match empty text missing: ${listText}`)
      neg(`A4 favor-search-no-match: rows=${noMatchRows} text=${JSON.stringify(listText)}`)
      await page.locator('[data-mf-fp-search]').fill('')
      await sleep(200)
      return `order=${JSON.stringify(keys)} counts=${JSON.stringify(counts)} providers=${JSON.stringify(rows.map(r => r.provider))} efforts=${JSON.stringify(rows.map(r => r.effort))} names=${JSON.stringify(rows.map(r => r.name))}`
    })

    /* ---------------- A5 ---------------- */
    await check('A5', ['A4'], 'Changing Think Level in the Favor page auto-saves without closing the popover', async () => {
      await openFavorPanel()
      await page.locator('[data-mf-fav-row="beta-cloud/qwen4-max"] [data-mf-effort-trigger]').click({ timeout: 8000 })
      await page.locator('[data-mf-effort-portal]').waitFor({ state: 'visible', timeout: 6000 })
      const menuOptions = await page.locator('[data-mf-effort-portal] [data-mf-effort-option]').evaluateAll(els => els.map(el => el.getAttribute('data-mf-effort-option')))
      expect(menuOptions.includes('low') && menuOptions.includes('medium') && menuOptions.includes('high'), `unexpected effort options: ${JSON.stringify(menuOptions)}`)
      await shot('06-favor-effort-menu.png')
      await page.locator('[data-mf-effort-portal] [data-mf-effort-option="low"]').click({ timeout: 6000 })
      await waitFor(async () => normalizeText(await page.locator('[data-mf-fav-row="beta-cloud/qwen4-max"] .mf-effort-val').textContent()) === 'Low', 8000, 150, 'row effort Low')
      const a5 = await page.evaluate(({ effortsKey }) => ({
        rowEffort: document.querySelector('[data-mf-fav-row="beta-cloud/qwen4-max"] .mf-effort-val')?.textContent,
        favorVisible: !!document.querySelector('[data-mf-favor-popover]') && document.querySelector('[data-mf-favor-page]').getBoundingClientRect().width > 0,
        portalGone: document.querySelectorAll('[data-mf-effort-portal]').length === 0,
        trigger: document.querySelector('[data-model-favor-trigger]')?.textContent,
        efforts: JSON.parse(localStorage.getItem(effortsKey) || '{}'),
      }), { effortsKey: EFFORTS_KEY })
      expect(a5.rowEffort === 'Low', `row effort must be Low, got ${a5.rowEffort}`)
      expect(a5.efforts['["beta-cloud","qwen4-max"]'] === 'low', `efforts storage must have low, got ${JSON.stringify(a5.efforts)}`)
      expect(a5.favorVisible, 'favor popover must stay open after changing Think Level')
      expect(a5.portalGone, 'effort menu portal must close after choosing an option')
      await waitFor(async () => (await triggerText()) === 'Qwen 4 Max · Low', 8000, 150, 'trigger Qwen 4 Max · Low')
      return `options=${JSON.stringify(menuOptions)} rowEffort=Low storedEffort=low favorVisible=true trigger=${JSON.stringify(await triggerText())}`
    })

    /* ---------------- A6 ---------------- */
    await check('A6', ['A4'], 'Clicking a Favor row switches immediately, closes the popover, re-sorts on reopen and survives reload', async () => {
      await openFavorPanel()
      await page.locator('[data-mf-fav-row="alpha-cloud/deepseek-v4"] [data-mf-fav-pick]').click({ timeout: 8000 })
      await waitFor(async () => (await triggerText()) === 'DeepSeek V4 · High', 10000, 150, 'trigger DeepSeek V4 · High')
      await waitFor(async () => (await page.locator('[data-mf-favor-popover]').count()) === 0, 6000, 150, 'favor popover auto-closed')
      const stored = await page.evaluate(({ usageKey }) => JSON.parse(localStorage.getItem(usageKey) || '{}'), { usageKey: USAGE_KEY })
      expect(stored['["alpha-cloud","deepseek-v4"]']?.count === 20, `usage count must become 20, got ${JSON.stringify(stored['["alpha-cloud","deepseek-v4"]'])}`)

      await openFavorPanel()
      const order1 = await page.evaluate(() => Array.from(document.querySelectorAll('[data-mf-fav-row]')).map(row => ({
        key: row.getAttribute('data-mf-fav-row'),
        count: Number(row.querySelector('[data-mf-usage]').getAttribute('data-mf-usage')),
      })))
      expect(order1[0].key === 'alpha-cloud/deepseek-v4', `reopened favor page must put deepseek-v4 first, got ${JSON.stringify(order1)}`)
      expect(JSON.stringify(order1.map(o => o.count)) === JSON.stringify([20, 20, 5, 1]), `reopened counts must be [20,20,5,1], got ${JSON.stringify(order1.map(o => o.count))}`)
      await closeWithEscape()

      await reloadAndWait()
      expect((await triggerText()) === 'DeepSeek V4 · High', `trigger after reload must still be DeepSeek V4 · High, got ${JSON.stringify(await triggerText())}`)
      await openFavorPanel()
      const order2 = await page.evaluate(() => Array.from(document.querySelectorAll('[data-mf-fav-row]')).map(row => row.getAttribute('data-mf-fav-row')))
      expect(order2[0] === 'alpha-cloud/deepseek-v4', `after reload first row must still be deepseek-v4, got ${JSON.stringify(order2)}`)
      return `trigger=${JSON.stringify(await triggerText())} storedCount=20 reopenedOrder=${JSON.stringify(order1.map(o => o.count))} first=${order1[0].key} reloadFirst=${order2[0]}`
    })

    /* ---------------- A7 ---------------- */
    await check('A7', ['A1'], 'Star/unstar/add-view favorites save immediately and survive reload; corrupt data and unavailable favorites are safe', async () => {
      await closeWithEscape()
      // star-add from the model popover (switch to "All" so every provider's models are listed)
      await openModelPanel()
      await page.locator('[data-mf-provider="__all__"]').click({ timeout: 6000 })
      const star = page.locator('[data-mf-star="beta-cloud/glm-5-4"]')
      await star.waitFor({ state: 'visible', timeout: 6000 })
      expect((await star.getAttribute('aria-pressed')) === 'false', 'glm-5-4 should start unfavorited')
      await star.click()
      await waitFor(async () => (await star.getAttribute('aria-pressed')) === 'true', 5000, 100, 'glm-5-4 star pressed')
      expect(await page.locator('[data-mf-popover]').count() === 1, 'model popover must stay open after starring')
      let favs = await page.evaluate(({ key }) => JSON.parse(localStorage.getItem(key) || '[]'), { key: FAVORITES_KEY })
      expect(favs.some(f => f.provider === 'beta-cloud' && f.model === 'glm-5-4'), `glm-5-4 must be stored as favorite: ${JSON.stringify(favs)}`)
      await page.locator('[data-mf-close]').click()
      await waitFor(async () => (await page.locator('[data-mf-popover]').count()) === 0, 5000, 100, 'model popover closed by ×')

      // Favor page: new favorite appears with count 0; add-view unstar removes glm-5-3
      await openFavorPanel()
      const newRow = page.locator('[data-mf-fav-row="beta-cloud/glm-5-4"]')
      await newRow.waitFor({ state: 'visible', timeout: 6000 })
      expect((await newRow.locator('[data-mf-usage]').getAttribute('data-mf-usage')) === '0', 'newly added favorite must show count 0')
      await page.locator('[data-mf-add-favorite]').click()
      await page.locator('[data-mf-add-row="beta-cloud/glm-5-3"]').waitFor({ state: 'visible', timeout: 6000 })
      await shot('07-favor-add-view.png')
      await page.locator('[data-mf-add-star="beta-cloud/glm-5-3"]').click()
      await waitFor(async () => (await page.locator('[data-mf-add-star="beta-cloud/glm-5-3"]').getAttribute('aria-pressed')) === 'false', 5000, 100, 'glm-5-3 add-star unpressed')
      favs = await page.evaluate(({ key }) => JSON.parse(localStorage.getItem(key) || '[]'), { key: FAVORITES_KEY })
      expect(!favs.some(f => f.provider === 'beta-cloud' && f.model === 'glm-5-3'), 'glm-5-3 must be removed from favorites storage')
      await page.locator('[data-mf-back-favorites]').click()
      await page.locator('[data-mf-fav-row="beta-cloud/glm-5-4"]').waitFor({ state: 'visible', timeout: 6000 })
      expect((await page.locator('[data-mf-fav-row="beta-cloud/glm-5-3"]').count()) === 0, 'removed glm-5-3 must not appear in favorites list')
      await closeWithEscape()

      await reloadAndWait()
      await openFavorPanel()
      expect((await page.locator('[data-mf-fav-row="beta-cloud/glm-5-4"]').count()) === 1, 'glm-5-4 must survive reload')
      expect((await page.locator('[data-mf-fav-row="beta-cloud/glm-5-3"]').count()) === 0, 'glm-5-3 must stay removed after reload')
      neg('A7 favorites-add-remove-persist: added=beta-cloud/glm-5-4(count=0) removed=beta-cloud/glm-5-3 reloadKept=true')

      // reverse: corrupt localStorage JSON must not break the plugin
      await page.evaluate(({ keys }) => {
        localStorage.setItem(keys.favorites, '{corrupt-json')
        localStorage.setItem(keys.efforts, '{corrupt-json')
        localStorage.setItem(keys.usage, '{corrupt-json')
      }, { keys: { favorites: FAVORITES_KEY, efforts: EFFORTS_KEY, usage: USAGE_KEY } })
      await reloadAndWait()
      await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 10000 })
      await openFavorPanel()
      const emptyInfo = await page.evaluate(() => ({
        empty: !!document.querySelector('[data-mf-fav-empty]'),
        text: (document.querySelector('[data-mf-fav-empty]')?.innerText || '').replace(/\s+/g, ' ').trim(),
        rows: document.querySelectorAll('[data-mf-fav-row]').length,
      }))
      expect(emptyInfo.empty && emptyInfo.text.includes('还没有收藏模型'), `corrupt favorites must show empty state, got ${JSON.stringify(emptyInfo)}`)
      expect(emptyInfo.rows === 0, `corrupt favorites must render 0 rows, got ${emptyInfo.rows}`)
      await shot('08-favor-empty-dirty-state.png')
      await closeWithEscape()
      await openModelPanel()
      expect((await page.locator('[data-mf-provider]').count()) >= 3, 'model popover must still work after corrupt localStorage')
      await closeWithEscape()
      neg(`A7 corrupt-localStorage: empty=${emptyInfo.empty} rows=${emptyInfo.rows} text=${JSON.stringify(emptyInfo.text)}`)

      // reverse: unavailable favorite cannot be selected
      await page.evaluate(({ keys }) => {
        localStorage.setItem(keys.favorites, JSON.stringify([
          { provider: 'beta-cloud', model: 'qwen4-max' },
          { provider: 'ghost', model: 'gone' },
        ]))
        localStorage.setItem(keys.efforts, JSON.stringify({ '["beta-cloud","qwen4-max"]': 'medium' }))
      }, { keys: { favorites: FAVORITES_KEY, efforts: EFFORTS_KEY } })
      await reloadAndWait()
      const triggerBeforeUnavailable = await triggerText()
      await openFavorPanel()
      const unavail = page.locator('[data-mf-fav-unavailable="ghost/gone"]')
      await unavail.waitFor({ state: 'visible', timeout: 6000 })
      const unavailText = normalizeText(await unavail.innerText())
      expect(unavailText.includes('不可用'), `unavailable favorite must be marked 不可用: ${unavailText}`)
      expect((await page.locator('[data-mf-fav-pick="ghost/gone"]').count()) === 0, 'unavailable favorite must not expose a pick button')
      await unavail.locator('.mf-fav-main').click({ force: true }).catch(() => {})
      await sleep(250)
      expect((await triggerText()) === triggerBeforeUnavailable, `clicking unavailable favorite must not switch model: ${triggerBeforeUnavailable} -> ${await triggerText()}`)
      neg(`A7 unavailable-favorite: text=${JSON.stringify(unavailText)} pickButtons=0 triggerUnchanged=${triggerBeforeUnavailable}`)
      await closeWithEscape()

      // restore preset for the remaining screenshot checks
      await applyPreset(PRESET)
      await reloadAndWait()
      return `added=beta-cloud/glm-5-4(count=0) removed=beta-cloud/glm-5-3 reloadKept=true corruptEmptyState=ok unavailableBlocked=ok`
    })

    /* ---------------- A8 ---------------- */
    await check('A8', [], 'Dark theme and narrow viewports fit; /model modal has no Save/Done and closes on Esc; plugin errors 0; desktop profile untouched', async () => {
      // dark theme
      await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', '') })
      await sleep(250)
      await openModelPanel()
      const darkModel = await page.evaluate(() => {
        const pop = document.querySelector('[data-mf-popover]')
        const title = pop.querySelector('.mf-title')
        return { bg: getComputedStyle(pop).backgroundColor, fg: getComputedStyle(title).color }
      })
      const dmBg = parseRgb(darkModel.bg); const dmFg = parseRgb(darkModel.fg)
      expect(dmBg && luminance(dmBg) <= 0.12, `dark model popover bg luminance too high: ${darkModel.bg}`)
      expect(dmFg && luminance(dmFg) >= 0.4, `dark model popover text luminance too low: ${darkModel.fg}`)
      await shot('09-model-popover-dark.png')
      await closeWithEscape()
      await openFavorPanel()
      const darkFavor = await page.evaluate(() => {
        const pop = document.querySelector('[data-mf-favor-popover]')
        const title = pop.querySelector('.mf-fp-title')
        return { bg: getComputedStyle(pop).backgroundColor, fg: getComputedStyle(title).color }
      })
      const dfBg = parseRgb(darkFavor.bg); const dfFg = parseRgb(darkFavor.fg)
      expect(dfBg && luminance(dfBg) <= 0.12, `dark favor popover bg luminance too high: ${darkFavor.bg}`)
      expect(dfFg && luminance(dfFg) >= 0.4, `dark favor popover text luminance too low: ${darkFavor.fg}`)
      await shot('10-favor-page-dark.png')
      await closeWithEscape()
      await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme') })
      await sleep(200)

      // narrow viewports
      const narrowChecks = []
      for (const vp of [{ width: 520, height: 800, tag: '520' }, { width: 360, height: 740, tag: '360' }]) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await sleep(300)
        await triggerLoc().scrollIntoViewIfNeeded().catch(() => {})
        await openModelPanel()
        const nm = await page.evaluate(() => {
          const pop = document.querySelector('[data-mf-popover]')
          const pr = pop.getBoundingClientRect()
          const think = pop.querySelector('[data-mf-think-bar]')?.getBoundingClientRect()
          const close = pop.querySelector('[data-mf-close]')?.getBoundingClientRect()
          return { pr: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom }, think: think ? { top: think.top, bottom: think.bottom } : null, close: close ? { left: close.left, right: close.right, top: close.top, bottom: close.bottom } : null, vw: innerWidth, vh: innerHeight }
        })
        expect(nm.pr.left >= 0 && nm.pr.right <= nm.vw + 0.5 && nm.pr.top >= 0 && nm.pr.bottom <= nm.vh + 0.5, `model popover overflows at ${vp.width}x${vp.height}: ${JSON.stringify(nm)}`)
        expect(nm.think && nm.think.top >= 0 && nm.think.bottom <= nm.vh + 0.5, `model think bar out of viewport at ${vp.width}: ${JSON.stringify(nm)}`)
        expect(nm.close && nm.close.left >= 0 && nm.close.right <= nm.vw + 0.5 && nm.close.top >= 0 && nm.close.bottom <= nm.vh + 0.5, `model close button out of viewport at ${vp.width}: ${JSON.stringify(nm)}`)
        if (vp.tag === '360') await shot('11-model-popover-narrow-360.png')
        await closeWithEscape()
        await openFavorPanel()
        const nf = await page.evaluate(() => {
          const pop = document.querySelector('[data-mf-favor-popover]')
          const pageEl = document.querySelector('[data-mf-favor-page]')
          const pr = pop.getBoundingClientRect()
          const fr = pageEl.getBoundingClientRect()
          const rows = Array.from(document.querySelectorAll('[data-mf-fav-row]')).map(r => r.getBoundingClientRect())
          const effort = document.querySelector('[data-mf-fav-row] [data-mf-effort-trigger]')?.getBoundingClientRect()
          const close = document.querySelector('[data-mf-close-favor]')?.getBoundingClientRect()
          return {
            pop: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom },
            page: { left: fr.left, right: fr.right, top: fr.top, bottom: fr.bottom },
            rowsRightMax: rows.reduce((m, r) => Math.max(m, r.right), 0),
            rowsLeftMin: rows.reduce((m, r) => Math.min(m, r.left), Infinity),
            effort: effort ? { left: effort.left, right: effort.right, top: effort.top, bottom: effort.bottom } : null,
            close: close ? { left: close.left, right: close.right, top: close.top, bottom: close.bottom } : null,
            vw: innerWidth, vh: innerHeight,
          }
        })
        expect(nf.page.left >= 0 && nf.page.right <= nf.vw + 0.5 && nf.page.top >= 0 && nf.page.bottom <= nf.vh + 0.5, `favor page overflows at ${vp.width}x${vp.height}: ${JSON.stringify(nf)}`)
        expect(nf.rowsLeftMin >= 0 && nf.rowsRightMax <= nf.vw + 0.5, `favor rows overflow at ${vp.width}: ${JSON.stringify(nf)}`)
        expect(nf.effort && nf.effort.left >= 0 && nf.effort.right <= nf.vw + 0.5, `effort pill out of viewport at ${vp.width}: ${JSON.stringify(nf)}`)
        expect(nf.close && nf.close.left >= 0 && nf.close.right <= nf.vw + 0.5 && nf.close.top >= 0 && nf.close.bottom <= nf.vh + 0.5, `favor close button out of viewport at ${vp.width}: ${JSON.stringify(nf)}`)
        if (vp.tag === '360') await shot('12-favor-page-narrow-360.png')
        narrowChecks.push(`${vp.width}x${vp.height}: model=${Math.round(nm.pr.left)}..${Math.round(nm.pr.right)}x${Math.round(nm.pr.top)}..${Math.round(nm.pr.bottom)} favor=${Math.round(nf.page.left)}..${Math.round(nf.page.right)}x${Math.round(nf.page.top)}..${Math.round(nf.page.bottom)}`)
        await closeWithEscape()
      }
      await page.setViewportSize({ width: 1440, height: 960 })
      await sleep(300)

      // reverse: model search no-match -> zero rows
      await openModelPanel()
      await page.locator('[data-mf-model-search]').fill('zzz-no-match-98765')
      await sleep(300)
      const noMatchModels = await page.locator('[data-mf-model]').count()
      const modelListText = normalizeText(await page.locator('[data-mf-models-scroll]').innerText())
      expect(noMatchModels === 0, `model no-match search must render 0 rows, got ${noMatchModels}`)
      expect(modelListText.includes('没有匹配的模型'), `model no-match empty text missing: ${modelListText}`)
      neg(`A8 model-search-no-match: rows=${noMatchModels} text=${JSON.stringify(modelListText.slice(0, 80))}`)
      await page.locator('[data-mf-model-search]').fill('')
      await sleep(200)
      await closeWithEscape()

      // /model modal
      const composer = page.locator('[contenteditable="true"]').first()
      await composer.click()
      await page.keyboard.type('/model')
      await sleep(500)
      await page.keyboard.press('Enter')
      await sleep(700)
      if (await page.locator('[data-mf-modal]').count() === 0) {
        await page.keyboard.press('Enter')
        await sleep(700)
      }
      await page.locator('[data-mf-modal]').first().waitFor({ state: 'visible', timeout: 8000 })
      expect((await page.locator('[data-mf-popover]').count()) === 0, 'composer popover must not be open with /model modal')
      const modalInfo = await page.evaluate(() => {
        const modal = document.querySelector('[data-mf-modal]')
        const buttons = Array.from(modal.querySelectorAll('button')).map(b => (b.textContent || '').trim()).filter(Boolean)
        return {
          searchInputs: Array.from(document.querySelectorAll('input[placeholder="搜索模型…"]')).filter(el => el.getBoundingClientRect().width > 0).length,
          buttons,
          providers: modal.querySelectorAll('[data-mf-provider]').length,
          thinkBars: modal.querySelectorAll('[data-mf-think-bar]').length,
        }
      })
      expect(modalInfo.searchInputs === 1, `expected 1 visible model search input, got ${modalInfo.searchInputs}`)
      expect(modalInfo.providers >= 3, `modal providers missing: ${modalInfo.providers}`)
      expect(modalInfo.thinkBars === 1, `modal think bar missing: ${modalInfo.thinkBars}`)
      expect(!modalInfo.buttons.some(t => t.includes('保存') || t.includes('完成')), `modal buttons must not contain 保存/完成: ${JSON.stringify(modalInfo.buttons.slice(0, 8))}`)
      await shot('13-slash-model-modal.png')
      await page.keyboard.press('Escape')
      await waitFor(async () => (await page.locator('[data-mf-modal]').count()) === 0, 6000, 150, '/model modal closed by Escape')
      neg(`A8 slash-model-modal: searchInputs=${modalInfo.searchInputs} providers=${modalInfo.providers} thinkBars=${modalInfo.thinkBars} noSaveDone=true`)

      // plugin-related errors
      const pluginRelevant = [...pageErrors, ...consoleErrors].filter(line => /dsh-model-favor|mf-|already has a registration|is already declared|duplicate contribution for \/model|missed the module table/.test(line))
      await writeFile(path.join(proofDir, 'console.log'), [...pageErrors, ...consoleErrors].join('\n') + '\n')
      expect(pluginRelevant.length === 0, `plugin-related page/console errors: ${pluginRelevant.join(' | ')}`)

      // desktop profile untouched
      const afterHashes = await hashDesktopProfile()
      expect(JSON.stringify(afterHashes) === JSON.stringify(beforeHashes), `desktop profile hashes changed: ${JSON.stringify(beforeHashes)} -> ${JSON.stringify(afterHashes)}`)
      neg(`A8 guards: pluginErrors=0 desktopHashesUnchanged=true`)
      return `darkModelBg=${darkModel.bg}(${luminance(dmBg).toFixed(3)}) darkFavorBg=${darkFavor.bg}(${luminance(dfBg).toFixed(3)}) narrow=[${narrowChecks.join(' ; ')}] slashModal=ok searchInputs=${modalInfo.searchInputs} pluginErrors=0 totalConsoleErrors=${consoleErrors.length} totalPageErrors=${pageErrors.length} desktopHashesUnchanged=true`
    })
  } catch (error) {
    log('[FATAL] ' + (error && error.stack ? error.stack : String(error)))
    status.FATAL = 'FAIL'
  } finally {
    try { await writeLogs() } catch { /* ignore */ }
    if (browser) await browser.close().catch(() => {})
    if (server) { try { server.kill('SIGTERM') } catch { /* ignore */ } }
    if (isolatedHome) await rm(isolatedHome, { recursive: true, force: true }).catch(() => {})
  }

  const allPassed = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'].every(id => status[id] === 'PASS')
  log(`ASSERTION_STATUS ${JSON.stringify(status)}`)
  log(allPassed ? 'ALL_ASSERTIONS_PASSED A1..A8' : 'VERIFY_FAILED')
  if (!allPassed) process.exitCode = 1
}

if (MODE === 'baseline') {
  runBaseline().catch(error => { console.error(error); process.exitCode = 1 })
} else {
  runPositive().catch(error => { console.error(error); process.exitCode = 1 })
}
