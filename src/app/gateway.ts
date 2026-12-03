import { createGateway } from '@/api/client'
import { createTurnstile } from '@/api/turnstile'
import type { PublicConfig } from '@/core/schema'

// The app's connection to /api. Config is fetched once, when first needed.

let config: Promise<PublicConfig> | null = null

export const gateway = createGateway({
  getTurnstileToken: createTurnstile(async () => {
    config ??= gateway.config().catch((error: unknown) => {
      config = null
      throw error
    })
    return (await config).turnstile_site_key
  }),
})
