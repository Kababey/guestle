# Integrations

## Registration webhook

Use any form tool instead of — or together with — the built-in registration form.

```http
POST /api/webhooks/registrations
Authorization: Bearer <WEBHOOK_SECRET>
Content-Type: application/json

{
  "Name": "Ada Lovelace",
  "Email": "ada@example.org",
  "University": "METU"
}
```

1. Set the `WEBHOOK_SECRET` secret on the Worker (`openssl rand -hex 24 | npx wrangler secret put WEBHOOK_SECRET`).
2. Send a flat JSON object per registration.

**How keys are matched.** Keys are compared case- and accent-insensitively:

- Email: `Email`, `E-mail`, `Email address`, `E-posta`, `E-posta Adresi`
- Name: `First name` + `Last name`, or a single `Name` / `Full name` / `Ad Soyad` / `İsim Soyisim` (split on the last space)
- Your questions: by the question **label** or its **field ID** (Settings → Registration)

Unknown keys are ignored and listed in the response as `ignoredKeys`, which makes setup easy to debug.

**Responses.** `201` created · `200` already registered (the record is updated, the ticket is kept) · `422` missing email or name · `401` wrong token.

Tickets follow your *When are tickets sent?* setting, exactly like registrations from the event page.

## Google Forms

`scripts/google-forms.gs` forwards every new response.

1. Create the form. Turn on **Settings → Responses → Collect email addresses**, or add an "Email" question.
2. Give the questions the same titles as in Guestle (or use the field IDs). A "Name" question is enough for first and last name.
3. **⋮ → Apps Script**, paste `scripts/google-forms.gs`, save.
4. **Project Settings → Script properties**: add `GUESTLE_URL` = `https://<your-domain>/api/webhooks/registrations` and `GUESTLE_SECRET` = your `WEBHOOK_SECRET`.
5. **Triggers → Add trigger**: function `onFormSubmit`, event source *From form*, event type *On form submit*.
6. Run `testConnection` once (and authorise). Run `sendExistingResponses` if the form already has answers.

## Tally, Typeform, Zapier, Make

Point a webhook action at the endpoint above with the `Authorization` header. Map fields so the JSON keys match your Guestle question labels. Tally and Typeform send nested JSON, so use a Zapier/Make step to flatten it, or a small Worker in front.

## Turnstile (bot protection)

1. Cloudflare dashboard → **Turnstile → Add widget** for your domain (mode: *Managed*).
2. Set `TURNSTILE_SITE_KEY` (var) and `TURNSTILE_SECRET_KEY` (secret).

The widget then appears on the registration form, and the Worker verifies every submission.

## Exports

**Guests → Export** downloads a UTF-8 CSV (opens correctly in Excel) with every answer, ticket status and check-in time. Sensitive answers are decrypted in the export, so only admins can download it.
