import { z } from 'zod'

// Zod probes for `new Function` to speed up parsing; the CSP's Trusted Types block that probe and
// report it as a violation. Imported first by main.tsx, before any schema parses.
z.config({ jitless: true })
