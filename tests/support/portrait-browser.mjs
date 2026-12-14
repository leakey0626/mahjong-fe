import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'
import { build, preview } from 'vite'

export const browsers = { chromium, webkit }

export async function serveProduction(t) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const outDir = await mkdtemp(join(tmpdir(), 'mahjong-portrait-'))
  let server
  t.after(async () => {
    try {
      await server?.close()
    } finally {
      await rm(outDir, { recursive: true, force: true })
    }
  })

  const config = { root, base: '/', logLevel: 'error', build: { outDir } }
  await build(config)
  server = await preview({
    ...config,
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  const { port } = server.httpServer.address()
  return `http://127.0.0.1:${port}`
}

export async function launchBrowser(engine) {
  const browserType = browsers[engine]
  const channel = engine === 'chromium'
    ? process.env.PORTRAIT_CHROMIUM_CHANNEL
      || (existsSync(chromium.executablePath()) ? undefined : 'chrome')
    : undefined

  try {
    return await browserType.launch({ channel })
  } catch (error) {
    throw new Error(
      `Cannot launch ${engine}. Install its browser with npx playwright install ${engine}.`,
      { cause: error },
    )
  }
}
