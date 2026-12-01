import { describe, expect, it } from 'vitest'
import { ruleRouter } from './rule-router'

describe('ruleRouter', () => {
  it.each(['transparency', 'assumptions', 'clearance', 'changes', 'state'])(
    'routes /%s to a templated meta answer',
    (command) => {
      expect(ruleRouter(`/${command}`)).toEqual({
        kind: 'meta',
        command,
        route: { route: 'meta', confidence: 0.99, source: 'rule' },
      })
    },
  )

  it.each([
    ['/rewind v2', 2],
    ['/rewind 3', 3],
    ['  /REWIND V12 ', 12],
  ])('reads %j as a rewind to v%i', (text, toV) => {
    expect(ruleRouter(text)).toEqual({ kind: 'rewind', toV })
  })

  it.each(['/rewind', '/rewind latest', '/rewind v2 now', '/transparency please', '/unknown'])(
    'leaves %j to the model router',
    (text) => {
      expect(ruleRouter(text)).toBeNull()
    },
  )
})
