import { Hono } from 'hono';
import type { Guest, GuestFilter, ImportResult, ImportRow, Page, ScanResult } from '@shared/types';
import { hasRole, requireRole } from '../lib/auth';
import { isCode, randomCode } from '../lib/crypto';
import {
  encryptAnswers,
  foldText,
  GUEST_COLUMNS,
  insertGuest,
  searchText,
  staffDetails,
  toGuest,
  validateGuest,
  type GuestRow,
} from '../lib/guests';
import { baseUrl, HttpError, intParam, nowIso, readJson, type AppEnv, type Ctx } from '../lib/http';
import { enqueue, processOutbox } from '../lib/outbox';
import { getSettings } from '../lib/settings';

export const guestRoutes = new Hono<AppEnv>();
export const checkinRoutes = new Hono<AppEnv>();

guestRoutes.use('*', requireRole('staff'));
checkinRoutes.use('*', requireRole('staff'));
const admin = requireRole('admin');

const FILTERS: Record<GuestFilter, string> = {
  all: '1 = 1',
  checked_in: 'g.checked_in_at IS NOT NULL',
  not_checked_in: 'g.checked_in_at IS NULL',
  ticket_pending: "g.ticket_status IN ('pending', 'queued')",
  ticket_failed: "g.ticket_status = 'failed'",
};

async function loadGuest(c: Ctx, id: string): Promise<GuestRow> {
  const row = await c.env.DB.prepare(`SELECT ${GUEST_COLUMNS} FROM guests g LEFT JOIN users u ON u.id = g.checked_in_by WHERE g.id = ?`)
    .bind(id)
    .first<GuestRow>();
  if (!row) throw new HttpError(404, 'Guest not found', 'not_found');
  return row;
}

// ── List / search ─────────────────────────────────────────────────────────────

guestRoutes.get('/', async c => {
  const settings = await getSettings(c.env.DB);
  const filter = (c.req.query('filter') ?? 'all') as GuestFilter;
  const page = intParam(c.req.query('page'), 1, 1, 10_000);
  const pageSize = intParam(c.req.query('pageSize'), 50, 1, 100);
  const q = foldText(c.req.query('q') ?? '').slice(0, 40);

  let where = FILTERS[filter] ?? FILTERS.all;
  const binds: string[] = [];
  if (q) {
    // Every word must appear somewhere in name, email or ticket code.
    for (const word of q.split(' ').slice(0, 4)) {
      where += ' AND g.search LIKE ?';
      binds.push(`%${word.replace(/[%_]/g, '')}%`);
    }
  }
  const order = filter === 'checked_in' ? 'g.checked_in_at DESC' : q ? 'g.first_name, g.last_name' : 'g.created_at DESC';
  const [count, rows] = await c.env.DB.batch<{ n: number } | GuestRow>([
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM guests g WHERE ${where}`).bind(...binds),
    c.env.DB.prepare(
      `SELECT ${GUEST_COLUMNS} FROM guests g LEFT JOIN users u ON u.id = g.checked_in_by
        WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ).bind(...binds, pageSize, (page - 1) * pageSize),
  ]);
  const body: Page<Guest> = {
    items: await Promise.all((rows!.results as GuestRow[]).map(r => toGuest(c.env, settings, r))),
    total: (count!.results[0] as { n: number } | undefined)?.n ?? 0,
    page,
    pageSize,
  };
  return c.json(body);
});

