// Unauthenticated endpoints: event page, registration, tickets, certificates, assets, QR images.

import { Hono } from 'hono';
import { registrationState } from '@shared/settings';
import type { PublicCertificate, PublicEvent, PublicTicket, RegisterRequest } from '@shared/types';
import { opt } from '../env';
import { isCode } from '../lib/crypto';
import { findDuplicate, insertGuest, validateGuest } from '../lib/guests';
import { baseUrl, HttpError, readJson, type AppEnv, type Ctx } from '../lib/http';
import { enqueue, processOutbox } from '../lib/outbox';
import { qrPng, qrSvg } from '../lib/qr';
import { getSettings } from '../lib/settings';
import { tooManyRequests, verifyTurnstile } from '../lib/turnstile';

export const publicRoutes = new Hono<AppEnv>();

const logoUrl = (version: string) => (version ? `/api/public/assets/logo?v=${version}` : null);

async function guestCount(c: Ctx): Promise<number> {
  const row = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM guests').first<{ n: number }>();
  return row?.n ?? 0;
}

publicRoutes.get('/event', async c => {
  const s = await getSettings(c.env.DB);
  const count = s.registration.capacity > 0 ? await guestCount(c) : 0;
  const body: PublicEvent = {
    configured: Boolean(s.event.name),
    locale: s.branding.locale,
    primaryColor: s.branding.primaryColor,
    logoUrl: logoUrl(s.branding.logoVersion),
    event: s.event,
    registration: {
      state: registrationState(s, count),
      // Never reveal which fields are encrypted, only what to ask.
      fields: s.registration.fields.map(({ sensitive: _s, showToStaff: _v, ...f }) => f),
      dedupBy: s.registration.dedupBy,
      successMessage: s.registration.successMessage,
      consentText: s.registration.consentText,
    },
    turnstileSiteKey: (opt(c.env.TURNSTILE_SECRET_KEY) && opt(c.env.TURNSTILE_SITE_KEY)) || null,
  };
  c.header('cache-control', 'no-store');
  return c.json(body);
});

publicRoutes.post('/register', async c => {
  const ip = c.req.header('cf-connecting-ip') ?? null;
  if (tooManyRequests(`register:${ip ?? 'local'}`, 10, 60_000)) {
    throw new HttpError(429, 'Too many registrations from this network, try again in a minute', 'rate_limited');
  }
  const body = await readJson<RegisterRequest>(c);
  const settings = await getSettings(c.env.DB);
  const state = registrationState(settings, settings.registration.capacity > 0 ? await guestCount(c) : 0);
  if (state !== 'open') throw new HttpError(409, 'Registration is not open', `registration_${state}`);

  const turnstileSecret = opt(c.env.TURNSTILE_SECRET_KEY);
  if (turnstileSecret && opt(c.env.TURNSTILE_SITE_KEY)) {
    if (!(await verifyTurnstile(turnstileSecret, body.turnstileToken, ip))) {
      throw new HttpError(400, 'Please complete the security check', 'captcha_failed');
    }
  }

  const { value, errors } = validateGuest(settings, body);
  if (Object.keys(errors).length) return c.json({ error: 'Please check the highlighted fields', code: 'validation', fields: errors }, 422);

  const base = baseUrl(c);
  const existing = await findDuplicate(c.env, settings, value);
  if (existing) {
    // Never overwrite someone's registration from the public form. If their
    // ticket was already sent, send it again (to the stored address) at most
    // every 10 minutes, and answer exactly like a new registration so the form
    // doesn't reveal who is registered.
    const lastSent = existing.ticket_sent_at ? Date.parse(existing.ticket_sent_at) : 0;
    if (existing.ticket_status === 'sent' && Date.now() - lastSent > 10 * 60_000) {
      await enqueue(c.env, 'ticket', { ids: [existing.id] }, base, null);
      c.executionCtx.waitUntil(processOutbox(c.env));
    }
    return c.json({ ok: true });
  }

  const result = await insertGuest(c.env, settings, value, { source: 'form', baseUrl: base });
  if (result.queued) c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json({ ok: true }, 201);
});

