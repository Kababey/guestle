import { Hono } from 'hono';
import type { Certificate, EmailOverview, OutboxItem, Page, Role, Stats, TeamMember, UserStatus } from '@shared/types';
import { certificateEmail, loginEmail, testEmail, ticketEmail } from '../emails/templates';
import { ownerEmails, requireRole } from '../lib/auth';
import { randomCode, sha256 } from '../lib/crypto';
import { emailConfigProblem, emailProvider, sendEmail } from '../lib/email';
import { baseUrl, EMAIL_RE, HttpError, intParam, nowIso, readJson, str, type AppEnv } from '../lib/http';
import { dailyLimit, enqueue, processOutbox, retryFailed, sentToday } from '../lib/outbox';
import { getSettings, patchSettings, saveSettings } from '../lib/settings';

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use('*', requireRole('admin'));

// ── Settings ──────────────────────────────────────────────────────────────────

adminRoutes.get('/settings', async c => c.json(await getSettings(c.env.DB)));

adminRoutes.put('/settings', async c => {
  const body = await readJson<unknown>(c);
  const current = await getSettings(c.env.DB);
  // Upload versions are managed by the asset endpoints, never by the form.
  const next = body as typeof current;
  next.branding = { ...next.branding, logoVersion: current.branding.logoVersion };
  next.certificates = { ...next.certificates, templateVersion: current.certificates.templateVersion };
  return c.json(await saveSettings(c.env.DB, next));
});

// ── Uploads (logo, certificate background) stored in D1 ───────────────────────

const MAX_ASSET_BYTES = 1_900_000; // D1 rows hold up to 2 MB
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

adminRoutes.put('/assets/:key', async c => {
  const key = c.req.param('key');
  if (key !== 'logo' && key !== 'certificate') throw new HttpError(404, 'Unknown asset');
  const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim();
  if (!IMAGE_TYPES.includes(type) || (key === 'certificate' && type === 'image/svg+xml')) {
    throw new HttpError(415, 'Upload a PNG, JPEG or WebP image', 'unsupported_type');
  }
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data.length === 0) throw new HttpError(400, 'Empty file', 'empty');
  if (data.length > MAX_ASSET_BYTES) throw new HttpError(413, 'Images must be smaller than 1.9 MB', 'too_large');
  const etag = `"${(await sha256(String(data.length) + type + Date.now())).slice(0, 16)}"`;
  await c.env.DB.prepare(
    `INSERT INTO assets (key, content_type, data, etag, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET content_type = excluded.content_type, data = excluded.data, etag = excluded.etag, updated_at = excluded.updated_at`,
  )
    .bind(key, type, data, etag, nowIso())
    .run();
  const version = Date.now().toString(36);
  const settings = await patchSettings(c.env.DB, s => {
    if (key === 'logo') s.branding.logoVersion = version;
    else s.certificates.templateVersion = version;
  });
  return c.json(settings);
});

adminRoutes.delete('/assets/:key', async c => {
  const key = c.req.param('key');
  await c.env.DB.prepare('DELETE FROM assets WHERE key = ?').bind(key).run();
  return c.json(
    await patchSettings(c.env.DB, s => {
      if (key === 'logo') s.branding.logoVersion = '';
      else if (key === 'certificate') s.certificates.templateVersion = '';
    }),
  );
});

// ── Dashboard stats ───────────────────────────────────────────────────────────
// One grouped pass over guests plus indexed lookups; cached briefly per isolate
// to keep D1 row reads low while the dashboard auto-refreshes.

let statsCache: { at: number; value: Stats } | null = null;

