import { z } from 'zod'

const ModelSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
})

const LimitsSchema = z.strictObject({
  session_daily_calls: z.int().positive(),
  session_daily_aux_calls: z.int().positive(),
  session_daily_usd: z.number().positive(),
  ip_daily_usd: z.number().positive(),
  // The largest share of the day's budget one address may take, so it can never take it all.
  // Keep it above session_daily_usd / global_daily_usd, or one session hits the address cap
  // before its own. Deliberately not enforced here: a config refusal would be a worse outage
  // than a tight cap when the budget is lowered during an incident (docs/10).
  ip_daily_share: z.number().positive().max(1),
  global_daily_usd: z.number().positive(),
  global_monthly_usd: z.number().positive(),
})

const VarsSchema = z
  .object({
    ENVIRONMENT: z.enum(['development', 'staging', 'production']),
    LLM_MODE: z.enum(['live', 'mock']),
    TURNSTILE_SITE_KEY: z.string().min(1, 'is empty'),
    MODEL_ALLOWLIST: z
      .array(ModelSchema)
      .min(1)
      .refine((models) => new Set(models.map((model) => model.id)).size === models.length, {
        message: 'model ids must be unique',
      }),
    LIMITS: LimitsSchema,
    // Offers the Jev turn check (through OpenRouter) in Settings; off where it isn't verified.
    JEV_TURN_CHECK: z.boolean().default(false),
  })
  .refine((vars) => vars.LLM_MODE === 'live' || vars.ENVIRONMENT === 'development', {
    message: 'mock mode is only allowed in development',
    path: ['LLM_MODE'],
  })

// 32 random bytes in base64 is 44 characters; anything much shorter is not a real secret.
const strongSecret = z.string().min(32, 'is shorter than 32 characters')

const SecretsSchema = z.object({
  TURNSTILE_SECRET_KEY: z.string().min(1, 'is not set'),
  SESSION_SECRET: strongSecret,
  SESSION_SECRET_PREVIOUS: strongSecret.optional(),
  IP_HASH_SECRET: strongSecret,
  // Optional here so mock mode and the non-model endpoints work without it; the OpenRouter
  // client answers 503 and raises an alert when a live call has no key.
  OPENROUTER_API_KEY: z.string().min(1).optional(),
})

// Lets `pnpm dev:mock` run with no .dev.vars. Never used outside development, and the
// Turnstile key is Cloudflare's public always-pass test secret.
const DEVELOPMENT_SECRET_DEFAULTS = {
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  SESSION_SECRET: 'development-only-session-signing-value-0001',
  IP_HASH_SECRET: 'development-only-ip-hashing-value-000000001',
}

export type Model = z.infer<typeof ModelSchema>
export type Limits = z.infer<typeof LimitsSchema>
export type Environment = z.infer<typeof VarsSchema>['ENVIRONMENT']

export interface Secrets {
  turnstileSecretKey: string
  sessionSecret: string
  sessionSecretPrevious: string | undefined
  ipHashSecret: string
  openRouterApiKey: string | undefined
}

export interface AppConfig {
  environment: Environment
  llmMode: z.infer<typeof VarsSchema>['LLM_MODE']
  turnstileSiteKey: string
  models: readonly Model[]
  limits: Limits
  jevAvailable: boolean
  secrets: Secrets
}

// Lists only the failing setting names, never values, so it is safe to log.
export class ConfigError extends Error {
  constructor(issues: readonly z.core.$ZodIssue[]) {
    const details = issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    super(`Invalid Worker configuration (${details.join('; ')})`)
    this.name = 'ConfigError'
  }
}

// `.dev.vars` and Wrangler both deliver unset secrets as empty strings.
function withoutEmptyValues(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== ''))
}

export function loadConfig(env: Env): AppConfig {
  const vars = VarsSchema.safeParse(env)
  if (!vars.success) {
    throw new ConfigError(vars.error.issues)
  }

  const providedSecrets = withoutEmptyValues({ ...env })
  const secretSource =
    vars.data.ENVIRONMENT === 'development'
      ? { ...DEVELOPMENT_SECRET_DEFAULTS, ...providedSecrets }
      : providedSecrets
  const secrets = SecretsSchema.safeParse(secretSource)
  if (!secrets.success) {
    throw new ConfigError(secrets.error.issues)
  }

  return {
    environment: vars.data.ENVIRONMENT,
    llmMode: vars.data.LLM_MODE,
    turnstileSiteKey: vars.data.TURNSTILE_SITE_KEY,
    models: vars.data.MODEL_ALLOWLIST,
    limits: vars.data.LIMITS,
    jevAvailable: vars.data.JEV_TURN_CHECK && secrets.data.OPENROUTER_API_KEY !== undefined,
    secrets: {
      turnstileSecretKey: secrets.data.TURNSTILE_SECRET_KEY,
      sessionSecret: secrets.data.SESSION_SECRET,
      sessionSecretPrevious: secrets.data.SESSION_SECRET_PREVIOUS,
      ipHashSecret: secrets.data.IP_HASH_SECRET,
      openRouterApiKey: secrets.data.OPENROUTER_API_KEY,
    },
  }
}
