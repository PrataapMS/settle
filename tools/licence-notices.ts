import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const NOTICES_FILE = 'third-party-licenses.txt'

// Code copied into the repo rather than installed (shadcn/ui components).
const VENDORED = [{ name: 'shadcn/ui', dir: 'src/components/ui' }]
const LICENCE_FILE = /^(licen[cs]e|copying|ofl)(\.(md|txt))?$/i
// Inlined into sw.js by the PWA plugin's own build, so they never appear in the client bundle.
const SERVICE_WORKER_PACKAGES = [
  'workbox-core',
  'workbox-precaching',
  'workbox-routing',
  'workbox-strategies',
]
// The last node_modules segment of a module id names the package that holds it.
const PACKAGE_ROOT = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//

interface Notice {
  title: string
  licence: string
  text: string
}

// The MIT terms, for packages that declare MIT but ship no licence file.
const MIT_TERMS = readFileSync('LICENSE', 'utf8').split('\n').slice(4).join('\n').trim()

function licenceText(dir: string, name: string, mitHolder?: string): string {
  const file = readdirSync(dir).find((entry) => LICENCE_FILE.test(entry))
  if (file !== undefined) return readFileSync(join(dir, file), 'utf8').trim()
  if (mitHolder !== undefined) return `MIT License\n\nCopyright (c) ${mitHolder}\n\n${MIT_TERMS}`
  throw new Error(`${name} ships no licence file; add its notice by hand`)
}

function packageNotice(dir: string): Notice {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name: string
    version: string
    license?: string
    author?: string | { name: string }
  }
  const author = typeof manifest.author === 'object' ? manifest.author.name : manifest.author
  // Author names only: the notice is public, so drop any e-mail address.
  const holder = author?.replace(/\s*<[^>]*>/, '')
  return {
    title: `${manifest.name}@${manifest.version}`,
    licence: manifest.license ?? 'see below',
    text: licenceText(dir, manifest.name, manifest.license === 'MIT' ? holder : undefined),
  }
}

function format(notices: Notice[]): string {
  const header =
    'Settle bundles the open-source software below. Each notice is reproduced as its licence requires.\n'
  const body = notices.map(
    (n) => `${'='.repeat(72)}\n${n.title} (${n.licence})\n${'='.repeat(72)}\n\n${n.text}\n`,
  )
  return [header, ...body].join('\n')
}

/**
 * Writes the licence notices of every package in the client bundle to /third-party-licenses.txt
 * (docs/10, Licences). Minified output drops the notices that MIT and OFL ask us to keep.
 */
export function licenceNotices(): Plugin {
  return {
    name: 'settle:licence-notices',
    apply: 'build',
    applyToEnvironment: (environment) => environment.name === 'client',
    generateBundle(_options, bundle) {
      const roots = new Set<string>()
      for (const output of Object.values(bundle)) {
        const ids = output.type === 'chunk' ? output.moduleIds : output.originalFileNames
        for (const id of ids) {
          const match = PACKAGE_ROOT.exec(id.replaceAll('\\', '/'))
          if (match) roots.add(`${match[1]}${match[2]}`)
        }
      }
      const store = 'node_modules/.pnpm'
      for (const name of SERVICE_WORKER_PACKAGES) {
        const entry = readdirSync(store).find((dir) => dir.startsWith(`${name}@`))
        if (entry === undefined) throw new Error(`${name} is not installed`)
        roots.add(join(store, entry, 'node_modules', name))
      }
      const packages = [...roots]
        .filter((dir) => existsSync(join(dir, 'package.json')))
        .map(packageNotice)
      const vendored = VENDORED.map(({ name, dir }) => ({
        title: name,
        licence: 'MIT',
        text: licenceText(dir, name),
      }))
      const notices = [...packages, ...vendored]
        .filter((n, i, all) => all.findIndex((other) => other.title === n.title) === i)
        .sort((a, b) => a.title.localeCompare(b.title))
      this.emitFile({ type: 'asset', fileName: NOTICES_FILE, source: format(notices) })
    },
  }
}
