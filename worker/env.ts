// Worker bindings. Secrets are optional at the type level because self-hosters
// enable features (Google sign-in, Turnstile, webhooks) only when they need them.

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Cloudflare Email Service binding (Workers Paid plan). */
  EMAIL?: SendEmail;

  // Required secret
  APP_SECRET: string;

  // Optional secrets
  EMAIL_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  WEBHOOK_SECRET?: string;

  // Vars
  OWNER_EMAILS?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  APP_URL?: string;
  EMAIL_BATCH_SIZE?: string;
  EMAIL_DAILY_LIMIT?: string;
  /** Local development only: enables passwordless "dev login" on localhost. */
  DEV_LOGIN?: string;
}

/**
 * Reads an optional setting. Empty values and placeholders such as "none" or "-"
 * count as unset, because some deploy forms don't accept an empty field.
 */
export function opt(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v && !/^(none|-|off|disabled|n\/a)$/i.test(v) ? v : undefined;
}
