// Email outbox. Requests only enqueue rows; delivery happens in small batches
// (from the cron trigger, or right after enqueueing via waitUntil). Each batch
// stays far below the Free plan's 50 outbound subrequests per invocation.

import type { Env } from '../env';
import { certificateEmail, ticketEmail } from '../emails/templates';
import { EmailError, sendEmail } from './email';
import { logError, log, nowIso } from './http';
import { getSettings } from './settings';

const MAX_ATTEMPTS = 3;
const STALE_SENDING_MS = 10 * 60_000;

type Kind = 'ticket' | 'certificate';

/** Queues one email per matching guest/certificate that isn't already queued. Returns how many were queued. */
export async function enqueue(
  env: Env,
  kind: Kind,
  where: { ids?: string[]; status?: ('pending' | 'failed' | 'sent')[] },
  baseUrl: string,
  createdBy: string | null,
): Promise<number> {
  const table = kind === 'ticket' ? 'guests' : 'certificates';
  const statusCol = kind === 'ticket' ? 'ticket_status' : 'status';
  const conds: string[] = [];
  const binds: (string | null)[] = [];
  if (where.ids) {
    if (where.ids.length === 0) return 0;
    conds.push(`t.id IN (${where.ids.map(() => '?').join(',')})`);
    binds.push(...where.ids);
  }
  if (where.status) {
    conds.push(`t.${statusCol} IN (${where.status.map(() => '?').join(',')})`);
    binds.push(...where.status);
  }
  conds.push(
    `NOT EXISTS (SELECT 1 FROM outbox o WHERE o.kind = '${kind}' AND o.ref_id = t.id AND o.status IN ('queued', 'sending'))`,
  );
  const filter = conds.join(' AND ');

  // Insert outbox rows first, then flag the source rows as queued (one transaction).
  const [inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO outbox (kind, ref_id, to_email, base_url, created_by)
       SELECT '${kind}', t.id, t.email, ?, ? FROM ${table} t WHERE ${filter}`,
    ).bind(baseUrl, createdBy, ...binds),
    env.DB.prepare(
      `UPDATE ${table} SET ${statusCol} = 'queued'
        WHERE id IN (SELECT ref_id FROM outbox WHERE kind = '${kind}' AND status = 'queued')
          AND ${statusCol} != 'queued'`,
    ),
  ]);
  return inserted?.meta.changes ?? 0;
}

interface Claimed {
  id: number;
  kind: Kind;
  ref_id: string;
  base_url: string;
  attempts: number;
}

export function batchSize(env: Env): number {
  const n = Number.parseInt(env.EMAIL_BATCH_SIZE ?? '', 10);
  return Number.isFinite(n) ? Math.min(40, Math.max(1, n)) : 20;
}

export function dailyLimit(env: Env): number {
  const n = Number.parseInt(env.EMAIL_DAILY_LIMIT ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export async function sentToday(env: Env): Promise<number> {
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'sent' AND sent_at >= ?")
    .bind(midnight.toISOString())
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Sends up to one batch of queued emails. Safe to run concurrently: rows are claimed atomically. */
export async function processOutbox(env: Env): Promise<{ sent: number; failed: number; retrying: number }> {
  let limit = batchSize(env);
  const cap = dailyLimit(env);
  if (cap) limit = Math.min(limit, cap - (await sentToday(env)));
  if (limit <= 0) return { sent: 0, failed: 0, retrying: 0 };

  const now = nowIso();
  const stale = new Date(Date.now() - STALE_SENDING_MS).toISOString();
  const claimed = await env.DB.prepare(
    `UPDATE outbox SET status = 'sending', attempts = attempts + 1, updated_at = ?
      WHERE id IN (SELECT id FROM outbox
                    WHERE status = 'queued' OR (status = 'sending' AND updated_at < ?)
                    ORDER BY id LIMIT ?)
      RETURNING id, kind, ref_id, base_url, attempts`,
  )
    .bind(now, stale, limit)
    .all<Claimed>();
  const jobs = claimed.results;
  if (jobs.length === 0) return { sent: 0, failed: 0, retrying: 0 };

  const settings = await getSettings(env.DB);
  const ticketIds = jobs.filter(j => j.kind === 'ticket').map(j => j.ref_id);
  const certIds = jobs.filter(j => j.kind === 'certificate').map(j => j.ref_id);
  const [guests, certs] = await Promise.all([
    ticketIds.length
      ? env.DB.prepare(
          `SELECT id, first_name, last_name, email, code FROM guests WHERE id IN (${ticketIds.map(() => '?').join(',')})`,
        )
          .bind(...ticketIds)
          .all<{ id: string; first_name: string; last_name: string; email: string; code: string }>()
      : null,
    certIds.length
      ? env.DB.prepare(`SELECT id, full_name, email FROM certificates WHERE id IN (${certIds.map(() => '?').join(',')})`)
          .bind(...certIds)
          .all<{ id: string; full_name: string; email: string }>()
      : null,
  ]);
  const guestById = new Map(guests?.results.map(g => [g.id, g]));
  const certById = new Map(certs?.results.map(c => [c.id, c]));

  type Outcome = { job: Claimed; ok: true; providerId: string | null } | { job: Claimed; ok: false; error: string; retry: boolean };
  const outcomes: Outcome[] = [];

  const work = jobs.map(job => async () => {
    try {
      const ctx = { settings, baseUrl: job.base_url };
      let message;
      if (job.kind === 'ticket') {
        const g = guestById.get(job.ref_id);
        if (!g) throw new EmailError('Guest no longer exists', false);
        message = ticketEmail(ctx, { firstName: g.first_name, lastName: g.last_name, email: g.email, code: g.code });
      } else {
        const c = certById.get(job.ref_id);
        if (!c) throw new EmailError('Certificate no longer exists', false);
        message = certificateEmail(ctx, { id: c.id, fullName: c.full_name, email: c.email });
      }
      const { id } = await sendEmail(env, message);
      outcomes.push({ job, ok: true, providerId: id });
    } catch (err) {
      const retry = err instanceof EmailError ? err.retryable : true;
      outcomes.push({ job, ok: false, error: err instanceof Error ? err.message : String(err), retry });
      logError('email_send_failed', err, { outbox_id: job.id, kind: job.kind });
    }
  });
  await runPool(work, 4);

  const done = nowIso();
  const stmts: D1PreparedStatement[] = [];
  let sent = 0;
  let failed = 0;
  let retrying = 0;
  for (const o of outcomes) {
    const { job } = o;
    const [table, col, sentCol] =
      job.kind === 'ticket' ? ['guests', 'ticket_status', 'ticket_sent_at'] : ['certificates', 'status', 'sent_at'];
    if (o.ok) {
      sent++;
      stmts.push(
        env.DB.prepare("UPDATE outbox SET status = 'sent', provider_id = ?, sent_at = ?, updated_at = ?, last_error = NULL WHERE id = ?").bind(
          o.providerId,
          done,
          done,
          job.id,
        ),
        env.DB.prepare(`UPDATE ${table} SET ${col} = 'sent', ${sentCol} = ? WHERE id = ?`).bind(done, job.ref_id),
      );
    } else if (o.retry && job.attempts < MAX_ATTEMPTS) {
      retrying++;
      stmts.push(
        env.DB.prepare("UPDATE outbox SET status = 'queued', last_error = ?, updated_at = ? WHERE id = ?").bind(o.error, done, job.id),
      );
    } else {
      failed++;
      stmts.push(
        env.DB.prepare("UPDATE outbox SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?").bind(o.error, done, job.id),
        env.DB.prepare(`UPDATE ${table} SET ${col} = 'failed' WHERE id = ?`).bind(job.ref_id),
      );
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  log('outbox_batch', { sent, failed, retrying });
  return { sent, failed, retrying };
}

/** Moves failed emails back into the queue. */
export async function retryFailed(env: Env): Promise<number> {
  const now = nowIso();
  const [res] = await env.DB.batch([
    env.DB.prepare("UPDATE outbox SET status = 'queued', attempts = 0, updated_at = ? WHERE status = 'failed'").bind(now),
    env.DB.prepare(
      "UPDATE guests SET ticket_status = 'queued' WHERE ticket_status = 'failed' AND id IN (SELECT ref_id FROM outbox WHERE kind = 'ticket' AND status = 'queued')",
    ),
    env.DB.prepare(
      "UPDATE certificates SET status = 'queued' WHERE status = 'failed' AND id IN (SELECT ref_id FROM outbox WHERE kind = 'certificate' AND status = 'queued')",
    ),
  ]);
  return res?.meta.changes ?? 0;
}

async function runPool(tasks: (() => Promise<void>)[], size: number): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, tasks.length) }, async () => {
    while (i < tasks.length) await tasks[i++]!();
  });
  await Promise.all(workers);
}
