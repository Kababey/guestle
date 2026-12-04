# Contributing to Guestle

Thanks for helping! Guestle is meant to stay small, understandable and free to run, so a few principles guide changes:

1. **It must fit the Cloudflare Workers Free plan.** Watch CPU time (10 ms per request), outbound requests (50 per request) and D1 reads. See [docs/architecture.md](docs/architecture.md).
2. **No event-specific code.** Anything one organisation might want differently belongs in Settings (`shared/settings.ts`).
3. **Few dependencies.** Prefer a small function over a new package.

## Setup

```bash
npm install
cp .dev.vars.example .dev.vars    # set APP_SECRET, OWNER_EMAILS=owner@example.com, DEV_LOGIN=true
npm run db:migrate
npm run dev
npm run seed                      # optional demo data
```

Sign in at <http://localhost:5173/login> with the *Local development login*.

Before opening a pull request:

```bash
npm run check    # type-check, translation check, unit tests
npm run build
```

## Database changes

Add a new numbered file to `migrations/` (never edit an applied one) and run `npm run db:migrate`. Keep migrations additive where possible so older Worker versions keep working during deploys.

## Adding a setting

1. Add the field and its default to `Settings` / `DEFAULT_SETTINGS` in `shared/settings.ts`.
2. Validate it in `sanitizeSettings` (`worker/lib/settings.ts`).
3. Add the control to `src/pages/admin/SettingsPage.tsx`.

Stored settings are merged with defaults, so existing installs pick up the new option automatically.

## Translations

UI and email strings are written in English and wrapped in `t('…')`. The English text is the key.

To add a language, e.g. German:

1. Copy `shared/locales/tr.ts` to `shared/locales/de.ts`, rename the export to `de`, and translate the values. Keep `{placeholders}` unchanged.
2. Register it in `shared/i18n.ts` (`dictionaries` and `LOCALES`) and add the code to the `Locale` type in `shared/settings.ts`.
3. Run `npm run i18n:check`. It lists missing translations and mismatched placeholders.

When you add a new string anywhere, add its translations too. CI runs the same check.

## Code style

- TypeScript strict mode, no `any`.
- UI components live in `src/components/ui.tsx` and use the semantic colour tokens (`bg-surface`, `text-muted`, `bg-brand` …), so dark mode and branding keep working.
- Every user-provided value in emails goes through `esc()`.
- Keep comments for the *why*.