publicRoutes.get('/tickets/:code', async c => {
  const code = c.req.param('code').toUpperCase();
  if (!isCode(code)) throw new HttpError(404, 'Ticket not found', 'not_found');
  const [guest, s] = await Promise.all([
    c.env.DB.prepare('SELECT first_name, last_name, code, checked_in_at FROM guests WHERE code = ?')
      .bind(code)
      .first<{ first_name: string; last_name: string; code: string; checked_in_at: string | null }>(),
    getSettings(c.env.DB),
  ]);
  if (!guest) {
    const revoked = await c.env.DB.prepare('SELECT 1 FROM revoked_codes WHERE code = ?').bind(code).first();
    throw new HttpError(revoked ? 410 : 404, revoked ? 'This ticket was replaced by a newer one' : 'Ticket not found', revoked ? 'revoked' : 'not_found');
  }
  const e = s.event;
  const body: PublicTicket = {
    firstName: guest.first_name,
    lastName: guest.last_name,
    code: guest.code,
    checkedInAt: guest.checked_in_at,
    event: {
      name: e.name,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      timezone: e.timezone,
      venueName: e.venueName,
      venueAddress: e.venueAddress,
      mapUrl: e.mapUrl,
    },
    locale: s.branding.locale,
    primaryColor: s.branding.primaryColor,
    logoUrl: logoUrl(s.branding.logoVersion),
  };
  c.header('cache-control', 'no-store');
  c.header('x-robots-tag', 'noindex');
  return c.json(body);
});

publicRoutes.get('/certificates/:id', async c => {
  const id = c.req.param('id').toUpperCase();
  if (!isCode(id)) throw new HttpError(404, 'Certificate not found', 'not_found');
  const [cert, s] = await Promise.all([
    c.env.DB.prepare('SELECT id, full_name, created_at FROM certificates WHERE id = ?')
      .bind(id)
      .first<{ id: string; full_name: string; created_at: string }>(),
    getSettings(c.env.DB),
  ]);
  if (!cert) throw new HttpError(404, 'Certificate not found', 'not_found');
  const t = s.certificates;
  const body: PublicCertificate = {
    id: cert.id,
    fullName: cert.full_name,
    issuedAt: cert.created_at,
    eventName: s.event.name,
    eventDate: s.event.startsAt,
    timezone: s.event.timezone,
    organizer: s.event.organizer,
    locale: s.branding.locale,
    primaryColor: s.branding.primaryColor,
    template: {
      imageUrl: t.templateVersion ? `/api/public/assets/certificate?v=${t.templateVersion}` : null,
      nameX: t.nameX,
      nameY: t.nameY,
      nameSize: t.nameSize,
      nameColor: t.nameColor,
      font: t.font,
      title: t.title,
    },
  };
  c.header('x-robots-tag', 'noindex');
  return c.json(body);
});

publicRoutes.get('/assets/:key', async c => {
  const key = c.req.param('key');
  if (key !== 'logo' && key !== 'certificate') throw new HttpError(404, 'Not found');
  const cache = caches.default;
  const cached = await cache.match(c.req.raw);
  if (cached) return cached;

  const row = await c.env.DB.prepare('SELECT content_type, data, etag FROM assets WHERE key = ?')
    .bind(key)
    .first<{ content_type: string; data: ArrayBuffer | number[]; etag: string }>();
  if (!row) throw new HttpError(404, 'Not found');
  if (c.req.header('if-none-match') === row.etag) return c.body(null, 304);
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  const res = new Response(bytes, {
    headers: {
      'content-type': row.content_type,
      etag: row.etag,
      // Versioned URLs (?v=…) never change; unversioned ones revalidate.
      'cache-control': c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
    },
  });
  c.executionCtx.waitUntil(cache.put(c.req.raw, res.clone()));
  return res;
});

/** QR images for tickets: /api/qr/<code>.png (emails) or .svg (web). */
export async function qrHandler(c: Ctx) {
  const [code, ext] = c.req.param('file')!.split('.');
  if (!code || !isCode(code.toUpperCase()) || (ext !== 'png' && ext !== 'svg')) throw new HttpError(404, 'Not found');
  const content = `${baseUrl(c)}/t/${code.toUpperCase()}`;
  const headers = { 'cache-control': 'public, max-age=31536000, immutable', 'x-robots-tag': 'noindex' };
  if (ext === 'svg') return c.body(qrSvg(content), 200, { ...headers, 'content-type': 'image/svg+xml' });

  const cache = caches.default;
  const cached = await cache.match(c.req.raw);
  if (cached) return cached;
  const res = new Response(await qrPng(content), { headers: { ...headers, 'content-type': 'image/png' } });
  c.executionCtx.waitUntil(cache.put(c.req.raw, res.clone()));
  return res;
}
