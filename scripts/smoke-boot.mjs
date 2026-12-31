#!/usr/bin/env node
/**
 * Cross-platform smoke test for @aiwayds/dsh-model-favor.
 *
 * Uses an isolated DSH_HOME so no real profile is touched:
 *   1. build, npm pack to a temp dir
 *   2. dsh plugin --profile mf-smoke add <tgz>
 *   3. verify dependencies + dsh.profile.bundles in the isolated profile
 *   4. dsh --profile mf-smoke --dump-config contains the loader row
 *   5. start dsh web, fetch the login URL, assert the HTML shell responds 200
 *
 * DSH_BIN overrides the dsh executable (default: `dsh` from PATH).
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DSH_BIN = process.env.DSH_BIN || 'dsh'
const PKG_NAME = '@aiwayds/dsh-model-favor'
const PROFILE = 'mf-smoke'

const redact = (text) => String(text ?? '').replace(/token=[^\s"'<>]+/g, 'token=***')

function runOrFail(label, command, args, options = {}) {
  const res = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    encoding: 'utf8',
    timeout: options.timeout ?? 300000,
    env: options.env ?? process.env,
  })
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
  if (!options.quiet && out) process.stdout.write(redact(out))
  if (res.error) throw new Error(`${label} failed to start: ${res.error.message}`)
  if (res.status !== 0) throw new Error(`${label} failed with exit code ${res.status}`)
  return res
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : null
      server.close(() => {
        if (port === null) reject(new Error('could not allocate a port'))
        else resolve(port)
      })
    })
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve()
    let done = false
    let killTimer
    let giveUpTimer
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(killTimer)
      clearTimeout(giveUpTimer)
      resolve()
    }
    child.once('exit', finish)
    try { child.kill('SIGTERM') } catch { /* already gone */ }
    killTimer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
    }, 10000)
    giveUpTimer = setTimeout(finish, 15000)
  })
}

