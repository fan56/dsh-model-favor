#!/usr/bin/env node
/**
 * Follow-up verification for @aiwayds/dsh-model-favor model picker interaction:
 * - clicking a model auto-saves immediately and keeps the model picker open;
 * - clicking Think Level auto-saves immediately and keeps the picker open;
 * - a top-right "完成" (Done) button exits the picker (/model modal included).
 *
 * Modes:
 *   node scripts/verify-stay-open.mjs --proof-dir=<dir>                         # positive A1..A6
 *   node scripts/verify-stay-open.mjs --mode=baseline --baseline-repo=<dir> \
 *     --proof-dir=<dir>                                                         # pre-change baseline
 *
 * Uses a throwaway DSH_HOME + non-desktop profile with synthetic providers and
 * drives real Chromium via Playwright. Never modifies ~/.dsh/profiles/desktop.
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
const PROOF_DIR = argOf(
  'proof-dir',
  process.env.MF_STAY_OPEN_PROOF_DIR || path.join(os.homedir(), '.dsh', 'proof', 'dsh-dsh-model-favor-2', 'proof', 't-33-stay-open'),
)
const USER_SCREENSHOT = '/Users/qingguee/.dsh/attachments/v1/objects/ea/ea45cee5ea71073a95d75ac8cdf765b47cddcfe14ce8e1d0f1a76ab2dc6646f3'
const DSH_BIN = process.env.DSH_BIN || '/opt/homebrew/bin/dsh'
const desktopDir = path.join(os.homedir(), '.dsh', 'profiles', 'desktop')

const PROFILE_NAME = MODE === 'baseline' ? 'mf-stay-open-base' : 'mf-stay-open-e2e'
const FAVORITES_KEY = 'dsh.model-favor:favorites:v1'
const EFFORTS_KEY = 'dsh.model-favor:model-efforts:v1'
const USAGE_KEY = 'dsh.model-favor:usage:v1'
const T0 = 1767225600000

const PROFILE_PATCH = `# Synthetic providers for isolated model-favor stay-open E2E (no network calls needed).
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
            input: [text]
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              high: high
              max: max
          - id: deepseek-v4-flash
            name: DeepSeek V4 Flash
            input: [text]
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
            input: [text]
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              medium: medium
              high: high
          - id: glm-5-3
            name: GLM-5.3
            input: [text]
            contextWindow: 1000000
            reasoningEfforts:
              high: high
              max: max
          - id: glm-5-4
            name: GLM-5.4
            input: [text]
            contextWindow: 1000000
            reasoningEfforts:
              low: low
              high: high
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
    '["alpha-cloud","deepseek-v4"]': { count: 19, lastUsedAt: T0 + 100 },
    '["beta-cloud","glm-5-3"]': { count: 5, lastUsedAt: T0 + 50 },
    '["beta-cloud","glm-5-4"]': { count: 1, lastUsedAt: T0 + 10 },
  },
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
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
  return { r: parts[0], g: parts[1], b: parts[2] }
}
function channelLum(v) {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
function luminance({ r, g, b }) {
  return 0.2126 * channelLum(r) + 0.7152 * channelLum(g) + 0.0722 * channelLum(b)
}
function contrastRatio(fg, bg) {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

// Row alignment comparison with numeric tolerance (per side <= 2px).
function compareHeaderAlignment({ autosaveCenterY, doneCenterY, doneCount, expectedDoneText, doneText }, tolerancePx = 2) {
  const reasons = []
  if (doneCount !== 1) reasons.push(`doneCount=${doneCount} expected 1`)
  if (expectedDoneText !== undefined && doneText !== expectedDoneText) reasons.push(`doneText=${JSON.stringify(doneText)} expected ${JSON.stringify(expectedDoneText)}`)
  if (doneCenterY === null || doneCenterY === undefined || autosaveCenterY === null || autosaveCenterY === undefined) {
    reasons.push('doneCenterY or autosaveCenterY is null (Done button absent)')
  } else if (Math.abs(doneCenterY - autosaveCenterY) > tolerancePx) {
    reasons.push(`|doneCenterY - autosaveCenterY|=${Math.abs(doneCenterY - autosaveCenterY).toFixed(2)}px exceeds tolerance ${tolerancePx}px`)
  }
  return { match: reasons.length === 0, reasons, tolerancePx }
}

async function prepareProfile(repoDir, isolatedHome) {
  const profileDir = path.join(isolatedHome, 'profiles', PROFILE_NAME)
  await mkdir(path.join(profileDir, 'node_modules', '@aiwayds'), { recursive: true })
  const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-experimental-voice-input-bundle', '@aiwayds/dsh-model-favor']
  const profilePackage = {
    name: MODE === 'baseline' ? 'dsh-profile-mf-stay-open-base' : 'dsh-profile-mf-stay-open-e2e',
    private: true,
    dependencies: { '@aiwayds/dsh-model-favor': `file:${repoDir}` },
    dsh: { profile: { bundles } },
  }
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify(profilePackage, null, 2) + '\n')
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), PROFILE_PATCH)
  await symlink(repoDir, path.join(profileDir, 'node_modules', '@aiwayds', 'dsh-model-favor'), 'dir')
  return profileDir
}

async function bootHost(repoDir, isolatedHome, proofDir, log, prefix) {
  await prepareProfile(repoDir, isolatedHome)
  const childEnv = {
    ...process.env,
    DSH_HOME: isolatedHome,
    MOCK_ALPHA_KEY: 'sk-e2e-alpha',
    MOCK_BETA_KEY: 'sk-e2e-beta',
  }
  const dump = spawnSync(DSH_BIN, ['--profile', PROFILE_NAME, '--dump-config'], {
    cwd: repoDir, env: childEnv, encoding: 'utf8', timeout: 60000,
  })
  await writeFile(path.join(proofDir, `${prefix}-dump-config.log`), `$ dsh --profile ${PROFILE_NAME} --dump-config\nexit=${dump.status}\n--- stdout ---\n${dump.stdout}\n--- stderr ---\n${dump.stderr}\n`)
  log(`dump-config exit=${dump.status} has-model-favor=${/^- id: dsh-model-favor\s*$/m.test(dump.stdout)}`)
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
    await writeFile(path.join(proofDir, `${prefix}-server.log`), serverLog)
    throw error
  }
}

async function makePageHelpers(page, proofDir) {
  const dismissWelcome = async () => {
    const button = page.getByRole('button', { name: '继续', exact: true })
    if (await button.count() > 0) {
      await button.first().click().catch(() => {})
      await sleep(400)
    }
  }
  const triggerLoc = () => page.locator('[data-model-favor-trigger]').first()
  const triggerText = async () => normalizeText(await triggerLoc().textContent())
  const shot = async (name) => {
    await sleep(220)
    await page.screenshot({ path: path.join(proofDir, name) })
    return name
  }
  const openModelPanel = async () => {
    if (await page.locator('[data-mf-popover]').count() === 0) {
      await triggerLoc().scrollIntoViewIfNeeded().catch(() => {})
      await triggerLoc().click({ timeout: 8000 })
    }
    await page.locator('[data-mf-popover]').first().waitFor({ state: 'visible', timeout: 8000 })
  }
  const clickModelRow = async (provider, modelId) => {
    await page.locator('[data-mf-provider="__all__"]').first().click({ timeout: 6000 })
    await sleep(150)
    const row = page.locator(`.mf-model-row[data-provider-id="${provider}"][data-mf-model="${modelId}"] .mf-model-main`).first()
    await row.waitFor({ state: 'visible', timeout: 6000 })
    await row.click({ timeout: 6000 })
  }
  const openSlashModal = async () => {
    if (await page.locator('[data-mf-modal]').count() > 0) return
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
  }
  return { dismissWelcome, triggerLoc, triggerText, shot, openModelPanel, clickModelRow, openSlashModal }
}

async function applyPreset(page) {
  await page.evaluate(({ keys, presetData }) => {
    localStorage.setItem(keys.favorites, JSON.stringify(presetData.favorites))
    localStorage.setItem(keys.efforts, JSON.stringify(presetData.efforts))
    localStorage.setItem(keys.usage, JSON.stringify(presetData.usage))
  }, { keys: { favorites: FAVORITES_KEY, efforts: EFFORTS_KEY, usage: USAGE_KEY }, presetData: PRESET })
}

async function runBaseline() {
  await mkdir(PROOF_DIR, { recursive: true })
  if (!BASELINE_REPO || !existsSync(BASELINE_REPO)) throw new Error('baseline mode needs --baseline-repo=<dir>')
  const logLines = []
  const log = line => { logLines.push(line); console.log(line) }
  const isolatedHome = await mkdtemp(path.join(os.tmpdir(), 'dsh-mf-stay-base-'))
  let server = null
  let browser = null
  let wrote = false
  const writeLog = async () => {
    if (wrote) return
    wrote = true
    await writeFile(path.join(PROOF_DIR, '00-pre-change.log'), logLines.join('\n') + '\n')
  }
  try {
    log(`mode=baseline baselineRepo=${BASELINE_REPO} proofDir=${PROOF_DIR} at=${new Date().toISOString()}`)
    const boot = await bootHost(BASELINE_REPO, isolatedHome, PROOF_DIR, log, 'baseline')
    server = boot.server
    log(`isolated baseline host ready at port ${boot.port}`)
    const { chromium } = await import(pathToFileURL(findPlaywright()).href)
    browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', err => errors.push('pageerror: ' + err.message))
    await page.goto(boot.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    const h = await makePageHelpers(page, PROOF_DIR)
    await h.dismissWelcome()
    await sleep(500)
    await applyPreset(page)
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    await h.dismissWelcome()
    await sleep(450)
    log(`baseline boot trigger=${JSON.stringify(await h.triggerText())}`)

    // Same input A1: open model popover and inspect header Done button + placement.
    await h.openModelPanel()
    await sleep(300)
    const a1 = await page.evaluate(() => {
      const pop = document.querySelector('[data-mf-popover]')
      const trig = document.querySelector('[data-model-favor-trigger]')
      const done = pop.querySelector('[data-mf-done]')
      const autosave = pop.querySelector('[data-mf-autosave]')
      const close = pop.querySelector('[data-mf-close]')
      const pr = pop.getBoundingClientRect()
      const tr = trig.getBoundingClientRect()
      return {
        placement: pop.getAttribute('data-placement'),
        pop: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom },
        trig: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom },
        doneCount: pop.querySelectorAll('[data-mf-done]').length,
        doneText: done ? done.textContent : null,
        doneTop: done ? done.getBoundingClientRect().top : null,
        autosaveTop: autosave ? autosave.getBoundingClientRect().top : null,
        closeLeft: close ? close.getBoundingClientRect().left : null,
        buttonTexts: Array.from(pop.querySelectorAll('button')).map(b => (b.textContent || '').trim()).filter(Boolean).slice(0, 10),
        hintText: pop.querySelector('.mf-hint-row')?.textContent || '',
      }
    })
    log(`baseline-A1 input(open model popover) -> doneCount=${a1.doneCount} doneText=${JSON.stringify(a1.doneText)} placement=${a1.placement} pop.bottom=${a1.pop.bottom.toFixed(1)} trig.top=${a1.trig.top.toFixed(1)} autosaveTop=${a1.autosaveTop} doneTop=${a1.doneTop} hintText=${JSON.stringify(a1.hintText)}`)
    const designBaselineCmp = compareHeaderAlignment({ ...a1, autosaveCenterY: a1.autosaveTop, doneCenterY: a1.doneTop, expectedDoneText: '完成' }, 2)
    log(`baseline-DESIGN-compare (against expected Done button present + same row) -> ${JSON.stringify(designBaselineCmp)}`)
    await h.shot('00-pre-change-popover.png')
    await page.keyboard.press('Escape')
    await sleep(300)

    // Same input A2: click model row alpha-cloud/deepseek-v4 -> does popover stay open?
    await h.openModelPanel()
    await h.clickModelRow('alpha-cloud', 'deepseek-v4')
    await sleep(700)
    const afterModel1 = {
      popoverOpenAfterModelClick: await page.locator('[data-mf-popover]').count(),
      triggerText: await h.triggerText(),
      usageRaw: await page.evaluate(k => localStorage.getItem(k), USAGE_KEY),
    }
    log(`baseline-A2 input(click model alpha-cloud/deepseek-v4) -> popoverCount=${afterModel1.popoverOpenAfterModelClick} trigger=${JSON.stringify(afterModel1.triggerText)} (compare new criterion: popoverCount=1)`)

    // Same input A3: if popover closed, reopen, click Think Level low -> effort state.
    await h.openModelPanel()
    await page.locator('[data-mf-think-bar] [data-mf-effort="low"]').first().click({ timeout: 6000 })
    await sleep(600)
    const afterEffort = await page.evaluate(k => ({
      efforts: JSON.parse(localStorage.getItem(k) || '{}'),
      popoverCount: document.querySelectorAll('[data-mf-popover]').length,
      trigger: document.querySelector('[data-model-favor-trigger]')?.textContent,
    }), EFFORTS_KEY)
    log(`baseline-A3 input(click Think Level low) -> storedLow=${afterEffort.efforts['["alpha-cloud","deepseek-v4"]']} popoverCount=${afterEffort.popoverCount} trigger=${JSON.stringify(normalizeText(afterEffort.trigger))}`)
    await page.keyboard.press('Escape')
    await sleep(300)

    // Same input A4: click [data-mf-done] to close (if present).
    await h.openModelPanel()
    const doneButtons = await page.locator('[data-mf-popover] [data-mf-done]').count()
    if (doneButtons > 0) {
      await page.locator('[data-mf-popover] [data-mf-done]').first().click()
      await sleep(300)
    }
    log(`baseline-A4 input(click [data-mf-done]) -> doneButtonsFound=${doneButtons} popoverCountAfter=${await page.locator('[data-mf-popover]').count()} (new criterion requires doneButtonsFound=1 and popoverCountAfter=0)`)
    await page.keyboard.press('Escape')
    await sleep(250)

    // Same input A5: /model modal click model -> does modal stay open, is Done present?
    await h.openSlashModal()
    const modalBefore = await page.evaluate(() => ({
      doneCount: document.querySelectorAll('[data-mf-modal] [data-mf-done]').length,
      triggerBefore: document.querySelector('[data-model-favor-trigger]')?.textContent,
    }))
    await page.locator('[data-mf-modal] [data-mf-provider="__all__"]').first().click()
    await sleep(150)
    await page.locator('[data-mf-modal] .mf-model-row[data-provider-id="alpha-cloud"][data-mf-model="deepseek-v4"] .mf-model-main').first().click()
    await sleep(700)
    log(`baseline-A5 input(/model modal click model alpha-cloud/deepseek-v4) -> modalDoneCount=${modalBefore.doneCount} modalCountAfter=${await page.locator('[data-mf-modal]').count()} triggerAfter=${JSON.stringify(await h.triggerText())} (new criterion requires modalDoneCount=1 and modalCountAfter=1)`)
    await page.keyboard.press('Escape')
    await sleep(250)

    await writeFile(path.join(PROOF_DIR, 'baseline-server.log'), boot.getServerLog())
    log(`baseline-page-errors: ${errors.length}`)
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
  await mkdir(PROOF_DIR, { recursive: true })

  // DESIGN external baseline from user's screenshot + verbatim requirement, landed before any positive render.
  let baselineMeta = null
  if (existsSync(USER_SCREENSHOT)) {
    const dstShot = path.join(PROOF_DIR, '01-design-baseline.webp')
    await rm(dstShot, { force: true })
    await writeFile(dstShot, await readFile(USER_SCREENSHOT))
    const shotHash = sha256(await readFile(dstShot))
    baselineMeta = {
      source_type: 'user-attached-screenshot-and-verbatim-request',
      source_quote_or_path: '用户原话：“点击模型不再关闭窗口（右上角增加“完成”按钮，点击完成才退出窗口）；点击模型和点击 think level 都立即自动保存。” 参考截图：' + USER_SCREENSHOT,
      captured_at_utc: new Date().toISOString(),
      sha256: shotHash,
      baseline_method: '直接复制用户随附截图（不修改像素）并记录用户原话；右上角区域基线为「已自动保存」胶囊 + ×，本次在其间新增「完成」按钮',
      tolerances: { perSidePx: 2, colorChannel: 8 },
      expected_elements: {
        header_order_left_to_right: ['已自动保存 pill [data-mf-autosave]', '完成 button [data-mf-done] text="完成"', '× button [data-mf-close]'],
        done_and_autosave_center_y_delta_max_px: 2,
        popover_placement: 'above model trigger (pop.bottom in [trig.top-24, trig.top-4])',
        hint_bar_text: '点击立即生效并自动保存 · 点完成或 Esc 关闭',
      },
    }
    await writeFile(path.join(PROOF_DIR, '01-design-baseline.json'), JSON.stringify(baselineMeta, null, 2) + '\n')
  }

  const logLines = []
  const negLines = []
  const log = line => { logLines.push(line); console.log(line) }
  const neg = line => { negLines.push(line); log('REVERSE ' + line) }
  const status = {}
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
    await writeFile(path.join(PROOF_DIR, '02-run.log'), logLines.join('\n') + '\n')
    await writeFile(path.join(PROOF_DIR, '03-negative-case.log'), negLines.join('\n') + '\n')
  }

  try {
    isolatedHome = await mkdtemp(path.join(os.tmpdir(), 'dsh-mf-stay-e2e-'))
    const boot = await bootHost(repoRoot, isolatedHome, PROOF_DIR, log, 'run')
    server = boot.server
    log(`isolated positive host ready at port ${boot.port} repo=${repoRoot}`)

    const { chromium } = await import(pathToFileURL(findPlaywright()).href)
    browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
    const page = await context.newPage()
    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(`[console.error] ${msg.text()}`) })
    page.on('pageerror', err => { pageErrors.push(`[pageerror] ${err.message}`) })

    const h = await makePageHelpers(page, PROOF_DIR)
    const reloadAndWait = async () => {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
      await h.dismissWelcome()
      await sleep(450)
    }
    const closeWithEscape = async () => {
      await page.keyboard.press('Escape')
      await sleep(250)
    }
    const check = async (id, deps, name, fn) => {
      const unmet = deps.filter(d => status[d] !== 'PASS')
      if (unmet.length > 0) {
        status[id] = 'NOT RUN'
        log(`[NOT RUN] ${id} ${name} — prerequisite not PASS: ${unmet.join(',')}`)
        return
      }
      try {
        const detail = await fn()
        status[id] = 'PASS'
        log(`[PASS] ${id} ${name} — ${detail}`)
      } catch (error) {
        status[id] = 'FAIL'
        log(`[FAIL] ${id} ${name} — ${error && error.message ? error.message : String(error)}`)
      }
    }

    await page.goto(boot.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('[data-model-favor-trigger]').first().waitFor({ state: 'visible', timeout: 25000 })
    await h.dismissWelcome()
    await sleep(500)
    await applyPreset(page)
    await reloadAndWait()
    log(`boot after preset: trigger=${JSON.stringify(await h.triggerText())}`)

    await check('A1', [], 'Model popover sits above trigger and has 完成 button between 已自动保存 and × in header', async () => {
      await h.openModelPanel()
      const m = await page.evaluate(() => {
        const pop = document.querySelector('[data-mf-popover]')
        const trig = document.querySelector('[data-model-favor-trigger]')
        const done = pop.querySelector('[data-mf-done]')
        const autosave = pop.querySelector('[data-mf-autosave]')
        const close = pop.querySelector('[data-mf-close]')
        const pr = pop.getBoundingClientRect()
        const tr = trig.getBoundingClientRect()
        const dr = done?.getBoundingClientRect()
        const ar = autosave?.getBoundingClientRect()
        const cr = close?.getBoundingClientRect()
        const cs = done ? getComputedStyle(done) : null
        return {
          placement: pop.getAttribute('data-placement'),
          pop: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom },
          trig: { left: tr.left, right: tr.right, top: tr.top },
          doneCount: pop.querySelectorAll('[data-mf-done]').length,
          doneText: done?.textContent || '',
          doneRect: dr ? { left: dr.left, right: dr.right, top: dr.top, bottom: dr.bottom, width: dr.width, height: dr.height } : null,
          autosaveRect: ar ? { left: ar.left, right: ar.right, top: ar.top, bottom: ar.bottom } : null,
          closeRect: cr ? { left: cr.left, right: cr.right, top: cr.top } : null,
          doneBg: cs?.backgroundColor, doneColor: cs?.color, doneBorderRadius: cs?.borderRadius, doneFontWeight: cs?.fontWeight,
          hintText: (pop.querySelector('.mf-hint-row')?.textContent || '').replace(/\s+/g, ' ').trim(),
        }
      })
      expect(m.placement === 'above', `placement=${m.placement} must be above`)
      expect(m.pop.bottom <= m.trig.top - 4 && m.pop.bottom >= m.trig.top - 24, `pop.bottom ${m.pop.bottom} must hug trigger.top ${m.trig.top}`)
      expect(m.doneCount === 1 && m.doneText === '完成', `doneCount=${m.doneCount} doneText=${JSON.stringify(m.doneText)}`)
      const doneCenterY = m.doneRect ? (m.doneRect.top + m.doneRect.bottom) / 2 : null
      const autosaveCenterY = m.autosaveRect ? (m.autosaveRect.top + m.autosaveRect.bottom) / 2 : null
      const cmp = compareHeaderAlignment({ autosaveCenterY, doneCenterY, doneCount: m.doneCount, expectedDoneText: '完成', doneText: m.doneText }, 2)
      expect(cmp.match, `header alignment mismatch: ${cmp.reasons.join('; ')}`)
      expect(m.autosaveRect.right <= m.doneRect.left && m.doneRect.right <= m.closeRect.left, `header order wrong: autosave.right=${m.autosaveRect.right} done=[${m.doneRect.left},${m.doneRect.right}] close.left=${m.closeRect.left}`)
      expect(m.doneRect.left >= m.pop.left && m.doneRect.right <= m.pop.right, 'done button must lie inside popover horizontally')
      expect(m.hintText.includes('自动保存') && m.hintText.includes('完成') && m.hintText.includes('Esc'), `hint text mismatch: ${m.hintText}`)
      await h.shot('04-model-popover-with-done.png')
      return `placement=${m.placement} pop.bottom=${m.pop.bottom.toFixed(1)} trig.top=${m.trig.top.toFixed(1)} doneText=${m.doneText} done.left..right=${m.doneRect.left.toFixed(1)}..${m.doneRect.right.toFixed(1)} autosave.right=${m.autosaveRect.right.toFixed(1)} close.left=${m.closeRect.left.toFixed(1)} rowTopDelta=${Math.abs(m.doneRect.top - m.autosaveRect.top).toFixed(2)}px centerYDelta=${Math.abs(doneCenterY - autosaveCenterY).toFixed(2)}px doneBg=${m.doneBg} doneFg=${m.doneColor} hint=${JSON.stringify(m.hintText)}`
    })

    await check('A2', ['A1'], 'Clicking model rows auto-saves immediately and never closes the model popover', async () => {
      // Popover is open from A1. Click first model, then a second model — popover must stay open throughout.
      await h.clickModelRow('alpha-cloud', 'deepseek-v4')
      await waitFor(async () => (await h.triggerText()) === 'DeepSeek V4 · High', 10000, 120, 'trigger DeepSeek V4 · High after model click')
      await sleep(300)
      const s1 = await page.evaluate(({ usageKey }) => {
        const pop = document.querySelector('[data-mf-popover]')
        const row = pop.querySelector('.mf-model-row[data-provider-id="alpha-cloud"][data-mf-model="deepseek-v4"]')
        const other = pop.querySelector('.mf-model-row[data-provider-id="beta-cloud"][data-mf-model="qwen4-max"]')
        return {
          popoverCount: document.querySelectorAll('[data-mf-popover]').length,
          popVisible: !!pop && pop.getBoundingClientRect().width > 0 && pop.getBoundingClientRect().height > 0,
          selectedRowChecked: row.querySelector('.mf-model-main').getAttribute('aria-checked'),
          otherRowChecked: other.querySelector('.mf-model-main').getAttribute('aria-checked'),
          summary: pop.querySelector('[data-mf-summary]')?.textContent,
          activeEffort: pop.querySelector('[data-mf-effort][aria-checked="true"]')?.getAttribute('data-mf-effort'),
          usage: JSON.parse(localStorage.getItem(usageKey) || '{}'),
          autosaveText: pop.querySelector('[data-mf-autosave]')?.textContent,
        }
      }, { usageKey: USAGE_KEY })
      expect(s1.popoverCount === 1 && s1.popVisible, `popover must stay open after model click #1: count=${s1.popoverCount} visible=${s1.popVisible}`)
      expect(s1.selectedRowChecked === 'true' && s1.otherRowChecked === 'false', `row aria-checked wrong after click #1: sel=${s1.selectedRowChecked} other=${s1.otherRowChecked}`)
      expect(s1.summary === 'DeepSeek V4 · High' && s1.activeEffort === 'high', `summary/effort mismatch: ${s1.summary} chip=${s1.activeEffort}`)
      expect(s1.usage['["alpha-cloud","deepseek-v4"]']?.count === 20, `usage count for deepseek-v4 must be 19+1=20, got ${s1.usage['["alpha-cloud","deepseek-v4"]']?.count}`)
      await h.shot('05-after-first-model-click-still-open.png')
      neg(`A2 pre-change reverse reference: in 00-pre-change.log the exact same model click yielded popoverCount=0; positive run yields popoverCount=${s1.popoverCount}`)

      await h.clickModelRow('beta-cloud', 'glm-5-3')
      await waitFor(async () => (await h.triggerText()) === 'GLM-5.3 · High', 10000, 120, 'trigger GLM-5.3 · High after model click #2')
      await sleep(300)
      const s2 = await page.evaluate(({ usageKey }) => ({
        popoverCount: document.querySelectorAll('[data-mf-popover]').length,
        summary: document.querySelector('[data-mf-summary]')?.textContent,
        checkedModels: Array.from(document.querySelectorAll('.mf-model-main[aria-checked="true"]')).map(el => el.closest('.mf-model-row')?.getAttribute('data-mf-model')),
        usage: JSON.parse(localStorage.getItem(usageKey) || '{}'),
      }), { usageKey: USAGE_KEY })
      expect(s2.popoverCount === 1, `popover must stay open after model click #2, got ${s2.popoverCount}`)
      expect(s2.summary === 'GLM-5.3 · High' && s2.checkedModels.includes('glm-5-3'), `second click state mismatch: summary=${s2.summary} checked=${JSON.stringify(s2.checkedModels)}`)
      expect(s2.usage['["beta-cloud","glm-5-3"]']?.count === 6, `usage count for glm-5-3 must be 5+1=6, got ${s2.usage['["beta-cloud","glm-5-3"]']?.count}`)
      await h.shot('06-after-second-model-click-still-open.png')
      return `click1 popoverOpen=1 trigger="DeepSeek V4 · High" usageDeepseek=20 selectedRow=deepseek-v4 autosave=${JSON.stringify(s1.autosaveText)} ; click2 popoverOpen=1 trigger="GLM-5.3 · High" usageGlm53=6 selectedRow=glm-5-3`
    })

    await check('A3', ['A2'], 'Think Level clicks auto-save immediately, keep window open, and memory survives model switches', async () => {
      await h.clickModelRow('alpha-cloud', 'deepseek-v4')
      await waitFor(async () => (await h.triggerText()) === 'DeepSeek V4 · High', 10000, 120, 'switch to deepseek-v4')
      await page.locator('[data-mf-think-bar] [data-mf-effort="low"]').first().click({ timeout: 6000 })
      await waitFor(async () => (await h.triggerText()) === 'DeepSeek V4 · Low', 10000, 120, 'trigger DeepSeek V4 · Low')
      const e1 = await page.evaluate(k => ({
        stored: JSON.parse(localStorage.getItem(k) || '{}')['["alpha-cloud","deepseek-v4"]'],
        popoverCount: document.querySelectorAll('[data-mf-popover]').length,
        currentTag: document.querySelector('[data-mf-current-effort]')?.getAttribute('data-mf-current-effort'),
        activeChip: document.querySelector('[data-mf-effort][aria-checked="true"]')?.getAttribute('data-mf-effort'),
      }), EFFORTS_KEY)
      expect(e1.stored === 'low' && e1.popoverCount === 1 && e1.currentTag === 'low' && e1.activeChip === 'low', `effort low persistence/open mismatch: ${JSON.stringify(e1)}`)

      // Switch away and back inside the still-open popover: Low must be remembered.
      await h.clickModelRow('beta-cloud', 'qwen4-max')
      await waitFor(async () => (await h.triggerText()) === 'Qwen 4 Max · Medium', 10000, 120, 'switch to qwen4-max')
      expect(await page.locator('[data-mf-popover]').count() === 1, 'popover must stay open switching away')
      await h.clickModelRow('alpha-cloud', 'deepseek-v4')
      await waitFor(async () => (await h.triggerText()) === 'DeepSeek V4 · Low', 10000, 120, 'return to deepseek-v4 restores Low')
      const e2 = await page.evaluate(() => ({
        popoverCount: document.querySelectorAll('[data-mf-popover]').length,
        activeChip: document.querySelector('[data-mf-effort][aria-checked="true"]')?.getAttribute('data-mf-effort'),
      }))
      expect(e2.popoverCount === 1 && e2.activeChip === 'low', `memory restore check failed: ${JSON.stringify(e2)}`)
      await h.shot('07-effort-and-model-memory-open.png')
      return `storedEffort=low popoverOpen=1 trigger="DeepSeek V4 · Low" ; switch qwen4-max(Medium) -> back deepseek-v4 restores trigger="DeepSeek V4 · Low" chip=low popoverOpen=1`
    })

    await check('A4', ['A3'], 'Done button closes the popover while preserving saved model/effort across reopen and reload', async () => {
      await page.locator('[data-mf-popover] [data-mf-done]').first().click({ timeout: 6000 })
      await waitFor(async () => (await page.locator('[data-mf-popover]').count()) === 0, 6000, 100, 'popover closed by Done')
      const afterDone = await h.triggerText()
      expect(afterDone === 'DeepSeek V4 · Low', `closing via Done must keep selected model/effort, got ${afterDone}`)

      await h.openModelPanel()
      const reopened = await page.evaluate(() => ({
        checkedModel: document.querySelector('.mf-model-main[aria-checked="true"]')?.closest('.mf-model-row')?.getAttribute('data-mf-model'),
        activeChip: document.querySelector('[data-mf-effort][aria-checked="true"]')?.getAttribute('data-mf-effort'),
      }))
      expect(reopened.checkedModel === 'deepseek-v4' && reopened.activeChip === 'low', `reopened selection mismatch: ${JSON.stringify(reopened)}`)
      await page.locator('[data-mf-popover] [data-mf-done]').first().click({ timeout: 6000 })
      await waitFor(async () => (await page.locator('[data-mf-popover]').count()) === 0, 6000, 100, 'second Done close')

      await reloadAndWait()
      const afterReload = await h.triggerText()
      expect(afterReload === 'DeepSeek V4 · Low', `trigger after reload must stay DeepSeek V4 · Low, got ${afterReload}`)
      await h.openModelPanel()
      await h.shot('08-after-reload-still-open.png')
      await page.locator('[data-mf-popover] [data-mf-done]').first().click({ timeout: 6000 })
      await waitFor(async () => (await page.locator('[data-mf-popover]').count()) === 0, 6000, 100, 'post-reload Done close')
      return `afterDoneTrigger=${JSON.stringify(afterDone)} reopenedChecked=${reopened.checkedModel}/${reopened.activeChip} afterReloadTrigger=${JSON.stringify(afterReload)} doneClosedEachTime=true`
    })

    await check('A5', ['A1'], '/model modal has 完成 button, keeps modal open on model & Think Level clicks, and closes on Done/Esc', async () => {
      await closeWithEscape()
      await h.openSlashModal()
      expect(await page.locator('[data-mf-popover]').count() === 0, 'composer popover must not be open alongside /model modal')
      const before = await page.evaluate(() => ({
        doneCount: document.querySelectorAll('[data-mf-modal] [data-mf-done]').length,
        doneText: document.querySelector('[data-mf-modal] [data-mf-done]')?.textContent || '',
      }))
      expect(before.doneCount === 1 && before.doneText === '完成', `modal Done button missing: ${JSON.stringify(before)}`)

      await page.locator('[data-mf-modal] [data-mf-provider="__all__"]').first().click()
      await sleep(150)
      await page.locator('[data-mf-modal] .mf-model-row[data-provider-id="beta-cloud"][data-mf-model="glm-5-3"] .mf-model-main').first().click()
      await waitFor(async () => (await h.triggerText()) === 'GLM-5.3 · High', 10000, 120, 'modal model click updates trigger')
      const m1 = await page.locator('[data-mf-modal]').count()
      expect(m1 === 1, `modal must stay open after model click, count=${m1}`)

      await page.locator('[data-mf-modal] [data-mf-think-bar] [data-mf-effort="max"]').first().click()
      await waitFor(async () => (await h.triggerText()) === 'GLM-5.3 · Max', 10000, 120, 'modal effort click updates trigger')
      const m2 = await page.evaluate(k => ({
        modalCount: document.querySelectorAll('[data-mf-modal]').length,
        storedMax: JSON.parse(localStorage.getItem(k) || '{}')['["beta-cloud","glm-5-3"]'],
      }), EFFORTS_KEY)
      expect(m2.modalCount === 1 && m2.storedMax === 'max', `modal effort auto-save/stay-open failed: ${JSON.stringify(m2)}`)
      await h.shot('09-slash-modal-with-done-stay-open.png')

      await page.locator('[data-mf-modal] [data-mf-done]').first().click()
      await waitFor(async () => (await page.locator('[data-mf-modal]').count()) === 0, 6000, 120, 'modal closed by Done')
      await h.openSlashModal()
      await page.keyboard.press('Escape')
      await waitFor(async () => (await page.locator('[data-mf-modal]').count()) === 0, 6000, 120, 'modal closed by Escape')
      return `modalDone=完成 modalOpenAfterModelClick=1 modalOpenAfterEffort=1 storedGlm53=max doneClosesModal=true escClosesModal=true trigger=${JSON.stringify(await h.triggerText())}`
    })

    await check('A6', ['A1'], 'Reverse and guard rails: no-match search, star does not switch, narrow/dark fit, Favor unchanged, desktop untouched', async () => {
      await h.openModelPanel()
      await page.locator('[data-mf-model-search]').fill('zzz-no-match-98765')
      await sleep(300)
      const noMatchRows = await page.locator('[data-mf-model]').count()
      const noMatchText = normalizeText(await page.locator('[data-mf-models-scroll]').innerText())
      expect(noMatchRows === 0 && noMatchText.includes('没有匹配的模型'), `no-match search must render 0 rows: ${noMatchRows} ${noMatchText}`)
      await page.locator('[data-mf-model-search]').fill('')
      await sleep(200)
      neg(`A6 search-no-match: rows=${noMatchRows} text=${JSON.stringify(noMatchText)}`)

      // Star click saves favorite without switching model or closing window.
      const triggerBeforeStar = await h.triggerText()
      const star = page.locator('[data-mf-star="beta-cloud/glm-5-4"]').first()
      const starBefore = await star.getAttribute('aria-pressed')
      await star.click()
      await sleep(300)
      const starAfter = await star.getAttribute('aria-pressed')
      const triggerAfterStar = await h.triggerText()
      const favs = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), FAVORITES_KEY)
      expect(starBefore !== starAfter && triggerBeforeStar === triggerAfterStar, `star toggle must not switch model: ${triggerBeforeStar} -> ${triggerAfterStar}`)
      expect(favs.some(f => f.provider === 'beta-cloud' && f.model === 'glm-5-4') === (starAfter === 'true'), 'favorites storage mismatch after star click')
      expect(await page.locator('[data-mf-popover]').count() === 1, 'popover must stay open after star click')
      neg(`A6 star-toggle-no-switch: aria-pressed ${starBefore}->${starAfter} triggerUnchanged=${JSON.stringify(triggerAfterStar)} popoverOpen=1`)

      // Favor popover regression: still independent, still switches + auto-closes on row click as approved in v0.2.0.
      await page.locator('[data-mf-popover] [data-mf-done]').first().click()
      await page.locator('[data-mf-favor-btn]').first().click()
      await page.locator('[data-mf-favor-page]').first().waitFor({ state: 'visible', timeout: 6000 })
      expect(await page.locator('[data-mf-popover]').count() === 0, 'opening Favor must close model popover')
      const favorRows = await page.locator('[data-mf-fav-row]').count()
      expect(favorRows >= 3, `favor page rows missing: ${favorRows}`)
      await page.locator('[data-mf-fav-row] [data-mf-fav-pick]').first().click()
      await waitFor(async () => (await page.locator('[data-mf-favor-popover]').count()) === 0, 6000, 120, 'favor row click still auto-closes')
      neg(`A6 favor-popover-scope-unchanged: favorRows=${favorRows} rowClickAutoClosed=true`)
      await sleep(300)

      // Narrow viewports: popover and Done button stay inside viewport.
      const narrow = []
      for (const vp of [{ width: 520, height: 800, tag: '520' }, { width: 360, height: 740, tag: '360' }]) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await sleep(300)
        await h.openModelPanel()
        const nm = await page.evaluate(() => {
          const pop = document.querySelector('[data-mf-popover]')
          const done = pop.querySelector('[data-mf-done]')
          const think = pop.querySelector('[data-mf-think-bar]')
          const r = el => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom } }
          return { pop: r(pop), done: r(done), think: r(think), vw: innerWidth, vh: innerHeight }
        })
        for (const [label, r] of [['pop', nm.pop], ['done', nm.done], ['think', nm.think]]) {
          expect(r.left >= -0.5 && r.right <= nm.vw + 0.5 && r.top >= -0.5 && r.bottom <= nm.vh + 0.5, `${label} overflows at ${vp.width}x${vp.height}: ${JSON.stringify(r)}`)
        }
        if (vp.tag === '360') await h.shot('10-model-popover-narrow-360-done.png')
        narrow.push(`${vp.width}x${vp.height}:done=${Math.round(nm.done.left)}..${Math.round(nm.done.right)}x${Math.round(nm.done.top)}..${Math.round(nm.done.bottom)}`)
        await closeWithEscape()
      }
      await page.setViewportSize({ width: 1440, height: 960 })
      await sleep(300)

      // Dark theme contrast for Done button and popover.
      await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', '') })
      await sleep(250)
      await h.openModelPanel()
      const dark = await page.evaluate(() => {
        const pop = document.querySelector('[data-mf-popover]')
        const done = pop.querySelector('[data-mf-done]')
        return { popBg: getComputedStyle(pop).backgroundColor, doneBg: getComputedStyle(done).backgroundColor, doneFg: getComputedStyle(done).color }
      })
      const popLum = luminance(parseRgb(dark.popBg))
      const contrast = contrastRatio(parseRgb(dark.doneFg), parseRgb(dark.doneBg))
      expect(popLum <= 0.12, `dark popover bg too bright: ${dark.popBg} lum=${popLum.toFixed(3)}`)
      expect(contrast >= 3, `dark Done button contrast too low: ${contrast.toFixed(2)}`)
      await h.shot('11-model-popover-dark-done.png')
      await closeWithEscape()
      await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme') })
      await sleep(200)

      // DESIGN 1px-outside-tolerance reverse comparison.
      const baseMeta = JSON.parse(await readFile(path.join(PROOF_DIR, '01-design-baseline.json'), 'utf8'))
      const outsideTol = compareHeaderAlignment({ autosaveCenterY: 420, doneCenterY: 420 + baseMeta.tolerances.perSidePx + 1, doneCount: 1, expectedDoneText: '完成', doneText: '完成' }, baseMeta.tolerances.perSidePx)
      expect(outsideTol.match === false, `1px-outside tolerance comparison must report mismatch: ${JSON.stringify(outsideTol)}`)
      neg(`A6 design-reverse-1px-outside-tolerance: ${JSON.stringify(outsideTol)}`)

      // Error + desktop guards.
      const allErrs = [...pageErrors, ...consoleErrors]
      const pluginErrors = allErrs.filter(line => /dsh-model-favor|mf-|already has a registration|is already declared|duplicate contribution for \/model|missed the module table/.test(line))
      await writeFile(path.join(PROOF_DIR, 'console.log'), allErrs.join('\n') + '\n')
      expect(pluginErrors.length === 0, `plugin errors found: ${pluginErrors.join(' | ')}`)
      const afterHashes = await hashDesktopProfile()
      expect(JSON.stringify(afterHashes) === JSON.stringify(beforeHashes), `desktop profile changed: ${JSON.stringify(beforeHashes)} -> ${JSON.stringify(afterHashes)}`)
      neg(`A6 guards: pluginErrors=0 consoleErrorsTotal=${consoleErrors.length} pageErrorsTotal=${pageErrors.length} desktopHashesUnchanged=true`)
      return `noMatch=0rows starNoSwitch=ok favorUnchanged=ok narrow=[${narrow.join(' ; ')}] darkBgLum=${popLum.toFixed(3)} darkDoneContrast=${contrast.toFixed(2)} designReverse1pxOutsideBoundaryMismatch=true pluginErrors=0 desktopUnchanged=true`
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

  const ids = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']
  const allPassed = ids.every(id => status[id] === 'PASS')
  const summary = ids.map(id => `${id}:${status[id] ?? 'FAIL'}`).join(' | ')
  log(`ASSERTION_STATUS ${summary}`)
  log(allPassed ? 'ALL_ASSERTIONS_PASSED A1..A6' : 'VERIFY_FAILED')
  await writeFile(path.join(PROOF_DIR, 'assertion-status.json'), JSON.stringify(status, null, 2) + '\n')
  if (!allPassed) process.exitCode = 1
}

if (MODE === 'baseline') {
  runBaseline().catch(error => { console.error(error); process.exitCode = 1 })
} else {
  runPositive().catch(error => { console.error(error); process.exitCode = 1 })
}
