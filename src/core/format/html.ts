import type { VersionView } from '@/core/view'
import { versionBlocks } from './blocks'
import type { Block, Inline } from './blocks'

// The `text/html` half of "Copy (formatted)" (docs/08): headings and tables with inline borders,
// so they survive pasting into Docs, Notion or email. Every piece of text is escaped.

const CELL = 'border:1px solid #ccc;padding:6px 8px;vertical-align:top'
const TABLE = 'border-collapse:collapse'

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const inline = (parts: Inline[]): string =>
  parts
    .map((p) => (typeof p === 'string' ? escapeHtml(p) : `<b>${escapeHtml(p.bold)}</b>`))
    .join('')

function render(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`
    case 'para':
      return `<p>${inline(block.parts)}</p>`
    case 'table': {
      const style = (i: number) => `${CELL};text-align:${block.align[i] ?? 'left'}`
      const head = block.head
        .map((h, i) => `<th style="${style(i)}">${escapeHtml(h)}</th>`)
        .join('')
      const rows = block.rows
        .map(
          (row) =>
            `<tr>${row.map((c, i) => `<td style="${style(i)}">${inline([c])}</td>`).join('')}</tr>`,
        )
        .join('')
      return `<table style="${TABLE}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`
    }
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`
    }
    case 'checklist':
      return `<ul>${block.items
        .map((x) => `<li>${x.done ? '☑' : '☐'} ${escapeHtml(x.text)}</li>`)
        .join('')}</ul>`
  }
}

/** A version as an HTML fragment for the clipboard. */
export function toHtml(view: VersionView): string {
  return versionBlocks(view).map(render).join('\n')
}
