// Email-client-safe HTML (tables + inline styles). Every user-provided value is
// escaped. Colours come from the event branding.

import { formatEventRange, translate, type Vars } from '@shared/i18n';
import type { Settings } from '@shared/settings';
import type { OutgoingEmail } from '../lib/email';

interface Ctx {
  settings: Settings;
  baseUrl: string;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Escapes and keeps line breaks. */
const para = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

function t(ctx: Ctx, key: string, vars?: Vars) {
  return translate(ctx.settings.branding.locale, key, vars);
}

/** Black or white text, whichever reads better on the brand colour. */
export function readableOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#ffffff';
}

function button(ctx: Ctx, href: string, label: string, center = false): string {
  const bg = ctx.settings.branding.primaryColor;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${center ? ' align="center"' : ''} style="margin:${center ? '8px auto 4px' : '8px 0 4px'}"><tr><td style="border-radius:10px;background:${bg}">
  <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:600;color:${readableOn(bg)};text-decoration:none;border-radius:10px">${esc(label)}</a>
</td></tr></table>`;
}

function layout(ctx: Ctx, title: string, body: string): string {
  const s = ctx.settings;
  const brand = s.branding.primaryColor;
  const logo = s.branding.logoVersion
    ? `<img src="${esc(`${ctx.baseUrl}/api/public/assets/logo?v=${s.branding.logoVersion}`)}" alt="${esc(s.event.organizer || s.event.name)}" height="40" style="display:block;height:40px;max-width:220px;width:auto;border:0">`
    : `<span style="font-size:15px;font-weight:700;color:#111827">${esc(s.event.organizer || s.event.name)}</span>`;
  const links = s.event.links
    .map(l => `<a href="${esc(l.url)}" style="color:#6b7280;text-decoration:underline">${esc(l.label)}</a>`)
    .join(' &nbsp;·&nbsp; ');
  const contact = s.event.contactEmail
    ? `<p style="margin:8px 0 0">${esc(t(ctx, 'Questions? Reply to this email or write to {email}.', { email: s.event.contactEmail }))}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="${s.branding.locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:24px 12px">
<tr><td align="center">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden">
    <tr><td style="height:6px;background:${brand};line-height:6px;font-size:0">&nbsp;</td></tr>
    <tr><td style="padding:24px 32px 0">${logo}</td></tr>
    <tr><td style="padding:20px 32px 32px;font-size:15px;line-height:1.6">${body}</td></tr>
  </table>
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
    <tr><td style="padding:20px 32px;font-size:12px;line-height:1.6;color:#6b7280;text-align:center">
      ${links ? `<p style="margin:0">${links}</p>` : ''}${contact}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

function detailRow(label: string, valueHtml: string): string {
  return `<tr>
  <td style="padding:10px 0;border-top:1px solid #f0f0f2;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#6b7280;width:110px;vertical-align:top">${esc(label)}</td>
  <td style="padding:10px 0;border-top:1px solid #f0f0f2;font-size:15px;color:#111827">${valueHtml}</td>
</tr>`;
}

function eventDetails(ctx: Ctx): { html: string; text: string } {
  const e = ctx.settings.event;
  const when = formatEventRange(e.startsAt, e.endsAt, ctx.settings.branding.locale, e.timezone);
  const rows: string[] = [];
  const text: string[] = [];
  if (when) {
    rows.push(detailRow(t(ctx, 'When'), esc(when)));
    text.push(`${t(ctx, 'When')}: ${when}`);
  }
  if (e.venueName || e.venueAddress) {
    const venue = [e.venueName && `<strong>${esc(e.venueName)}</strong>`, e.venueAddress && esc(e.venueAddress)]
      .filter(Boolean)
      .join('<br>');
    const map = e.mapUrl
      ? `<br><a href="${esc(e.mapUrl)}" style="color:${ctx.settings.branding.primaryColor};font-weight:600;text-decoration:none">${esc(t(ctx, 'Open in Maps'))} →</a>`
      : '';
    rows.push(detailRow(t(ctx, 'Where'), venue + map));
    text.push(`${t(ctx, 'Where')}: ${[e.venueName, e.venueAddress].filter(Boolean).join(', ')}`);
  }
  return {
    html: rows.length
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px">${rows.join('')}</table>`
      : '',
    text: text.join('\n'),
  };
}

function agendaAndInfo(ctx: Ctx): { html: string; text: string } {
  const e = ctx.settings.event;
  const brand = ctx.settings.branding.primaryColor;
  let html = '';
  const text: string[] = [];
  if (e.agenda.length) {
    html += `<h2 style="margin:28px 0 8px;font-size:16px">${esc(t(ctx, 'Agenda'))}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${e.agenda
      .map(
        a => `<tr>
  <td style="padding:8px 12px 8px 0;vertical-align:top;width:96px;font-size:13px;font-weight:600;color:${brand};white-space:nowrap">${esc(a.time)}</td>
  <td style="padding:8px 0;vertical-align:top;font-size:14px"><strong>${esc(a.title)}</strong>${a.detail ? `<br><span style="color:#6b7280">${para(a.detail)}</span>` : ''}</td>
</tr>`,
      )
      .join('')}</table>`;
    text.push('', t(ctx, 'Agenda'), ...e.agenda.map(a => `${a.time}  ${a.title}${a.detail ? ` — ${a.detail}` : ''}`));
  }
  for (const block of e.info) {
    html += `<h2 style="margin:24px 0 6px;font-size:16px">${esc(block.title)}</h2><p style="margin:0;color:#374151">${para(block.body)}</p>`;
    text.push('', block.title, block.body);
  }
  return { html, text: text.join('\n') };
}

function spacedCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1 ');
}

