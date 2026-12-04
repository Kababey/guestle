import { isFieldVisible, ticketsAutoSendActive, type Settings } from '@shared/settings';
import type { Guest, GuestSource, TicketStatus } from '@shared/types';
import type { Env } from '../env';
import { decrypt, encrypt, hmac, isEncrypted, randomCode } from './crypto';
import { EMAIL_RE, nowIso } from './http';

export interface GuestRow {
  id: string;
  code: string;
  first_name: string;
  last_name: string;
  email: string;
  answers: string;
  source: GuestSource;
  checked_in_at: string | null;
  checked_in_by: string | null;
  checked_in_by_name?: string | null;
  ticket_status: TicketStatus;
  ticket_sent_at: string | null;
  created_at: string;
}

export const GUEST_COLUMNS = `g.id, g.code, g.first_name, g.last_name, g.email, g.answers, g.source, g.checked_in_at,
  g.checked_in_by, u.name AS checked_in_by_name, g.ticket_status, g.ticket_sent_at, g.created_at`;

/** Lowercase, accent-free text so "İLKAY Şahin" matches a search for "ilkay sahin". */
export function foldText(s: string): string {
  return s
    .replace(/İ/g, 'i')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchText(g: { firstName: string; lastName: string; email: string; code: string }): string {
  return foldText(`${g.firstName} ${g.lastName} ${g.email} ${g.code}`);
}

export interface GuestInput {
  firstName: string;
  lastName: string;
  email: string;
  answers: Record<string, string>;
}

/**
 * Validates built-in and custom fields against the event's form definition.
 * Returns cleaned answers or a map of field id → error code.
 */
export function validateGuest(
  settings: Settings,
  input: Partial<GuestInput>,
  { strict = true }: { strict?: boolean } = {},
): { value: GuestInput; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const firstName = clean(input.firstName, 100);
  const lastName = clean(input.lastName, 100);
  const email = clean(input.email, 254).toLowerCase();
  if (!firstName) errors.firstName = 'required';
  if (!EMAIL_RE.test(email)) errors.email = 'invalid_email';

  const raw = input.answers && typeof input.answers === 'object' ? input.answers : {};
  const answers: Record<string, string> = {};
  for (const field of settings.registration.fields) {
    const value = clean(raw[field.id], field.type === 'textarea' ? 5000 : 500);
    if (!isFieldVisible(field, { ...answers, [field.id]: value })) continue;
    if (!value) {
      if (field.required && strict) errors[field.id] = 'required';
      continue;
    }
    if (field.type === 'email' && !EMAIL_RE.test(value)) errors[field.id] = 'invalid_email';
    else if (field.type === 'number' && !Number.isFinite(Number(value))) errors[field.id] = 'invalid_number';
    else if ((field.type === 'select' || field.type === 'radio') && strict && !field.options?.includes(value)) {
      errors[field.id] = 'invalid_option';
    } else if (field.type === 'checkbox') {
      if (/^(yes|true|on|1|evet)$/i.test(value)) answers[field.id] = 'yes';
      else if (field.required && strict) errors[field.id] = 'required';
      continue;
    }
    answers[field.id] = value;
  }
  return { value: { firstName, lastName, email, answers }, errors };
}

function clean(v: unknown, max: number): string {
  if (typeof v === 'number' || typeof v === 'boolean') v = String(v);
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export async function encryptAnswers(env: Env, settings: Settings, answers: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(answers)) {
    const field = settings.registration.fields.find(f => f.id === key);
    out[key] = field?.sensitive && !isEncrypted(value) ? await encrypt(env.APP_SECRET, value) : value;
  }
  return out;
}

/** HMAC of the de-duplication value, so sensitive identifiers can be matched without storing them in clear. */
export async function dedupKey(env: Env, settings: Settings, input: GuestInput): Promise<string | null> {
  const by = settings.registration.dedupBy;
  const value = by === 'email' ? input.email : (input.answers[by] ?? '').replace(/\s+/g, '').toLowerCase();
  return value ? hmac(env.APP_SECRET, `${by}:${value}`) : null;
}

export async function toGuest(env: Env, settings: Settings, row: GuestRow, reveal = false): Promise<Guest> {
  let parsed: Record<string, string> = {};
  try {
    parsed = JSON.parse(row.answers) as Record<string, string>;
  } catch {
    /* keep empty */
  }
  const answers: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!isEncrypted(value)) answers[key] = value;
    else if (!reveal) answers[key] = '••••';
    else answers[key] = await decrypt(env.APP_SECRET, value).catch(() => '(unreadable)');
  }
  void settings;
  return {
    id: row.id,
    code: row.code,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    answers,
    source: row.source,
    checkedInAt: row.checked_in_at,
    checkedInBy: row.checked_in_by,
    checkedInByName: row.checked_in_by_name ?? null,
    ticketStatus: row.ticket_status,
    ticketSentAt: row.ticket_sent_at,
    createdAt: row.created_at,
  };
}

/** Answers to fields marked "show to staff", for the scanner and guest list. */
export function staffDetails(settings: Settings, answersJson: string): { label: string; value: string }[] {
  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(answersJson) as Record<string, string>;
  } catch {
    return [];
  }
  return settings.registration.fields
    .filter(f => f.showToStaff && !f.sensitive && answers[f.id])
    .map(f => ({ label: f.label, value: answers[f.id]! }));
}

/**
 * Inserts a guest unless one with the same de-duplication key exists.
 * When tickets are sent automatically, the ticket email is queued in the same transaction.
 */
export async function insertGuest(
  env: Env,
  settings: Settings,
  input: GuestInput,
  opts: { source: GuestSource; baseUrl: string; createdBy?: string | null; queueTicket?: boolean },
): Promise<{ id: string; created: boolean; queued: boolean }> {
  const id = crypto.randomUUID();
  const code = randomCode();
  const now = nowIso();
  const queue = opts.queueTicket ?? ticketsAutoSendActive(settings);
  const [answers, key] = await Promise.all([encryptAnswers(env, settings, input.answers), dedupKey(env, settings, input)]);

  const [insert] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO guests (id, code, first_name, last_name, email, answers, dedup_key, search, source, ticket_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (dedup_key) DO NOTHING`,
    ).bind(
      id,
      code,
      input.firstName,
      input.lastName,
      input.email,
      JSON.stringify(answers),
      key,
      searchText({ ...input, code }),
      opts.source,
      queue ? 'queued' : 'pending',
      now,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO outbox (kind, ref_id, to_email, base_url, created_by)
       SELECT 'ticket', id, email, ?, ? FROM guests WHERE id = ? AND ticket_status = 'queued'`,
    ).bind(opts.baseUrl, opts.createdBy ?? null, id),
  ]);
  const created = (insert?.meta.changes ?? 0) > 0;
  return { id, created, queued: created && queue };
}

export async function findDuplicate(env: Env, settings: Settings, input: GuestInput) {
  const key = await dedupKey(env, settings, input);
  if (!key) return null;
  return env.DB.prepare('SELECT id, email, first_name, last_name, code, ticket_status, ticket_sent_at FROM guests WHERE dedup_key = ?')
    .bind(key)
    .first<Pick<GuestRow, 'id' | 'email' | 'first_name' | 'last_name' | 'code' | 'ticket_status' | 'ticket_sent_at'>>();
}
