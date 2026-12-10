import { toast } from '@/components/ui/toast'
import { toContractJson, toHtml, toMarkdown } from '@/core/format'
import type { VersionView } from '@/core/view'

// Copy formats (docs/08, Copy formats). Failures say so; the caller may open the Export section.

async function write(item: () => Promise<void>, done: string): Promise<boolean> {
  try {
    await item()
    toast(done)
    return true
  } catch {
    toast('Clipboard blocked')
    return false
  }
}

export const copyText = (text: string, done: string) =>
  write(() => navigator.clipboard.writeText(text), done)

/** HTML for rich paste (Docs, Notion, email) with the Markdown as plain text; falls back to text. */
export function copyFormatted(view: VersionView): Promise<boolean> {
  const markdown = toMarkdown(view)
  return write(async () => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) {
      return navigator.clipboard.writeText(markdown)
    }
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([toHtml(view)], { type: 'text/html' }),
        'text/plain': new Blob([markdown], { type: 'text/plain' }),
      }),
    ])
  }, `Copied v${view.v}`)
}

export const copyMarkdown = (view: VersionView) =>
  copyText(toMarkdown(view), `Copied v${view.v} as Markdown`)

export const copyJson = (view: VersionView) =>
  copyText(toContractJson(view), `Copied v${view.v} as JSON`)
