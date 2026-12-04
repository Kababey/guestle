// Pluggable email delivery. Pick a provider with EMAIL_PROVIDER:
//   brevo      – free tier: 300 emails/day   (EMAIL_API_KEY)
//   resend     – free tier: 100 emails/day   (EMAIL_API_KEY)
//   cloudflare – Cloudflare Email Service, needs Workers Paid + `send_email` binding
//   console    – logs emails instead of sending them (default; good for testing)

import { opt, type Env } from '../env';
import { log } from './http';

export interface OutgoingEmail {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  replyTo?: string;
}

export type Provider = 'brevo' | 'resend' | 'cloudflare' | 'console';

export function emailProvider(env: Env): Provider {
  const p = (env.EMAIL_PROVIDER ?? 'console').toLowerCase();
  return p === 'brevo' || p === 'resend' || p === 'cloudflare' ? p : 'console';
}

/** Returns a human-readable problem, or null when the provider is ready to send. */
export function emailConfigProblem(env: Env): string | null {
  const provider = emailProvider(env);
  if (provider === 'console') return null;
  if (!opt(env.EMAIL_FROM)) return 'EMAIL_FROM is not set';
  if ((provider === 'brevo' || provider === 'resend') && !opt(env.EMAIL_API_KEY)) return 'EMAIL_API_KEY is not set';
  if (provider === 'cloudflare' && !env.EMAIL) return 'The send_email binding "EMAIL" is not configured';
  return null;
}

export class EmailError extends Error {
  constructor(
    message: string,
    /** Whether retrying later might succeed (rate limits, outages). */
    public retryable: boolean,
  ) {
    super(message);
  }
}

export async function sendEmail(env: Env, msg: OutgoingEmail): Promise<{ id: string | null }> {
  const problem = emailConfigProblem(env);
  if (problem) throw new EmailError(problem, false);
  const from = env.EMAIL_FROM || 'guestle@localhost';
  const fromName = msg.fromName || 'Guestle';

  switch (emailProvider(env)) {
    case 'brevo': {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': env.EMAIL_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: from, name: fromName },
          to: [{ email: msg.to, ...(msg.toName ? { name: msg.toName } : {}) }],
          subject: msg.subject,
          htmlContent: msg.html,
          textContent: msg.text,
          ...(msg.replyTo ? { replyTo: { email: msg.replyTo } } : {}),
        }),
      });
      if (!res.ok) throw await providerError('Brevo', res);
      return { id: ((await res.json()) as { messageId?: string }).messageId ?? null };
    }

    case 'resend': {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: `${quoteName(fromName)} <${from}>`,
          to: [msg.to],
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
        }),
      });
      if (!res.ok) throw await providerError('Resend', res);
      return { id: ((await res.json()) as { id?: string }).id ?? null };
    }

    case 'cloudflare': {
      try {
        const result = await env.EMAIL!.send({
          from: { email: from, name: fromName },
          to: msg.toName ? { email: msg.to, name: msg.toName } : msg.to,
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
        });
        return { id: result?.messageId ?? null };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new EmailError(`Cloudflare Email Service: ${message}`, /RATE|LIMIT|TEMPORAR|INTERNAL/i.test(message));
      }
    }

    case 'console':
      log('email_console', { to: msg.to, subject: msg.subject, text: msg.text.slice(0, 2000) });
      return { id: `console-${crypto.randomUUID()}` };
  }
}

async function providerError(name: string, res: Response): Promise<EmailError> {
  const body = (await res.text()).slice(0, 500);
  return new EmailError(`${name} ${res.status}: ${body}`, res.status === 429 || res.status >= 500);
}

function quoteName(name: string): string {
  return /[",<>@]/.test(name) ? `"${name.replace(/"/g, "'")}"` : name;
}
