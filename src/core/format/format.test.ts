import { describe, expect, it } from 'vitest'
import {
  escapeHtml,
  formatComputed,
  threadToMarkdown,
  toContractJson,
  toHtml,
  toMarkdown,
} from '@/core/format'
import type { LogEntry } from '@/core/schema'
import { selectVersionView } from '@/core/view'
import type { VersionView } from '@/core/view'

const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})
const mainLog = logs['/fixtures/rent-or-buy/expected/log.json']!
const editsLog = logs['/fixtures/rent-or-buy-edits/expected/log.json']!

const v3 = () => selectVersionView(mainLog, 3, [0])

/** Every Markdown table row has the same number of unescaped cell separators as its header. */
function tablesAreWellFormed(markdown: string): boolean {
  const tables = markdown.split('\n\n').filter((b) => b.startsWith('| '))
  return (
    tables.length > 0 &&
    tables.every((table) => {
      const counts = table.split('\n').map((line) => line.replace(/\\\|/g, '').split('|').length)
      return counts.every((c) => c === counts[0])
    })
  )
}

describe('snapshots of v3 of the main fixture', () => {
  it('Markdown', async () => {
    await expect(toMarkdown(v3())).toMatchFileSnapshot('__snapshots__/rent-or-buy-v3.md')
  })

  it('HTML', async () => {
    await expect(toHtml(v3())).toMatchFileSnapshot('__snapshots__/rent-or-buy-v3.html')
  })

  it('contract JSON', async () => {
    await expect(toContractJson(v3())).toMatchFileSnapshot('__snapshots__/rent-or-buy-v3.json')
  })

  it('thread Markdown', async () => {
    await expect(threadToMarkdown(mainLog)).toMatchFileSnapshot(
      '__snapshots__/rent-or-buy-thread.md',
    )
  })
})

describe('toMarkdown', () => {
  it('has well-formed tables and ticks checked items', () => {
    const md = toMarkdown(v3())
    expect(tablesAreWellFormed(md)).toBe(true)
    expect(md).toMatch(/^- \[x\] /m)
    expect(md).toMatch(/^- \[ \] /m)
  })

  it('keeps model text with pipes and line breaks inside its table cell', () => {
    const view: VersionView = structuredClone(v3())
    view.state.matrix[0]!.basis = 'Rent | buy\ncomparison'
    const md = toMarkdown(view)
    expect(md).toContain('Rent \\| buy comparison')
    expect(tablesAreWellFormed(md)).toBe(true)
  })

  it('escapes backslashes so an escaped pipe in the text stays inside the cell', () => {
    const view: VersionView = structuredClone(v3())
    view.state.matrix[0]!.basis = 'a\\|b'
    const md = toMarkdown(view)
    expect(md).toContain('a\\\\\\|b')
    const row = md.split('\n').find((line) => line.includes('a\\\\'))!
    const header = md.split('\n').find((line) => line.startsWith('| Criterion'))!
    const cells = (line: string) => line.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length
    expect(cells(row)).toBe(cells(header))
  })

  it('shows engine numbers, not model ones', () => {
    const md = toMarkdown(v3())
    const { state } = v3()
    for (const [option, total] of Object.entries(state.totals)) {
      expect(md).toContain(`**${total}**`)
      expect(option).toBeTruthy()
    }
    expect(md).toContain(`Ceiling ${state.ceiling[0]!.toUpperCase()}${state.ceiling.slice(1)}`)
  })
})

describe('toHtml', () => {
  it('uses tables with inline borders on every cell', () => {
    const html = toHtml(v3())
    const cells = html.match(/<t[hd] [^>]*>/g) ?? []
    expect(html).toMatch(/<table style="border-collapse:collapse">/)
    expect(cells.length).toBeGreaterThan(10)
    for (const c of cells) expect(c).toContain('border:1px solid #ccc')
  })

  it('escapes model text', () => {
    const view: VersionView = structuredClone(v3())
    view.state.verdict = '<img src=x onerror=alert(1)> & "quotes"'
    view.record.claim = "<script>alert('x')</script>"
    const html = toHtml(view)
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;')
    expect(escapeHtml(`<a href='x'>`)).toBe('&lt;a href=&#39;x&#39;&gt;')
  })
})

describe('toContractJson', () => {
  it('carries the record and the engine-computed fields', () => {
    const view = v3()
    const contract = JSON.parse(toContractJson(view)) as Record<string, unknown>
    expect(contract.record).toEqual(view.record)
    expect(contract.computed).toMatchObject({
      totals: view.state.totals,
      ceiling: view.state.ceiling,
      evidence: view.state.evidence,
      gates: view.state.gates,
    })
    expect(contract.log_head).toBe(view.state.log_head)
  })
})

describe('selectVersionView', () => {
  it('returns the version, its record and the version before', () => {
    const view = selectVersionView(mainLog, 2)
    expect(view.state.v).toBe(2)
    expect(view.previous?.v).toBe(1)
    expect(view.entry.kind).toBe('decision')
    expect(selectVersionView(mainLog, 1).previous).toBeNull()
  })

  it('refuses versions that do not exist', () => {
    expect(() => selectVersionView(mainLog, 0)).toThrow(RangeError)
    expect(() => selectVersionView(mainLog, 4)).toThrow(RangeError)
  })

  it('restores the record with a rewind', () => {
    const rewound = selectVersionView(editsLog, 5)
    expect(rewound.entry.kind).toBe('rewind')
    expect(rewound.record).toEqual(selectVersionView(editsLog, 2).record)
  })
})

describe('threadToMarkdown', () => {
  it('has a section per version, separated by rules', () => {
    const md = threadToMarkdown(editsLog)
    expect(md.startsWith('# Rent or buy a house\n')).toBe(true)
    expect(md.split('\n---\n')).toHaveLength(11)
    expect(md).toContain('*You edited the frame.*')
    expect(md).toContain('*You accepted the proposed frame change.*')
    expect(md).toContain('*You restored v2.*')
    expect(md).toContain('**You:** Help me decide between renting a house or buying a house?')
  })
})

describe('formatComputed', () => {
  it('keeps one decimal at most for percents', () => {
    expect(formatComputed(21.2135, '%')).toBe('21.2%')
    expect(formatComputed(35, '%')).toBe('35%')
    expect(formatComputed(8.65, '% a year')).toBe('8.7% a year')
  })

  it('leaves other units to formatValue', () => {
    expect(formatComputed(76368.4445, 'INR/month')).toBe('76,368.4445 INR/month')
    expect(formatComputed(null, '%')).toBe('Unknown')
  })
})
