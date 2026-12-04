import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { SessionUser } from '@shared/types';
import { opt, type Env } from '../env';

export type AppEnv = { Bindings: Env; Variables: { user: SessionUser } };
export type Ctx = Context<AppEnv>;

/** Thrown from handlers; turned into `{ error, code }` JSON by the app error handler. */
export class HttpError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const nowIso = () => new Date().toISOString();

/** Public base URL used in emails and QR codes. */
export function baseUrl(c: Ctx): string {
  return (opt(c.env.APP_URL) ?? new URL(c.req.url).origin).replace(/\/+$/, '');
}

export async function readJson<T>(c: Ctx): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new HttpError(400, 'Request body must be JSON', 'bad_json');
  }
}

export function str(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value: unknown): string {
  return str(value, 254).toLowerCase();
}

export function intParam(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function log(event: string, data: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, ...data }));
}

export function logError(event: string, err: unknown, data: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ event, error: err instanceof Error ? err.message : String(err), ...data }));
}
