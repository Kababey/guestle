// Guestle Worker: one Worker serves the JSON API under /api/*; everything else
// is the React app, served as static assets (free on every plan).

import { Hono } from 'hono';
import type { Env } from './env';
import { HttpError, logError, type AppEnv } from './lib/http';
import { processOutbox } from './lib/outbox';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { checkinRoutes, guestRoutes } from './routes/guests';
import { publicRoutes, qrHandler } from './routes/public';
import { webhookRoutes } from './routes/webhooks';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  // CSRF defence in depth (session cookies are already SameSite=Lax): browsers
  // always send Origin on cross-site writes, so reject mismatches. Webhooks come
  // from servers and authenticate with a bearer token instead.
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !c.req.path.startsWith('/api/webhooks/')) {
    const origin = c.req.header('origin');
    if (origin && origin !== new URL(c.req.url).origin) throw new HttpError(403, 'Cross-site request blocked', 'csrf');
  }
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'strict-origin-when-cross-origin');
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});

app.get('/health', c => c.json({ ok: true }));
app.route('/auth', authRoutes);
app.route('/public', publicRoutes);
app.get('/qr/:file', qrHandler);
app.route('/webhooks', webhookRoutes);
app.route('/checkin', checkinRoutes);
app.route('/guests', guestRoutes);
app.route('/admin', adminRoutes);

app.notFound(c => c.json({ error: 'Not found', code: 'not_found' }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, err.status);
  logError('unhandled_error', err, { path: c.req.path, method: c.req.method });
  const message = String((err as Error)?.message ?? '');
  if (message.includes('no such table')) {
    return c.json({ error: 'Database is not initialised. Run the D1 migrations.', code: 'no_schema' }, 500);
  }
  return c.json({ error: 'Something went wrong', code: 'internal' }, 500);
});

export default {
  fetch: app.fetch,
  // Every minute: deliver one batch of queued emails.
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(processOutbox(env).catch(err => logError('cron_outbox_failed', err)));
  },
} satisfies ExportedHandler<Env>;
