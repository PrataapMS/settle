import { z } from 'zod'

const ModelSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
})

const LimitsSchema = z.strictObject({
  session_daily_calls: z.int().positive(),
  session_daily_usd: z.number().positive(),
  ip_daily_usd: z.number().positive(),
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
    JEV_API_KEY: z.string().optional(),
  })
  .refine((vars) => vars.LLM_MODE === 'live' || vars.ENVIRONMENT === 'development', {
    message: 'mock mode is only allowed in development',
    path: ['LLM_MODE'],
  })

export type Model = z.infer<typeof ModelSchema>
export type Limits = z.infer<typeof LimitsSchema>

export interface AppConfig {
  environment: z.infer<typeof VarsSchema>['ENVIRONMENT']
  llmMode: z.infer<typeof VarsSchema>['LLM_MODE']
  turnstileSiteKey: string
  models: readonly Model[]
  limits: Limits
  jevAvailable: boolean
}

// Lists only the failing setting names, never values, so it is safe to log.
export class ConfigError extends Error {
  constructor(issues: readonly z.core.$ZodIssue[]) {
    const details = issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    super(`Invalid Worker configuration (${details.join('; ')})`)
    this.name = 'ConfigError'
  }
}

export function loadConfig(env: Env): AppConfig {
  const parsed = VarsSchema.safeParse(env)
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues)
  }
  const vars = parsed.data
  return {
    environment: vars.ENVIRONMENT,
    llmMode: vars.LLM_MODE,
    turnstileSiteKey: vars.TURNSTILE_SITE_KEY,
    models: vars.MODEL_ALLOWLIST,
    limits: vars.LIMITS,
    jevAvailable: Boolean(vars.JEV_API_KEY),
  }
}
