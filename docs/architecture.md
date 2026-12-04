# Architecture

```
                 ┌──────────────────────────── Cloudflare ────────────────────────────┐
 Browser ──────► │ Worker "guestle"                                                   │
                 │  ├─ static assets: React app (free, unmetered)                     │
                 │  ├─ /api/*  Hono router ─────────────► D1 "guestle" (SQLite)       │
                 │  │     public · auth · guests · check-in · admin · webhooks        │
                 │  └─ cron (every minute) ─ outbox ─────► Brevo / Resend / CF Email  │
                 └────────────────────────────────────────────────────────────────────┘
 Google Forms ─► /api/webhooks/registrations
```

One Worker, one database, no other services. A previous version of this project used two Workers, Next.js, KV and R2; the redesign removed everything that doesn't fit the Free plan comfortably.

## Design decisions for the Free plan

| Constraint (Workers Free) | Decision |
| --- | --- |
| 100,000 requests/day | The web app is static assets, which don't count. Only API calls invoke the Worker. |
| 10 ms CPU per request | No server-side rendering or PDF generation. Certificates are drawn in the recipient's browser on a `<canvas>`. QR PNGs use a tiny encoder plus `CompressionStream`, and are cached. |
| 50 outbound subrequests per request | Bulk email goes through an outbox table drained by a cron trigger in batches of 20. |
| KV: 1,000 writes/day | KV isn't used. The old scanner wrote a rate-limit counter to KV on every scan; check-ins now need no KV at all. |
| D1: 5M row reads/day | Indexed lookups for scanning (1–2 rows per scan). The dashboard groups guests in one pass, is cached for 15 s, and refreshes every 30 s only while visible. |
| R2 needs a payment method | Uploaded images (logo, certificate background) are stored in D1 rows (≤ 2 MB, compressed in the browser first) and cached at the edge. D1 Time Travel replaces the old R2 backups. |
| Email Service sends to arbitrary recipients only on Paid | Pluggable providers with free tiers (Brevo, Resend). |

## Data model

See `migrations/0001_init.sql`.

- `settings` — one JSON document with the event configuration (`shared/settings.ts`), validated by `worker/lib/settings.ts`.
- `guests` — built-in name and email plus `answers` (JSON). Answers to *sensitive* questions are AES-256-GCM encrypted. `dedup_key` is an HMAC of the email (or of a chosen question such as a national ID), so duplicates can be found without storing identifiers in plain text. `search` holds accent-folded text for search.
- `checkins` — append-only audit trail of every scan, including rejected ones.
- `revoked_codes` — ticket codes that were replaced, so old QR codes show *Replaced ticket*.
- `certificates`, `outbox`, `assets`, `users`, `sessions`, `login_links`.

## Security

- **One secret.** All keys are derived from `APP_SECRET` with HKDF: an AES-GCM key for answers and an HMAC key for de-duplication and OAuth state.
- **Sessions** are random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie. Only their SHA-256 is stored. Roles are read from D1 on every request, so revoking access is immediate.
- **CSRF.** Besides `SameSite=Lax`, state-changing requests with a foreign `Origin` are rejected.
- **Check-in race.** `UPDATE … WHERE checked_in_at IS NULL` is atomic. The audit row is inserted in the same batch with `WHERE changes() > 0`, so ten phones scanning one ticket at the same moment produce exactly one check-in.
- **Ticket codes** are 20 characters from a 32-letter alphabet (100 bits) without I, L, O and U, so they're unguessable and easy to read aloud.
- **Public form** never overwrites an existing registration, and answers the same way whether or not someone is already registered.
- **Email sign-in links** open the web app, which POSTs the token. Mail scanners that pre-fetch links can't use them up.
- **CSV export** neutralises spreadsheet formulas.

## Request budget for a typical event

For 1,500 registrations and 1,200 check-ins:

| | Requests | D1 rows read | D1 rows written |
| --- | --- | --- | --- |
| Registrations (page load + submit) | ~4,500 | ~10k | ~6k |
| Ticket emails (QR image fetches) | ~1,500 | 0 | ~4.5k |
| Door scanning (15 phones) | ~2,000 | ~6k | ~2.5k |
| Dashboard open for 8 hours | ~1,000 | ~1.5M | 0 |
| **Total** | **~9,000** | **~1.5M** | **~13k** |

That's under 10% of the daily request limit and well within the D1 limits.
