# Email delivery

Guestle sends three kinds of email: tickets, certificates and sign-in links. Choose a provider with the `EMAIL_PROVIDER` variable.

| Provider | Free allowance | What you set |
| --- | --- | --- |
| `brevo` | 300 emails/day | `EMAIL_FROM`, `EMAIL_API_KEY` |
| `resend` | 100 emails/day, 3,000/month | `EMAIL_FROM`, `EMAIL_API_KEY` |
| `cloudflare` | Needs Workers Paid (3,000/month included) | `EMAIL_FROM`, `send_email` binding |
| `console` | — | nothing; emails are only written to the logs |

For an event with more registrations than your provider's daily allowance, set tickets to be sent *when I send them* (Settings → Tickets & email) and set `EMAIL_DAILY_LIMIT` (e.g. `300`). Guestle then sends up to that many per day and continues automatically the next day.

## Brevo

1. Create a free account at <https://www.brevo.com>.
2. **Senders, Domains & Dedicated IPs → Domains** → add and authenticate your domain (DKIM/DMARC DNS records). On Cloudflare DNS this takes a few minutes.
3. **SMTP & API → API Keys** → generate a key.
4. Configure the Worker:

```bash
npx wrangler secret put EMAIL_API_KEY   # the Brevo API key
```

```jsonc
// wrangler.jsonc → vars
"EMAIL_PROVIDER": "brevo",
"EMAIL_FROM": "tickets@example.org",
"EMAIL_DAILY_LIMIT": "300"
```

## Resend

1. Create an account at <https://resend.com> and add your domain under **Domains** (add the DNS records it shows).
2. Create an API key with *Sending access*.
3. Set `EMAIL_PROVIDER` to `resend`, `EMAIL_FROM` to an address on the verified domain, and the `EMAIL_API_KEY` secret.

## Cloudflare Email Service (Workers Paid)

1. Onboard your domain under **Compute → Email Service → Email Sending** in the Cloudflare dashboard.
2. In `wrangler.jsonc`, uncomment `"send_email": [{ "name": "EMAIL" }]`.
3. Set `EMAIL_PROVIDER` to `cloudflare` and `EMAIL_FROM` to an address on that domain.

## How sending works

Requests never send bulk email directly. Sending tickets to 2,000 people inserts 2,000 rows into the `outbox` table; a [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) runs every minute and sends the next batch (`EMAIL_BATCH_SIZE`, default 20). New registrations trigger a batch immediately, so single tickets usually arrive within seconds.

Why: a Worker on the Free plan may make 50 outbound requests per invocation, and each email is one request. Small batches stay far inside that limit, failed emails are retried up to three times, and everything is visible on the **Emails** page.

Use **Send test email** on that page after configuring a provider. **Preview** links in Settings show exactly what guests receive.

## Deliverability tips

- Send from your own domain with SPF, DKIM and DMARC set up (your provider shows the records).
- Set a *Reply-to address* in Settings so guests can answer.
- Ticket emails contain one image (the QR code, served by your Worker) and no attachments, which keeps them out of spam folders.
