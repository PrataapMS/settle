import type { LogEntry } from '@/core/schema'
import { versionViews } from '@/core/view'
import type { VersionView } from '@/core/view'
import { versionBlocks } from './blocks'
import type { Block, Inline } from './blocks'
import { causeLine } from './labels'

/**
 * Model text goes into one table cell: backslashes and pipes escaped (backslashes first, so a
 * `\|` in the text can't turn into a cell break) and line breaks folded into spaces.
 */
const cell = (text: string): string =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ')

const inline = (parts: Inline[], inCell = false): string =>
  parts
    .map((p) => (typeof p === 'string' ? p : p.bold ? `**${p.bold}**` : ''))
    .map((text) => (inCell ? cell(text) : text))
    .join('')

function render(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text}`
    case 'para':
      return inline(block.parts)
    case 'table':
      return [
        `| ${block.head.map(cell).join(' | ')} |`,
        `|${block.align.map((a) => (a === 'right' ? '---:' : '---')).join('|')}|`,
        ...block.rows.map((row) => `| ${row.map((c) => inline([c], true)).join(' | ')} |`),
      ].join('\n')
    case 'list':
      return block.items
        .map((item, i) => `${block.ordered ? `${i + 1}.` : '-'} ${inline(item)}`)
        .join('\n')
    case 'checklist':
      return block.items.map((x) => `- [${x.done ? 'x' : ' '}] ${x.text}`).join('\n')
  }
}

/** A version as Markdown (docs/08, Copy formats). Blocks are separated by blank lines. */
export function toMarkdown(view: VersionView): string {
  return `${versionBlocks(view).map(render).join('\n\n')}\n`
}

/**
 * The whole thread: the title, then for each version the user's message, the reply and the
 * version's Markdown, separated by `---`.
 */
export function threadToMarkdown(log: readonly LogEntry[]): string {
  const views = versionViews(log)
  const parts = [`# ${views[0]!.state.title}`]
  for (const view of views) {
    const lines =
      view.entry.kind === 'decision'
        ? [`**You:** ${view.entry.user_text}`, `**Settle:** ${view.record.reply}`]
        : [`*${causeLine(view.entry, view.state) ?? ''}*`]
    parts.push(`${lines.join('\n\n')}\n\n${toMarkdown(view).trimEnd()}`)
  }
  return `${parts.join('\n\n---\n\n')}\n`
}