// ── Emails ────────────────────────────────────────────────────────────────────

export function ticketEmail(
  ctx: Ctx,
  guest: { firstName: string; lastName: string; email: string; code: string },
): OutgoingEmail {
  const s = ctx.settings;
  const ticketUrl = `${ctx.baseUrl}/t/${guest.code}`;
  const qrUrl = `${ctx.baseUrl}/api/qr/${guest.code}.png`;
  const subject = s.tickets.emailSubject || t(ctx, 'Your ticket for {event}', { event: s.event.name });
  const intro = s.tickets.emailIntro || t(ctx, 'Your registration is confirmed. Show this QR code at the entrance to check in.');
  const details = eventDetails(ctx);
  const extra = agendaAndInfo(ctx);

  const html = layout(
    ctx,
    subject,
    `<h1 style="margin:0 0 4px;font-size:24px;line-height:1.3">${esc(s.event.name)}</h1>
${s.event.tagline ? `<p style="margin:0 0 20px;color:#6b7280">${esc(s.event.tagline)}</p>` : ''}
<p style="margin:16px 0 8px">${esc(t(ctx, 'Hi {name},', { name: guest.firstName }))}</p>
<p style="margin:0 0 20px">${para(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e4e4e7;border-radius:14px">
  <tr><td align="center" style="padding:24px 16px 20px">
    <img src="${esc(qrUrl)}" alt="${esc(t(ctx, 'Ticket QR code'))}" width="260" height="260" style="display:block;width:260px;height:260px;border:0">
    <p style="margin:14px 0 2px;font-size:17px;font-weight:700">${esc(`${guest.firstName} ${guest.lastName}`.trim())}</p>
    <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;letter-spacing:.08em;color:#6b7280">${spacedCode(guest.code)}</p>
  </td></tr>
</table>
<p style="margin:12px 0 0;font-size:13px;color:#6b7280;text-align:center">${esc(t(ctx, 'This ticket is personal. Please do not share it.'))}</p>
${button(ctx, ticketUrl, t(ctx, 'Open ticket'), true)}
${details.html}
${extra.html}`,
  );

  const text = [
    s.event.name,
    '',
    t(ctx, 'Hi {name},', { name: guest.firstName }),
    intro,
    '',
    `${t(ctx, 'Open ticket')}: ${ticketUrl}`,
    `${t(ctx, 'Ticket code')}: ${spacedCode(guest.code)}`,
    '',
    details.text,
    extra.text,
  ].join('\n');

  return { to: guest.email, toName: `${guest.firstName} ${guest.lastName}`.trim(), subject, html, text, ...sender(s) };
}

export function certificateEmail(ctx: Ctx, cert: { id: string; fullName: string; email: string }): OutgoingEmail {
  const s = ctx.settings;
  const url = `${ctx.baseUrl}/c/${cert.id}`;
  const subject = s.certificates.emailSubject || t(ctx, 'Your certificate for {event}', { event: s.event.name });
  const intro =
    s.certificates.emailIntro ||
    t(ctx, 'Thank you for attending {event}. Your certificate of attendance is ready to view and download.', { event: s.event.name });
  const html = layout(
    ctx,
    subject,
    `<h1 style="margin:0 0 16px;font-size:22px">${esc(subject)}</h1>
<p style="margin:0 0 8px">${esc(t(ctx, 'Hi {name},', { name: cert.fullName }))}</p>
<p style="margin:0 0 20px">${para(intro)}</p>
${button(ctx, url, t(ctx, 'View certificate'))}
<p style="margin:20px 0 0;font-size:13px;color:#6b7280">${esc(t(ctx, 'Anyone with this link can verify that the certificate is genuine.'))}</p>`,
  );
  const text = [subject, '', t(ctx, 'Hi {name},', { name: cert.fullName }), intro, '', url].join('\n');
  return { to: cert.email, toName: cert.fullName, subject, html, text, ...sender(s) };
}

export function loginEmail(ctx: Ctx, to: string, link: string): OutgoingEmail {
  const s = ctx.settings;
  const app = s.event.name || 'Guestle';
  const subject = t(ctx, 'Sign in to {app}', { app });
  const html = layout(
    ctx,
    subject,
    `<h1 style="margin:0 0 16px;font-size:22px">${esc(subject)}</h1>
<p style="margin:0 0 20px">${esc(t(ctx, 'Use the button below to sign in. The link works once and expires in 15 minutes.'))}</p>
${button(ctx, link, t(ctx, 'Sign in'))}
<p style="margin:20px 0 0;font-size:13px;color:#6b7280">${esc(t(ctx, "If you didn't request this, you can ignore this email."))}</p>`,
  );
  return { to, subject, html, text: `${subject}\n\n${link}`, ...sender(s) };
}

export function testEmail(ctx: Ctx, to: string): OutgoingEmail {
  const s = ctx.settings;
  const subject = t(ctx, 'Test email from {app}', { app: s.event.name || 'Guestle' });
  const html = layout(
    ctx,
    subject,
    `<h1 style="margin:0 0 16px;font-size:22px">${esc(t(ctx, 'Email delivery works'))}</h1>
<p style="margin:0">${esc(t(ctx, 'This is a test message sent from your Guestle admin panel.'))}</p>`,
  );
  return { to, subject, html, text: subject, ...sender(s) };
}

function sender(s: Settings): Pick<OutgoingEmail, 'fromName' | 'replyTo'> {
  return {
    fromName: s.email.fromName || s.event.organizer || s.event.name || 'Guestle',
    ...(s.email.replyTo || s.event.contactEmail ? { replyTo: s.email.replyTo || s.event.contactEmail } : {}),
  };
}
