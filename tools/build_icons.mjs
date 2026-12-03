// Builds the app icons in public/ from the Settle mark (src/components/Logo.tsx), drawn in the
// midnight theme's primary on its background. Run after changing the mark:
//   node tools/build_icons.mjs
// PNGs are rendered with Playwright's Chromium, so no image library is needed.
import { Buffer } from 'node:buffer'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const PUBLIC = join(import.meta.dirname, '..', 'public')
const BACKGROUND = '#0b0f12'
const MARK = '#6bc9ca'
// The mark's paths in its 24 × 24 box; its centre is (12, 13.5).
const PATHS = ['M3 8h18', 'M12 8 8 19h8l-4-11']

/** A 512 × 512 icon; `scale` sizes the mark, `radius` rounds the background. */
function icon({ scale, radius }) {
  const x = 256 - 12 * scale
  const y = 256 - 13.5 * scale
  const paths = PATHS.map((d) => `<path d="${d}"/>`).join('')
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">',
    `<rect width="512" height="512" rx="${radius}" fill="${BACKGROUND}"/>`,
    `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${MARK}"`,
    ` stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`,
    '</svg>\n',
  ].join('')
}

// "any" icons keep the mark large; maskable ones keep it inside the 80% safe zone.
const ROUNDED = icon({ scale: 16, radius: 96 })
const SQUARE = icon({ scale: 16, radius: 0 })
const MASKABLE = icon({ scale: 13, radius: 0 })

const PNGS = [
  { file: 'pwa-192x192.png', svg: ROUNDED, size: 192 },
  { file: 'pwa-512x512.png', svg: ROUNDED, size: 512 },
  { file: 'maskable-512x512.png', svg: MASKABLE, size: 512 },
  // iOS rounds the corners itself.
  { file: 'apple-touch-icon.png', svg: SQUARE, size: 180 },
]

writeFileSync(join(PUBLIC, 'favicon.svg'), ROUNDED)

const browser = await chromium.launch()
try {
  for (const { file, svg, size } of PNGS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}</style><img src="${src}" width="${size}" height="${size}">`,
    )
    await page.locator('img').evaluate((img) => img.decode())
    await page.screenshot({ path: join(PUBLIC, file), omitBackground: true })
    await page.close()
  }
} finally {
  await browser.close()
}
