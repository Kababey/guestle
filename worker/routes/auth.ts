import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AuthProviders, SessionResponse } from '@shared/types';
import { opt } from '../env';
import { loginEmail } from '../emails/templates';
import { currentUser, devLoginEnabled, endSession, ownerEmails, startSession, upsertUser } from '../lib/auth';
import { b64url, fromB64url, hmac, hmacVerify, randomToken, sha256 } from '../lib/crypto';
import { emailConfigProblem, emailProvider, sendEmail } from '../lib/email';
import { baseUrl, EMAIL_RE, HttpError, logError, normalizeEmail, nowIso, readJson, type AppEnv, type Ctx } from '../lib/http';
import { getSettings } from '../lib/settings';
import { tooManyRequests } from '../lib/turnstile';

export const authRoutes = new Hono<AppEnv>();

const OAUTH_COOKIE = 'guestle_oauth';
const LINK_TTL_MS = 15 * 60_000;

function providers(c: Ctx): AuthProviders {
  return {
    google: Boolean(opt(c.env.GOOGLE_CLIENT_ID) && opt(c.env.GOOGLE_CLIENT_SECRET)),
    // With the "console" provider links only reach the logs, so offer it in local dev only.
    email: emailConfigProblem(c.env) === null && (emailProvider(c.env) !== 'console' || devLoginEnabled(c)),
    dev: devLoginEnabled(c),
  };
}

/** Only allow same-site relative redirects after sign-in. */
function safeNext(next: string | undefined | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next.slice(0, 300) : '/app';
}

authRoutes.get('/session', async c => {
  const body: SessionResponse = {
    user: await currentUser(c),
    providers: providers(c),
    ownersConfigured: ownerEmails(c.env).length > 0,
  };
  return c.json(body);
});

authRoutes.post('/logout', async c => {
  await endSession(c);
  return c.json({ ok: true });
});

// ── Google OAuth (authorization code flow, fetch-only) ────────────────────────

authRoutes.get('/google/start', async c => {
  if (!providers(c).google) throw new HttpError(404, 'Google sign-in is not configured', 'not_configured');
  const next = safeNext(c.req.query('next'));
  const state = randomToken(16);
  const payload = `${state}.${b64url(new TextEncoder().encode(next))}`;
  setCookie(c, OAUTH_COOKIE, `${payload}.${await hmac(c.env.APP_SECRET, `oauth:${payload}`)}`, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: 600,
  });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: opt(c.env.GOOGLE_CLIENT_ID)!,
    redirect_uri: `${baseUrl(c)}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  }).toString();
  return c.redirect(url.toString());
});

authRoutes.get('/google/callback', async c => {
  const fail = (reason: string) => c.redirect(`/login?error=${reason}`);
  const cookie = getCookie(c, OAUTH_COOKIE) ?? '';
  deleteCookie(c, OAUTH_COOKIE, { path: '/api/auth' });
  const [state, nextB64, sig] = cookie.split('.');
  if (!state || !nextB64 || !sig || state !== c.req.query('state')) return fail('oauth_state');
  if (!(await hmacVerify(c.env.APP_SECRET, `oauth:${state}.${nextB64}`, sig))) return fail('oauth_state');
  const code = c.req.query('code');
  if (!code) return fail('oauth_cancelled');

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${baseUrl(c)}/api/auth/google/callback`,
        client_id: opt(c.env.GOOGLE_CLIENT_ID)!,
        client_secret: opt(c.env.GOOGLE_CLIENT_SECRET)!,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange ${tokenRes.status}: ${await tokenRes.text()}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: `Bearer ${access_token}` },
    });
    if (!infoRes.ok) throw new Error(`userinfo ${infoRes.status}`);
    const info = (await infoRes.json()) as { email?: string; email_verified?: boolean; name?: string; picture?: string };
    if (!info.email || info.email_verified !== true) return fail('email_unverified');

    const user = await upsertUser(c.env, { email: info.email, name: info.name ?? null, avatarUrl: info.picture ?? null });
    await startSession(c, user.id);
    return c.redirect(safeNext(new TextDecoder().decode(fromB64url(nextB64))));
  } catch (err) {
    logError('google_oauth_failed', err);
    return fail('oauth_failed');
  }
});

// ── Email sign-in links ───────────────────────────────────────────────────────

authRoutes.post('/email', async c => {
  const body = await readJson<{ email?: string; next?: string }>(c);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address', 'invalid_email');
  if (!providers(c).email) throw new HttpError(400, 'Email sign-in is not configured', 'not_configured');
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  if (tooManyRequests(`login:${ip}`, 5, 60_000)) throw new HttpError(429, 'Too many attempts, try again in a minute', 'rate_limited');

  // At most one link per address per minute.
  const recent = await c.env.DB.prepare('SELECT 1 FROM login_links WHERE email = ? AND created_at > ? LIMIT 1')
    .bind(email, new Date(Date.now() - 60_000).toISOString())
    .first();
  if (recent) return c.json({ ok: true });

  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO login_links (id, email, expires_at) VALUES (?, ?, ?)').bind(
      await sha256(token),
      email,
      new Date(Date.now() + LINK_TTL_MS).toISOString(),
    ),
    c.env.DB.prepare('DELETE FROM login_links WHERE expires_at < ?').bind(nowIso()),
  ]);
  // The link opens the web app, which POSTs the token back. Email security
  // scanners that pre-fetch links therefore can't burn it.
  const link = `${baseUrl(c)}/login?token=${token}&next=${encodeURIComponent(safeNext(body.next))}`;
  const settings = await getSettings(c.env.DB);
  await sendEmail(c.env, loginEmail({ settings, baseUrl: baseUrl(c) }, email, link));
  return c.json({ ok: true });
});

authRoutes.post('/email/verify', async c => {
  const { token } = await readJson<{ token?: string }>(c);
  if (!token) throw new HttpError(400, 'Missing token', 'invalid_link');
  const now = nowIso();
  const row = await c.env.DB.prepare(
    'UPDATE login_links SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ? RETURNING email',
  )
    .bind(now, await sha256(token), now)
    .first<{ email: string }>();
  if (!row) throw new HttpError(400, 'This sign-in link is invalid or has expired', 'invalid_link');
  const user = await upsertUser(c.env, { email: row.email });
  await startSession(c, user.id);
  return c.json({ ok: true, user });
});

// ── Local development only ────────────────────────────────────────────────────

authRoutes.post('/dev', async c => {
  if (!devLoginEnabled(c)) throw new HttpError(404, 'Not found');
  const { email, name } = await readJson<{ email?: string; name?: string }>(c);
  const address = normalizeEmail(email);
  if (!EMAIL_RE.test(address)) throw new HttpError(400, 'Enter a valid email address', 'invalid_email');
  const user = await upsertUser(c.env, { email: address, name: name || address.split('@')[0] });
  await startSession(c, user.id);
  return c.json({ ok: true, user });
});