async function main() {
  const packDir = mkdtempSync(path.join(os.tmpdir(), 'mf-smoke-pack-'))
  const homeDir = mkdtempSync(path.join(os.tmpdir(), 'mf-smoke-home-'))
  let child = null
  try {
    console.log(`smoke: repo=${repoRoot}`)
    console.log(`smoke: dsh=${DSH_BIN}`)

    console.log('smoke: building package')
    runOrFail('npm run build', 'npm', ['run', 'build'])

    console.log('smoke: packing tarball')
    const packRes = runOrFail('npm pack', 'npm', ['pack', '--json', '--pack-destination', packDir], { cwd: repoRoot, quiet: true })
    let packInfo
    try {
      packInfo = JSON.parse(packRes.stdout)
    } catch {
      throw new Error('failed to parse npm pack --json output')
    }
    const filename = Array.isArray(packInfo) ? packInfo[0]?.filename : packInfo?.filename
    if (!filename) throw new Error('npm pack did not report a filename')
    const tgz = path.join(packDir, filename)
    if (!existsSync(tgz)) throw new Error(`tarball missing at ${tgz}`)
    const packedFiles = Array.isArray(packInfo) ? packInfo[0]?.entryCount : packInfo?.entryCount
    console.log(`smoke: tarball=${tgz} (${packedFiles ?? '?'} files)`)

    const isolatedEnv = { ...process.env, DSH_HOME: homeDir }
    console.log(`smoke: installing into isolated profile ${PROFILE} (DSH_HOME=${homeDir})`)
    runOrFail('dsh plugin add', DSH_BIN, ['plugin', '--profile', PROFILE, 'add', tgz], { env: isolatedEnv })

    const profilePkgPath = path.join(homeDir, 'profiles', PROFILE, 'package.json')
    if (!existsSync(profilePkgPath)) throw new Error(`isolated profile package.json missing: ${profilePkgPath}`)
    const profilePkg = JSON.parse(readFileSync(profilePkgPath, 'utf8'))
    // `dsh plugin` initializes an unknown profile name with only dsh-base.
    // This smoke needs the web app bundle too, so prepend the official web
    // template bundles (same order as a real `dsh web` profile) in the
    // isolated profile only.
    const beforeBundles = profilePkg.dsh?.profile?.bundles ?? []
    const requiredPrefix = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
    const nextBundles = [...requiredPrefix, ...beforeBundles.filter((b) => !requiredPrefix.includes(b))]
    if (JSON.stringify(beforeBundles) !== JSON.stringify(nextBundles)) {
      profilePkg.dsh = profilePkg.dsh ?? {}
      profilePkg.dsh.profile = profilePkg.dsh.profile ?? {}
      profilePkg.dsh.profile.bundles = nextBundles
      writeFileSync(profilePkgPath, JSON.stringify(profilePkg, null, 2) + '\n')
      console.log(`smoke: updated isolated profile bundles -> ${JSON.stringify(nextBundles)}`)
    }
    const depOk = Boolean(profilePkg.dependencies && profilePkg.dependencies[PKG_NAME] !== undefined)
    const bundleOk = Array.isArray(nextBundles) && nextBundles.includes(PKG_NAME)
    console.log(`smoke: profile dep=${depOk} bundle=${bundleOk}`)
    if (!depOk || !bundleOk) throw new Error('isolated profile is missing dependency or bundle entry')

    console.log('smoke: checking --dump-config')
    const dump = runOrFail('dsh --dump-config', DSH_BIN, ['--profile', PROFILE, '--dump-config'], { env: isolatedEnv, quiet: true })
    if (!String(dump.stdout).includes('- id: dsh-model-favor')) {
      throw new Error('dump-config does not contain "- id: dsh-model-favor"')
    }
    const matched = String(dump.stdout).split('\n').filter((line) => line.includes('dsh-model-favor'))
    console.log(`smoke: dump-config matches: ${JSON.stringify(matched)}`)

    const port = await getFreePort()
    console.log(`smoke: starting dsh web on port ${port}`)
    let output = ''
    child = spawn(DSH_BIN, ['--profile', PROFILE, '--no-open', '--port', String(port)], {
      env: isolatedEnv,
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const onData = (chunk) => { output += chunk.toString('utf8') }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    let exitInfo = null
    child.on('exit', (code, signal) => { exitInfo = { code, signal } })

    const urlMatch = /http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/
    let url
    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      const match = output.match(urlMatch)
      if (match) {
        url = match[0]
        break
      }
      if (exitInfo) throw new Error(`dsh server exited early: code=${exitInfo.code} signal=${exitInfo.signal}`)
      await sleep(250)
    }
    if (!url) throw new Error(`dsh web did not print a login URL within 60s\n${redact(output)}`)
    console.log(`smoke: dsh web printed ${redact(url)}`)

    // The launch token is exchanged for a session cookie (303 -> ./). Node's
    // fetch has no cookie jar, so carry the minted cookie manually for the
    // clean root request, mirroring what a browser does.
    const loginRes = await fetch(url, { redirect: 'manual' })
    console.log(`smoke: GET login URL -> HTTP ${loginRes.status}`)
    let pageRes = loginRes
    let html
    const mintedCookie = loginRes.headers.getSetCookie?.()[0] ?? loginRes.headers.get('set-cookie')
    if (loginRes.status === 301 || loginRes.status === 302 || loginRes.status === 303) {
      const location = loginRes.headers.get('location') || './'
      const target = new URL(location, url).href
      if (!mintedCookie) throw new Error('login token exchange did not mint a session cookie')
      const cookie = mintedCookie.split(';')[0]
      pageRes = await fetch(target, { headers: { cookie }, redirect: 'manual' })
      console.log(`smoke: GET clean root with session cookie -> HTTP ${pageRes.status}`)
      html = await pageRes.text()
    } else {
      html = await loginRes.text()
    }
    console.log(`smoke: page ${html.length} bytes`)
    if (pageRes.status !== 200) throw new Error(`unexpected HTTP status ${pageRes.status}`)
    const hasBoot = html.includes('__DSH_BOOT__') || html.includes('<div id="root">') || html.includes('<html')
    if (!hasBoot) throw new Error('HTML response did not look like the DSH web shell')
    console.log('smoke: HTML shell check passed')
    console.log('SMOKE BOOT PASS')
  } finally {
    await stopChild(child)
    rmSync(packDir, { recursive: true, force: true })
    rmSync(homeDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(`smoke: FAIL — ${redact(error instanceof Error ? (error.stack || error.message) : String(error))}`)
  process.exit(1)
})
