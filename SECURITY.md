# Security policy

Guestle stores personal data for event organisers, so we take security reports seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) on this repository instead. Include steps to reproduce and the impact you expect.

You'll get an acknowledgement within a few days. Once a fix is released, we'll credit you in the release notes unless you prefer otherwise.

## Scope

In scope: the Worker API, authentication and sessions, access control between roles, the handling of sensitive answers, the webhook and the email templates.

Out of scope: your own Cloudflare account configuration, email provider settings, and social engineering.

## For operators

- Use a long random `APP_SECRET` and never commit it. Changing it makes encrypted answers unreadable and signs everyone out.
- Keep `OWNER_EMAILS` to the people who should have full control.
- Approve staff accounts deliberately, and revoke them after the event (**Team → Revoke**).
- `DEV_LOGIN` only works on `localhost`, but don't set it in production anyway.
- Delete personal data when you no longer need it (see [docs/deploy.md](docs/deploy.md#after-the-event)).