guestRoutes.get('/export.csv', admin, async c => {
  const settings = await getSettings(c.env.DB);
  const rows = await c.env.DB.prepare(
    `SELECT ${GUEST_COLUMNS} FROM guests g LEFT JOIN users u ON u.id = g.checked_in_by ORDER BY g.created_at`,
  ).all<GuestRow>();
  const fields = settings.registration.fields;
  const header = ['first_name', 'last_name', 'email', ...fields.map(f => f.label), 'ticket_code', 'ticket_status', 'checked_in_at', 'checked_in_by', 'registered_at', 'source'];
  const lines = [header];
  for (const row of rows.results) {
    // Admin export includes decrypted sensitive answers (e.g. for venue security lists).
    const g = await toGuest(c.env, settings, row, true);
    lines.push([
      g.firstName,
      g.lastName,
      g.email,
      ...fields.map(f => g.answers[f.id] ?? ''),
      g.code,
      g.ticketStatus,
      g.checkedInAt ?? '',
      g.checkedInByName ?? '',
      g.createdAt,
      g.source,
    ]);
  }
  const csv = '﻿' + lines.map(l => l.map(csvCell).join(',')).join('\r\n');
  return c.body(csv, 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="guests-${new Date().toISOString().slice(0, 10)}.csv"`,
    'cache-control': 'no-store',
  });
});

function csvCell(v: string): string {
  // Neutralise spreadsheet formulas and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

guestRoutes.get('/:id', async c => {
  const settings = await getSettings(c.env.DB);
  const reveal = c.req.query('reveal') === '1' && hasRole(c.get('user'), 'admin');
  return c.json(await toGuest(c.env, settings, await loadGuest(c, c.req.param('id')), reveal));
});

// ── Create / edit / delete (admin) ────────────────────────────────────────────

guestRoutes.post('/', admin, async c => {
  const body = await readJson<ImportRow & { sendTicket?: boolean }>(c);
  const settings = await getSettings(c.env.DB);
  const { value, errors } = validateGuest(settings, body, { strict: false });
  if (Object.keys(errors).length) return c.json({ error: 'Please check the highlighted fields', code: 'validation', fields: errors }, 422);
  const result = await insertGuest(c.env, settings, value, {
    source: 'manual',
    baseUrl: baseUrl(c),
    createdBy: c.get('user').id,
    queueTicket: body.sendTicket === true,
  });
  if (!result.created) throw new HttpError(409, 'A guest with these details is already registered', 'duplicate');
  if (result.queued) c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json(await toGuest(c.env, settings, await loadGuest(c, result.id)), 201);
});

guestRoutes.patch('/:id', admin, async c => {
  const settings = await getSettings(c.env.DB);
  const current = await toGuest(c.env, settings, await loadGuest(c, c.req.param('id')), true);
  const body = await readJson<Partial<ImportRow>>(c);
  const { value, errors } = validateGuest(
    settings,
    { ...current, ...body, answers: { ...current.answers, ...(body.answers ?? {}) } },
    { strict: false },
  );
  if (Object.keys(errors).length) return c.json({ error: 'Please check the highlighted fields', code: 'validation', fields: errors }, 422);
  const answers = await encryptAnswers(c.env, settings, value.answers);
  await c.env.DB.prepare('UPDATE guests SET first_name = ?, last_name = ?, email = ?, answers = ?, search = ?, updated_at = ? WHERE id = ?')
    .bind(value.firstName, value.lastName, value.email, JSON.stringify(answers), searchText({ ...value, code: current.code }), nowIso(), current.id)
    .run();
  return c.json(await toGuest(c.env, settings, await loadGuest(c, current.id)));
});

guestRoutes.delete('/:id', admin, async c => {
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM outbox WHERE kind = 'ticket' AND ref_id = ? AND status IN ('queued', 'failed')").bind(c.req.param('id')),
    c.env.DB.prepare('DELETE FROM guests WHERE id = ?').bind(c.req.param('id')),
  ]);
  return c.json({ ok: true });
});

guestRoutes.post('/import', admin, async c => {
  const { rows, sendTickets } = await readJson<{ rows?: ImportRow[]; sendTickets?: boolean }>(c);
  if (!Array.isArray(rows) || rows.length === 0) throw new HttpError(400, 'No rows to import', 'empty');
  if (rows.length > 100) throw new HttpError(400, 'Import at most 100 rows per request', 'too_many');
  const settings = await getSettings(c.env.DB);
  const result: ImportResult = { created: 0, duplicates: 0, invalid: 0 };
  let queued = false;
  for (const row of rows) {
    const { value, errors } = validateGuest(settings, row, { strict: false });
    if (Object.keys(errors).length) {
      result.invalid++;
      continue;
    }
    const r = await insertGuest(c.env, settings, value, {
      source: 'import',
      baseUrl: baseUrl(c),
      createdBy: c.get('user').id,
      queueTicket: sendTickets === true,
    });
    if (r.created) result.created++;
    else result.duplicates++;
    queued ||= r.queued;
  }
  if (queued) c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json(result);
});

// ── Tickets ───────────────────────────────────────────────────────────────────

/** Staff may resend a ticket, e.g. to a guest at the door who can't find the email. */
guestRoutes.post('/:id/send-ticket', async c => {
  const n = await enqueue(c.env, 'ticket', { ids: [c.req.param('id')] }, baseUrl(c), c.get('user').id);
  c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json({ ok: true, queued: n });
});

guestRoutes.post('/send-tickets', admin, async c => {
  const { scope } = await readJson<{ scope?: 'pending' | 'failed' }>(c);
  const n = await enqueue(c.env, 'ticket', { status: scope === 'failed' ? ['failed'] : ['pending'] }, baseUrl(c), c.get('user').id);
  c.executionCtx.waitUntil(processOutbox(c.env));
  return c.json({ ok: true, queued: n });
});

/** Issues a new ticket code (e.g. a ticket was shared). The old QR is rejected from now on. */
guestRoutes.post('/:id/regenerate', admin, async c => {
  const guest = await loadGuest(c, c.req.param('id'));
  const code = randomCode();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO revoked_codes (code, guest_id) VALUES (?, ?)').bind(guest.code, guest.id),
    c.env.DB.prepare('UPDATE guests SET code = ?, search = ?, updated_at = ? WHERE id = ?').bind(
      code,
      searchText({ firstName: guest.first_name, lastName: guest.last_name, email: guest.email, code }),
      nowIso(),
      guest.id,
    ),
  ]);
  return c.json({ ok: true, code });
});

// ── Check-in ──────────────────────────────────────────────────────────────────

/** Accepts a raw code or the full ticket URL encoded in the QR. */
function parseCode(input: string): string {
  const s = input.trim();
  const fromUrl = s.match(/\/t\/([0-9A-Za-z]{20})(?:[/?#]|$)/);
  return (fromUrl?.[1] ?? s.replace(/[\s-]/g, '')).toUpperCase();
}

async function checkIn(c: Ctx, where: { code?: string; id?: string }, method: 'scan' | 'manual'): Promise<ScanResult> {
  const user = c.get('user');
  const settings = await getSettings(c.env.DB);
  const guest = await c.env.DB.prepare(
    `SELECT id, first_name, last_name, answers, checked_in_at, checked_in_by FROM guests WHERE ${where.code ? 'code' : 'id'} = ?`,
  )
    .bind(where.code ?? where.id!)
    .first<{ id: string; first_name: string; last_name: string; answers: string; checked_in_at: string | null }>();

  if (!guest) {
    const revoked = where.code
      ? await c.env.DB.prepare(
          'SELECT g.id, g.first_name, g.last_name FROM revoked_codes r LEFT JOIN guests g ON g.id = r.guest_id WHERE r.code = ?',
        )
          .bind(where.code)
          .first<{ id: string | null; first_name: string | null; last_name: string | null }>()
      : null;
    await c.env.DB.prepare('INSERT INTO checkins (guest_id, user_id, action, method) VALUES (?, ?, ?, ?)')
      .bind(revoked?.id ?? null, user.id, revoked ? 'revoked' : 'unknown', method)
      .run();
    if (revoked) {
      return {
        status: 'revoked',
        ...(revoked.id
          ? { guest: { id: revoked.id, firstName: revoked.first_name ?? '', lastName: revoked.last_name ?? '', details: [] } }
          : {}),
      };
    }
    return { status: 'not_found' };
  }

  const info = {
    id: guest.id,
    firstName: guest.first_name,
    lastName: guest.last_name,
    details: staffDetails(settings, guest.answers),
  };
  const now = nowIso();
  // The conditional UPDATE is atomic, so two scanners can never admit the same
  // ticket twice; the audit row is only written when the UPDATE changed a row.
  const [update] = await c.env.DB.batch([
    c.env.DB.prepare('UPDATE guests SET checked_in_at = ?, checked_in_by = ?, updated_at = ? WHERE id = ? AND checked_in_at IS NULL').bind(
      now,
      user.id,
      now,
      guest.id,
    ),
    c.env.DB.prepare(
      "INSERT INTO checkins (guest_id, user_id, action, method, created_at) SELECT ?, ?, 'checked_in', ?, ? WHERE changes() > 0",
    ).bind(guest.id, user.id, method, now),
  ]);
  if ((update?.meta.changes ?? 0) > 0) return { status: 'checked_in', guest: info, checkedInAt: now };

  const prior = await c.env.DB.prepare(
    'SELECT g.checked_in_at, u.name, u.email FROM guests g LEFT JOIN users u ON u.id = g.checked_in_by WHERE g.id = ?',
  )
    .bind(guest.id)
    .first<{ checked_in_at: string; name: string | null; email: string | null }>();
  await c.env.DB.prepare("INSERT INTO checkins (guest_id, user_id, action, method) VALUES (?, ?, 'duplicate', ?)")
    .bind(guest.id, user.id, method)
    .run();
  return {
    status: 'already_checked_in',
    guest: info,
    checkedInAt: prior?.checked_in_at ?? now,
    checkedInByName: prior?.name ?? prior?.email ?? null,
  };
}

checkinRoutes.post('/', async c => {
  const { code } = await readJson<{ code?: string }>(c);
  const parsed = parseCode(code ?? '');
  if (!isCode(parsed)) return c.json({ status: 'not_found' } satisfies ScanResult);
  return c.json(await checkIn(c, { code: parsed }, 'scan'));
});

guestRoutes.post('/:id/checkin', async c => c.json(await checkIn(c, { id: c.req.param('id') }, 'manual')));

guestRoutes.delete('/:id/checkin', admin, async c => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE guests SET checked_in_at = NULL, checked_in_by = NULL, updated_at = ? WHERE id = ?').bind(nowIso(), id),
    c.env.DB.prepare("INSERT INTO checkins (guest_id, user_id, action, method) VALUES (?, ?, 'undone', 'manual')").bind(id, c.get('user').id),
  ]);
  return c.json({ ok: true });
});
