import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const viteCli = fileURLToPath(new URL('../../node_modules/vite/bin/vite.js', import.meta.url))

// The asset header tests need the real client build (index.html, hashed assets, _headers),
// which wrangler.jsonc serves from dist/client. A child process keeps Vite's build out of the
// test runner's module graph.
export default function buildClientAssets(): void {
  execFileSync(process.execPath, [viteCli, 'build', '--logLevel', 'error'], { stdio: 'inherit' })
}
