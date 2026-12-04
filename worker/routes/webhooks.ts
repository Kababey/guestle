// POST /api/webhooks/registrations
// Lets external forms (Google Forms via Apps Script, Tally, Typeform, Zapier…)
// push registrations. Send a flat JSON object; keys are matched against each
// field's id or label (case-insensitive), so Google Forms question titles work
// as-is. Authenticate with `Authorization: Bearer <WEBHOOK_SECRET>`.

import { Hono } from 'hono';
import { opt } from '../env';
import { timingSafeEqual } from '../lib/crypto';
import { encryptAnswers, findDuplicate, foldText, insertGuest, searchText, validateGuest } from '../lib/guests';
import { baseUrl, HttpError, log, nowIso, readJson, type AppEnv } from '../lib/http';
import { processOutbox } from '../lib/outbox';
import { getSettings } from '../lib/settings';

export const webhookRoutes = new Hono<AppEnv>();

const EMAIL_KEYS = ['email', 'e-mail', 'email address', 'e-mail address', 'e-posta', 'e-posta adresi', 'eposta'];
const FIRST_KEYS = ['first name', 'firstname', 'first_name', 'given name', 'ad', 'adı', 'adiniz', 'adınız'];
const LAST_KEYS = ['last name', 'lastname', 'last_name', 'surname', 'family name', 'soyad', 'soyadı', 'soyadınız'];
const FULL_KEYS = ['name', 'full name', 'fullname', 'full_name', 'ad soyad', 'adı soyadı', 'isim soyisim', 'ad soyadı', 'isim'];

const norm = (k: string) => foldText(k).replace(/[?:*]/g, '').trim();

webhookRoutes.post('/registrations', async c => {
  const secret = opt(c.env.WEBHOOK_SECRET);
  const auth = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? c.req.header('x-webhook-token') ?? '';
  if (!secret) throw new HttpError(404, 'Webhook is not enabled. Set the WEBHOOK_SECRET secret.', 'not_configured');
  if (!timingSafeEqual(auth, secret)) throw new HttpError(401, 'Invalid webhook token', 'unauthorized');

  const raw = await readJson<Record<string, unknown>>(c);
  const settings = await getSettings(c.env.DB);

  const byKey = new Map<string, string>();
  for (const [k, v] of Object.entries(raw)) {
    const value = Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
    byKey.set(norm(k), value);
  }
  const pick = (keys: string[]) => keys.map(k => byKey.get(norm(k))).find(v => v && v.trim()) ?? '';

  let firstName = pick(FIRST_KEYS);
  let lastName = pick(LAST_KEYS);
  if (!firstName) {
    const parts = pick(FULL_KEYS).trim().split(/\s+/).filter(Boolean);
    lastName = parts.length > 1 ? parts.pop()! : '';
    firstName = parts.join(' ');
  }
  const answers: Record<string, string> = {};
  const matched = new Set<string>();
  for (const field of settings.registration.fields) {
    for (const key of [field.id, field.label]) {
      const v = byKey.get(norm(key));
      if (v !== undefined) {
        answers[field.id] = v;
        matched.add(norm(key));
        break;
      }
    }
  }

  // Trusted source: don't reject on unknown select options or missing optional data.
  const { value, errors } = validateGuest(settings, { firstName, lastName, email: pick(EMAIL_KEYS), answers }, { strict: false });
  if (Object.keys(errors).length) return c.json({ error: 'Missing or invalid fields', code: 'validation', fields: errors }, 422);

  const existing = await findDuplicate(c.env, settings, value);
  if (existing) {
    // Same person submitted again: update their details, keep their ticket.
    const enc = await encryptAnswers(c.env, settings, value.answers);
    await c.env.DB.prepare(
      'UPDATE guests SET first_name = ?, last_name = ?, email = ?, answers = ?, search = ?, updated_at = ? WHERE id = ?',
    )
      .bind(value.firstName, value.lastName, value.email, JSON.stringify(enc), searchText({ ...value, code: existing.code }), nowIso(), existing.id)
      .run();
    log('webhook_updated', { guest_id: existing.id });
    return c.json({ ok: true, guestId: existing.id, duplicate: true });
  }

  const result = await insertGuest(c.env, settings, value, { source: 'webhook', baseUrl: baseUrl(c) });
  if (result.queued) c.executionCtx.waitUntil(processOutbox(c.env));
  const ignored = [...byKey.keys()].filter(
    k => !matched.has(k) && ![...EMAIL_KEYS, ...FIRST_KEYS, ...LAST_KEYS, ...FULL_KEYS].map(norm).includes(k),
  );
  log('webhook_created', { guest_id: result.id, ignored: ignored.length });
  return c.json({ ok: true, guestId: result.id, duplicate: !result.created, ignoredKeys: ignored }, result.created ? 201 : 200);
});