adminRoutes.get('/stats', async c => {
  if (statsCache && Date.now() - statsCache.at < 15_000) return c.json(statsCache.value);
  const db = c.env.DB;
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const [byDay, certs, staff, outbox, timeline, recent] = await db.batch([
    db.prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n,
              SUM(checked_in_at IS NOT NULL) AS checked_in,
              SUM(ticket_status = 'pending') AS pending, SUM(ticket_status = 'queued') AS queued,
              SUM(ticket_status = 'sent') AS sent, SUM(ticket_status = 'failed') AS failed
         FROM guests GROUP BY day ORDER BY day`,
    ),
    db.prepare('SELECT status, COUNT(*) AS n FROM certificates GROUP BY status'),
    db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'"),
    db.prepare(
      `SELECT SUM(status IN ('queued', 'sending')) AS queued, SUM(status = 'failed') AS failed,
              SUM(status = 'sent' AND sent_at >= ?) AS sent_today
         FROM outbox WHERE status != 'sent' OR sent_at >= ?`,
    ).bind(midnight.toISOString(), midnight.toISOString()),
    db.prepare(
      `SELECT substr(created_at, 1, 14) || printf('%02d', (CAST(substr(created_at, 15, 2) AS INTEGER) / 15) * 15) || ':00Z' AS at,
              COUNT(*) AS n
         FROM checkins WHERE action = 'checked_in' AND created_at >= ? GROUP BY at ORDER BY at`,
    ).bind(since),
    db.prepare(
      `SELECT c.guest_id, c.action, c.created_at, g.first_name, g.last_name, u.name AS by_name, u.email AS by_email
         FROM checkins c LEFT JOIN guests g ON g.id = c.guest_id LEFT JOIN users u ON u.id = c.user_id
        ORDER BY c.id DESC LIMIT 8`,
    ),
  ]);

  type DayRow = { day: string; n: number; checked_in: number; pending: number; queued: number; sent: number; failed: number };
  const days = byDay!.results as DayRow[];
  const sum = (k: keyof Omit<DayRow, 'day'>) => days.reduce((acc, d) => acc + (d[k] ?? 0), 0);
  const certCounts = { pending: 0, queued: 0, sent: 0, failed: 0, total: 0 };
  for (const r of certs!.results as { status: keyof typeof certCounts; n: number }[]) {
    certCounts[r.status] = r.n;
    certCounts.total += r.n;
  }
  const ob = (outbox!.results[0] ?? {}) as { queued: number | null; failed: number | null; sent_today: number | null };

  const value: Stats = {
    guests: sum('n'),
    checkedIn: sum('checked_in'),
    tickets: { pending: sum('pending'), queued: sum('queued'), sent: sum('sent'), failed: sum('failed') },
    certificates: certCounts,
    pendingStaff: (staff!.results[0] as { n: number } | undefined)?.n ?? 0,
    outbox: { queued: ob.queued ?? 0, failed: ob.failed ?? 0, sentToday: ob.sent_today ?? 0 },
    registrationsByDay: days.slice(-30).map(d => ({ day: d.day, count: d.n })),
    checkinsByInterval: (timeline!.results as { at: string; n: number }[]).map(r => ({ at: r.at, count: r.n })),
    recentCheckins: (
      recent!.results as {
        guest_id: string | null;
        action: string;
        created_at: string;
        first_name: string | null;
        last_name: string | null;
        by_name: string | null;
        by_email: string | null;
      }[]
    ).map(r => ({
      guestId: r.guest_id,
      name: [r.first_name, r.last_name].filter(Boolean).join(' '),
      at: r.created_at,
      by: r.by_name ?? r.by_email,
      action: r.action,
    })),
  };
  statsCache = { at: Date.now(), value };
  return c.json(value);
});

// ── Email outbox ──────────────────────────────────────────────────────────────

adminRoutes.get('/emails', async c => {
  const [counts, recent] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT SUM(status IN ('queued', 'sending')) AS queued, SUM(status = 'failed') AS failed FROM outbox WHERE status != 'sent'"),
    c.env.DB.prepare(
      'SELECT id, kind, to_email, status, attempts, last_error, created_at, sent_at FROM outbox ORDER BY id DESC LIMIT 50',
    ),
  ]);
  const cnt = (counts!.results[0] ?? {}) as { queued: number | null; failed: number | null };
  const body: EmailOverview = {
    provider: emailProvider(c.env),
    from: c.env.EMAIL_FROM ?? '',
    configured: emailConfigProblem(c.env) === null,
    dailyLimit: dailyLimit(c.env),
    sentToday: await sentToday(c.env),
    queued: cnt.queued ?? 0,
    failed: cnt.failed ?? 0,
    recent: (
      recent!.results as {
        id: number;
        kind: OutboxItem['kind'];
        to_email: string;
        status: OutboxItem['status'];
        attempts: number;
        last_error: string | null;
        created_at: string;
        sent_at: string | null;
      }[]
    ).map(r => ({
      id: r.id,
      kind: r.kind,
      toEmail: r.to_email,
      status: r.status,
      attempts: r.attempts,
      lastError: r.last_error,
      createdAt: r.created_at,
      sentAt: r.sent_at,
    })),
  };
  return c.json(body);
});

adminRoutes.post('/emails/process', async c => c.json(await processOutbox(c.env)));

/** Renders an email with sample data so admins can see exactly what guests receive. */
adminRoutes.get('/emails/preview/:kind', async c => {
  const ctx = { settings: await getSettings(c.env.DB), baseUrl: baseUrl(c) };
  const sample = { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.org', code: 'DEM0TKCKET0000000000' };
  const kind = c.req.param('kind');
  const message =
    kind === 'certificate'
      ? certificateEmail(ctx, { id: sample.code, fullName: 'Ada Lovelace', email: sample.email })
      : kind === 'login'
        ? loginEmail(ctx, sample.email, `${ctx.baseUrl}/login?token=preview`)
        : ticketEmail(ctx, sample);
  return c.html(message.html, 200, { 'x-email-subject': encodeURIComponent(message.subject) });
});

adminRoutes.post('/emails/retry', async c => {
  const n = await retryFailed(c.env);
  c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json({ ok: true, queued: n });
});

adminRoutes.post('/emails/test', async c => {
  const problem = emailConfigProblem(c.env);
  if (problem) throw new HttpError(400, problem, 'email_not_configured');
  const settings = await getSettings(c.env.DB);
  const { id } = await sendEmail(c.env, testEmail({ settings, baseUrl: baseUrl(c) }, c.get('user').email));
  return c.json({ ok: true, id, to: c.get('user').email });
});

// ── Team ──────────────────────────────────────────────────────────────────────

adminRoutes.get('/team', async c => {
  const owners = ownerEmails(c.env);
  const rows = await c.env.DB.prepare(
    `SELECT id, email, name, avatar_url, role, status, created_at, last_seen_at FROM users
      ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at DESC`,
  ).all<{ id: string; email: string; name: string | null; avatar_url: string | null; role: Role; status: UserStatus; created_at: string; last_seen_at: string | null }>();
  return c.json(
    rows.results.map(
      (r): TeamMember => ({
        id: r.id,
        email: r.email,
        name: r.name,
        avatarUrl: r.avatar_url,
        role: r.role,
        status: r.status,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        locked: owners.includes(r.email.toLowerCase()),
      }),
    ),
  );
});

adminRoutes.patch('/team/:id', async c => {
  const actor = c.get('user');
  const body = await readJson<{ role?: Role; status?: UserStatus }>(c);
  const target = await c.env.DB.prepare('SELECT id, email, role, status FROM users WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; email: string; role: Role; status: UserStatus }>();
  if (!target) throw new HttpError(404, 'User not found', 'not_found');
  if (target.id === actor.id) throw new HttpError(403, "You can't change your own access", 'self');
  if (ownerEmails(c.env).includes(target.email.toLowerCase())) {
    throw new HttpError(403, 'This account is listed in OWNER_EMAILS', 'locked');
  }
  // Admins manage staff; only owners can create or change admins and owners.
  const touchesPrivileged = target.role !== 'staff' || (body.role && body.role !== 'staff');
  if (touchesPrivileged && actor.role !== 'owner') throw new HttpError(403, 'Only owners can manage admins', 'owner_only');

  const role = body.role && ['owner', 'admin', 'staff'].includes(body.role) ? body.role : target.role;
  const status = body.status && ['pending', 'approved', 'rejected'].includes(body.status) ? body.status : target.status;
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET role = ?, status = ? WHERE id = ?').bind(role, status, target.id),
    // Revoked access ends active sessions immediately.
    ...(status !== 'approved' ? [c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id)] : []),
  ]);
  return c.json({ ok: true });
});

adminRoutes.delete('/team/:id', async c => {
  const actor = c.get('user');
  const target = await c.env.DB.prepare('SELECT id, email, role FROM users WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; email: string; role: Role }>();
  if (!target) throw new HttpError(404, 'User not found', 'not_found');
  if (target.id === actor.id) throw new HttpError(403, "You can't remove yourself", 'self');
  if (ownerEmails(c.env).includes(target.email.toLowerCase())) throw new HttpError(403, 'This account is listed in OWNER_EMAILS', 'locked');
  if (target.role !== 'staff' && actor.role !== 'owner') throw new HttpError(403, 'Only owners can remove admins', 'owner_only');
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(target.id).run();
  return c.json({ ok: true });
});

// ── Certificates ──────────────────────────────────────────────────────────────

adminRoutes.get('/certificates', async c => {
  const page = intParam(c.req.query('page'), 1, 1, 10_000);
  const pageSize = intParam(c.req.query('pageSize'), 50, 1, 100);
  const q = c.req.query('q')?.trim().slice(0, 40) ?? '';
  const status = c.req.query('status') ?? '';
  let where = '1 = 1';
  const binds: string[] = [];
  if (q) {
    where += ' AND (full_name LIKE ? OR email LIKE ?)';
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (['pending', 'queued', 'sent', 'failed'].includes(status)) {
    where += ' AND status = ?';
    binds.push(status);
  }
  const [count, rows] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM certificates WHERE ${where}`).bind(...binds),
    c.env.DB.prepare(
      `SELECT id, guest_id, full_name, email, status, sent_at, created_at FROM certificates WHERE ${where}
        ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).bind(...binds, pageSize, (page - 1) * pageSize),
  ]);
  const body: Page<Certificate> = {
    items: (
      rows!.results as { id: string; guest_id: string | null; full_name: string; email: string; status: Certificate['status']; sent_at: string | null; created_at: string }[]
    ).map(r => ({
      id: r.id,
      guestId: r.guest_id,
      fullName: r.full_name,
      email: r.email,
      status: r.status,
      sentAt: r.sent_at,
      createdAt: r.created_at,
    })),
    total: (count!.results[0] as { n: number } | undefined)?.n ?? 0,
    page,
    pageSize,
  };
  return c.json(body);
});

/** Issues a certificate to every checked-in guest who doesn't have one yet. */
adminRoutes.post('/certificates/issue', async c => {
  const guests = await c.env.DB.prepare(
    `SELECT g.id, g.first_name, g.last_name, g.email FROM guests g
      WHERE g.checked_in_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM certificates c WHERE c.guest_id = g.id)`,
  ).all<{ id: string; first_name: string; last_name: string; email: string }>();
  const userId = c.get('user').id;
  const stmts = guests.results.map(g =>
    c.env.DB.prepare('INSERT OR IGNORE INTO certificates (id, guest_id, full_name, email, created_by) VALUES (?, ?, ?, ?, ?)').bind(
      randomCode(),
      g.id,
      `${g.first_name} ${g.last_name}`.trim(),
      g.email,
      userId,
    ),
  );
  for (let i = 0; i < stmts.length; i += 100) await c.env.DB.batch(stmts.slice(i, i + 100));
  return c.json({ ok: true, issued: stmts.length });
});

/** Issues certificates to people who aren't guests (speakers, volunteers, a CSV list…). */
adminRoutes.post('/certificates', async c => {
  const { people, send } = await readJson<{ people?: { fullName?: string; email?: string }[]; send?: boolean }>(c);
  if (!Array.isArray(people) || people.length === 0) throw new HttpError(400, 'No recipients', 'empty');
  if (people.length > 500) throw new HttpError(400, 'Add at most 500 recipients at a time', 'too_many');
  const userId = c.get('user').id;
  const valid = people
    .map(p => ({ fullName: str(p.fullName, 200), email: str(p.email, 254).toLowerCase() }))
    .filter(p => p.fullName && EMAIL_RE.test(p.email));
  const ids = valid.map(() => randomCode());
  const stmts = valid.map((p, i) =>
    c.env.DB.prepare('INSERT INTO certificates (id, full_name, email, created_by) VALUES (?, ?, ?, ?)').bind(ids[i]!, p.fullName, p.email, userId),
  );
  for (let i = 0; i < stmts.length; i += 100) await c.env.DB.batch(stmts.slice(i, i + 100));
  let queued = 0;
  if (send && ids.length) {
    for (let i = 0; i < ids.length; i += 90) queued += await enqueue(c.env, 'certificate', { ids: ids.slice(i, i + 90) }, baseUrl(c), userId);
    c.executionCtx.waitUntil(processOutbox(c.env));
  }
  return c.json({ ok: true, created: valid.length, skipped: people.length - valid.length, queued });
});

adminRoutes.post('/certificates/send', async c => {
  const { scope, ids } = await readJson<{ scope?: 'pending' | 'failed'; ids?: string[] }>(c);
  const n = ids?.length
    ? await enqueue(c.env, 'certificate', { ids: ids.slice(0, 90) }, baseUrl(c), c.get('user').id)
    : await enqueue(c.env, 'certificate', { status: scope === 'failed' ? ['failed'] : ['pending'] }, baseUrl(c), c.get('user').id);
  c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json({ ok: true, queued: n });
});

adminRoutes.delete('/certificates/:id', async c => {
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM outbox WHERE kind = 'certificate' AND ref_id = ? AND status != 'sent'").bind(c.req.param('id')),
    c.env.DB.prepare('DELETE FROM certificates WHERE id = ?').bind(c.req.param('id')),
  ]);
  return c.json({ ok: true });
});
