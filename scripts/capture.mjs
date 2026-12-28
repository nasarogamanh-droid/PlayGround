import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const url = process.env.CAPTURE_URL
const output = process.env.CAPTURE_DIR
if (!url || !output) {
  console.error('Set CAPTURE_URL and CAPTURE_DIR.')
  process.exit(1)
}
try {
  new URL(url)
} catch {
  console.error('CAPTURE_URL must be an absolute URL.')
  process.exit(1)
}
mkdirSync(output, { recursive: true })

const runtime = join(process.env.HOME, '.local/share/omgithub-playwright')
const require = createRequire(join(runtime, 'package.json'))
let chromium, config
try {
  ;({ chromium } = require('playwright'))
  config = require('node:fs').readFileSync(join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8')
  config = JSON.parse(config)
} catch (error) {
  console.error(`Unable to load browser setup: ${error.message}`)
  process.exit(75)
}
if (process.platform === 'linux') {
  try {
    process.env.DISPLAY ||= ':' + require('node:fs').readFileSync(join(runtime, 'display'), 'utf8').trim()
  } catch (error) {
    console.error(`Unable to load browser display: ${error.message}`)
    process.exit(75)
  }
}

let browser
let exitCode = 0
const transient = error => Object.assign(error, { exitCode: 75 })
try {
  browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(error => { throw transient(error) })
  const origin = new URL(url).origin
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    let page
    try {
      page = await browser.newPage({ viewport: { width, height } }).catch(error => { throw transient(error) })
      page.setDefaultTimeout(30000)
      const pageErrors = []
      const badResponses = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('response', response => {
        const responseUrl = new URL(response.url())
        if (responseUrl.origin === origin && response.status() >= 400 && responseUrl.pathname !== '/favicon.ico') {
          badResponses.push(`HTTP ${response.status()} ${response.url()}`)
        }
      })
      let response
      try {
        response = await page.goto(url, { waitUntil: 'load', timeout: 45000 })
      } catch (error) {
        throw transient(error)
      }
      if (!response?.ok()) {
        const status = response?.status()
        throw Object.assign(new Error(`Preview navigation returned HTTP ${status ?? 'no response'}`), {
          exitCode: !status || [408, 429, 500, 502, 503, 504].includes(status) ? 75 : 1
        })
      }
      await page.locator('body').waitFor({ state: 'visible' })
      await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas')
        if (!canvas || canvas.width < 2 || canvas.height < 2) return false
        const context = canvas.getContext('2d')
        if (!context) return false
        const colors = new Set()
        for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
          const px = Math.floor((x + .5) * canvas.width / 7)
          const py = Math.floor((y + .5) * canvas.height / 7)
          colors.add(Array.from(context.getImageData(px, py, 1, 1).data).join(','))
        }
        return colors.size >= 4
      }, { timeout: 10000 })
      await page.evaluate(() => document.fonts.ready)
      const start = page.getByRole('button', { name: /^start race$/i })
      if (await start.count() === 1 && await start.isVisible()) {
        await start.click()
        await page.waitForTimeout(3800)
      }
      if (pageErrors.length) throw new Error(`Page runtime error: ${pageErrors.join('; ')}`)
      if (badResponses.length) throw new Error(`Failed preview resource: ${badResponses.join('; ')}`)
      await page.screenshot({ path: join(output, `final-${name}.png`), fullPage: false, timeout: 30000 })
      console.log(`Saved ${name} capture (${width}x${height}).`)
    } catch (error) {
      if (error.exitCode === 75) throw error
      if (error.name === 'TimeoutError' || !browser.isConnected()) throw transient(error)
      throw error
    } finally {
      await page?.close().catch(error => { throw transient(error) })
    }
  }
} catch (error) {
  console.error(error)
  exitCode = error.exitCode || 1
} finally {
  await browser?.close().catch(error => {
    console.error(error)
    exitCode ||= 75
  })
}
process.exitCode = exitCode
