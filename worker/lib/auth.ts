// Cookie sessions stored in D1. Roles are re-read on every request, so approving
// or demoting someone takes effect immediately (no stale JWT claims).

import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Role, SessionUser, UserStatus } from '@shared/types';
import type { Env } from '../env';
import { randomToken, sha256 } from './crypto';
import { HttpError, nowIso, type AppEnv, type Ctx } from './http';

const COOKIE = 'guestle_session';
const SESSION_DAYS = 14;
const RANK: Record<Role, number> = { staff: 1, admin: 2, owner: 3 };

export function ownerEmails(env: Env): string[] {
  return (env.OWNER_EMAILS ?? '')
    .split(/[,\s]+/)
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
}

export function hasRole(user: SessionUser, min: Role): boolean {
  return user.status === 'approved' && RANK[user.role] >= RANK[min];
}

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  role: Role;
  status: UserStatus;
  last_seen_at: string | null;
}

const toSessionUser = (r: UserRow): SessionUser => ({
  id: r.id,
  email: r.email,
  name: r.name,
  avatarUrl: r.avatar_url,
  role: r.role,
  status: r.status,
});

export async function currentUser(c: Ctx): Promise<SessionUser | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.role, u.status, u.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(await sha256(token), nowIso())
    .first<UserRow>();
  if (!row) return null;

  // Touch last_seen at most hourly to keep D1 writes low.
  if (!row.last_seen_at || Date.now() - Date.parse(row.last_seen_at) > 3_600_000) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(nowIso(), row.id).run(),
    );
  }
  return toSessionUser(row);
}

/** Middleware: requires an approved account with at least `min` role. */
export function requireRole(min: Role): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = await currentUser(c);
    if (!user) throw new HttpError(401, 'Sign in required', 'unauthenticated');
    if (!hasRole(user, min)) throw new HttpError(403, 'You do not have access to this', 'forbidden');
    c.set('user', user);
    await next();
  };
}

export async function startSession(c: Ctx, userId: string): Promise<void> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').bind(
      await sha256(token),
      userId,
      expires.toISOString(),
    ),
    // Opportunistic cleanup of expired sessions.
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    expires,
  });
}

export async function endSession(c: Ctx): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: '/' });
}

/**
 * Creates or updates the account for a verified email. Addresses in OWNER_EMAILS
 * are always (re)promoted to approved owners; everyone else starts as pending staff.
 */
export async function upsertUser(
  env: Env,
  profile: { email: string; name?: string | null; avatarUrl?: string | null },
): Promise<SessionUser> {
  const email = profile.email.trim().toLowerCase();
  const isOwner = ownerEmails(env).includes(email);
  const existing = await env.DB.prepare(
    'SELECT id, email, name, avatar_url, role, status, last_seen_at FROM users WHERE email = ?',
  )
    .bind(email)
    .first<UserRow>();

  if (!existing) {
    const row: UserRow = {
      id: crypto.randomUUID(),
      email,
      name: profile.name ?? null,
      avatar_url: profile.avatarUrl ?? null,
      role: isOwner ? 'owner' : 'staff',
      status: isOwner ? 'approved' : 'pending',
      last_seen_at: nowIso(),
    };
    await env.DB.prepare(
      'INSERT INTO users (id, email, name, avatar_url, role, status, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(row.id, row.email, row.name, row.avatar_url, row.role, row.status, row.last_seen_at)
      .run();
    return toSessionUser(row);
  }

  const next: UserRow = {
    ...existing,
    name: profile.name || existing.name,
    avatar_url: profile.avatarUrl || existing.avatar_url,
    role: isOwner ? 'owner' : existing.role,
    status: isOwner ? 'approved' : existing.status,
  };
  await env.DB.prepare('UPDATE users SET name = ?, avatar_url = ?, role = ?, status = ?, last_seen_at = ? WHERE id = ?')
    .bind(next.name, next.avatar_url, next.role, next.status, nowIso(), next.id)
    .run();
  return toSessionUser(next);
}

export function devLoginEnabled(c: Ctx): boolean {
  const host = new URL(c.req.url).hostname;
  return c.env.DEV_LOGIN === 'true' && (host === 'localhost' || host === '127.0.0.1');
}
