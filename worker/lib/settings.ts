import { FIELD_ID_PATTERN, withDefaults, type FieldType, type FormField, type Settings } from '@shared/settings';
import { HttpError, nowIso } from './http';

const KEY = 'app';
const CACHE_MS = 5_000;
let cache: { at: number; value: Settings } | null = null;

/** Settings are read on most requests; a few seconds of per-isolate caching saves D1 reads. */
export async function getSettings(db: D1Database): Promise<Settings> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  const value = withDefaults(row ? safeParse(row.value) : null);
  cache = { at: Date.now(), value };
  return value;
}

export async function saveSettings(db: D1Database, input: unknown): Promise<Settings> {
  const value = sanitizeSettings(input);
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(KEY, JSON.stringify(value), nowIso())
    .run();
  cache = { at: Date.now(), value };
  return value;
}

/** Applies a partial update (e.g. bumping a logo version) without a full form submit. */
export async function patchSettings(db: D1Database, patch: (s: Settings) => void): Promise<Settings> {
  cache = null;
  const current = structuredClone(await getSettings(db));
  patch(current);
  return saveSettings(db, current);
}

function safeParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

// ── Validation ────────────────────────────────────────────────────────────────

const FIELD_TYPES: FieldType[] = ['text', 'email', 'tel', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox'];
const HEX = /^#[0-9a-fA-F]{6}$/;

const s = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const iso = (v: unknown) => {
  const value = s(v, 40);
  return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : '';
};
const url = (v: unknown) => {
  const value = s(v, 500);
  return /^https?:\/\//i.test(value) ? value : '';
};
const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function sanitizeSettings(input: unknown): Settings {
  const d = withDefaults(input);

  const fields: FormField[] = [];
  const seen = new Set(['email', 'first_name', 'last_name']);
  for (const raw of d.registration.fields.slice(0, 40)) {
    const id = s(raw?.id, 40);
    if (!FIELD_ID_PATTERN.test(id) || seen.has(id)) {
      throw new HttpError(400, `Invalid or duplicate field id "${id}"`, 'invalid_field');
    }
    seen.add(id);
    const type = FIELD_TYPES.includes(raw.type) ? raw.type : 'text';
    const options = Array.isArray(raw.options)
      ? raw.options.map(o => s(o, 200)).filter(Boolean).slice(0, 100)
      : [];
    if ((type === 'select' || type === 'radio') && options.length === 0) {
      throw new HttpError(400, `Field "${raw.label}" needs at least one option`, 'invalid_field');
    }
    fields.push({
      id,
      label: s(raw.label, 200) || id,
      type,
      required: raw.required === true,
      ...(options.length ? { options } : {}),
      placeholder: s(raw.placeholder, 200),
      help: s(raw.help, 500),
      sensitive: raw.sensitive === true,
      showToStaff: raw.showToStaff === true && raw.sensitive !== true,
      showWhen: raw.showWhen?.field ? { field: s(raw.showWhen.field, 40), equals: s(raw.showWhen.equals, 200) } : null,
    });
  }
  for (const f of fields) {
    if (f.showWhen && !fields.some(o => o.id === f.showWhen!.field && o.id !== f.id)) f.showWhen = null;
  }
  const dedupBy = d.registration.dedupBy === 'email' || fields.some(f => f.id === d.registration.dedupBy)
    ? d.registration.dedupBy
    : 'email';

  return {
    event: {
      name: s(d.event.name, 150),
      tagline: s(d.event.tagline, 200),
      organizer: s(d.event.organizer, 150),
      description: s(d.event.description, 5000),
      startsAt: iso(d.event.startsAt),
      endsAt: iso(d.event.endsAt),
      timezone: validTimeZone(s(d.event.timezone, 60)) ? s(d.event.timezone, 60) : 'UTC',
      venueName: s(d.event.venueName, 200),
      venueAddress: s(d.event.venueAddress, 500),
      mapUrl: url(d.event.mapUrl),
      agenda: d.event.agenda.slice(0, 60).map(a => ({ time: s(a?.time, 40), title: s(a?.title, 200), detail: s(a?.detail, 1000) })).filter(a => a.title),
      info: d.event.info.slice(0, 20).map(b => ({ title: s(b?.title, 150), body: s(b?.body, 2000) })).filter(b => b.title || b.body),
      links: d.event.links.slice(0, 20).map(l => ({ label: s(l?.label, 80), url: url(l?.url) })).filter(l => l.label && l.url),
      contactEmail: s(d.event.contactEmail, 254),
    },
    branding: {
      primaryColor: HEX.test(d.branding.primaryColor) ? d.branding.primaryColor.toLowerCase() : '#4f46e5',
      locale: d.branding.locale === 'tr' ? 'tr' : 'en',
      logoVersion: s(d.branding.logoVersion, 40),
    },
    registration: {
      open: d.registration.open === true,
      closesAt: iso(d.registration.closesAt),
      capacity: Math.round(clamp(d.registration.capacity, 0, 1_000_000, 0)),
      dedupBy,
      fields,
      successMessage: s(d.registration.successMessage, 2000),
      consentText: s(d.registration.consentText, 2000),
    },
    tickets: {
      autoSend: (['off', 'on', 'scheduled'] as const).includes(d.tickets.autoSend) ? d.tickets.autoSend : 'on',
      autoSendFrom: iso(d.tickets.autoSendFrom),
      emailSubject: s(d.tickets.emailSubject, 200),
      emailIntro: s(d.tickets.emailIntro, 3000),
    },
    certificates: {
      templateVersion: s(d.certificates.templateVersion, 40),
      nameX: clamp(d.certificates.nameX, 0, 1, 0.5),
      nameY: clamp(d.certificates.nameY, 0, 1, 0.5),
      nameSize: clamp(d.certificates.nameSize, 0.01, 0.2, 0.045),
      nameColor: HEX.test(d.certificates.nameColor) ? d.certificates.nameColor : '#111827',
      font: (['serif', 'sans', 'script'] as const).includes(d.certificates.font) ? d.certificates.font : 'serif',
      title: s(d.certificates.title, 120),
      emailSubject: s(d.certificates.emailSubject, 200),
      emailIntro: s(d.certificates.emailIntro, 3000),
    },
    email: {
      fromName: s(d.email.fromName, 100),
      replyTo: s(d.email.replyTo, 254),
    },
  };
}

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
