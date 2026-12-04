-- Guestle schema (Cloudflare D1 / SQLite)
-- Timestamps are ISO-8601 UTC strings.

-- ── Staff accounts ─────────────────────────────────────────────────────────────
-- owner: everything, including promoting admins. admin: runs the event.
-- staff: scans tickets and searches the guest list.
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT,
  avatar_url    TEXT,
  role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'admin', 'staff')),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at  TEXT
);
CREATE INDEX idx_users_status ON users (status);

-- Session tokens are random; only their SHA-256 is stored.
CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- One-time email sign-in links (hashed).
CREATE TABLE login_links (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL COLLATE NOCASE,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_login_links_email ON login_links (email, created_at);

-- ── Event configuration (JSON documents edited from the admin panel) ──────────
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Small uploaded files (logo, certificate background). D1 rows hold up to 2 MB.
CREATE TABLE assets (
  key           TEXT PRIMARY KEY CHECK (key IN ('logo', 'certificate')),
  content_type  TEXT NOT NULL,
  data          BLOB NOT NULL,
  etag          TEXT NOT NULL,
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Guests ─────────────────────────────────────────────────────────────────────
CREATE TABLE guests (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,            -- secret ticket code inside the QR
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL DEFAULT '',
  email           TEXT NOT NULL COLLATE NOCASE,
  answers         TEXT NOT NULL DEFAULT '{}',      -- custom form fields; sensitive ones encrypted
  dedup_key       TEXT UNIQUE,                     -- HMAC of the field used to detect duplicates
  search          TEXT NOT NULL DEFAULT '',        -- accent-folded "first last email code" for LIKE search
  source          TEXT NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'webhook', 'import', 'manual')),
  checked_in_at   TEXT,
  checked_in_by   TEXT REFERENCES users (id) ON DELETE SET NULL,
  ticket_status   TEXT NOT NULL DEFAULT 'pending' CHECK (ticket_status IN ('pending', 'queued', 'sent', 'failed')),
  ticket_sent_at  TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_guests_email ON guests (email);
CREATE INDEX idx_guests_checked_in ON guests (checked_in_at);
CREATE INDEX idx_guests_ticket_status ON guests (ticket_status);
CREATE INDEX idx_guests_created ON guests (created_at);

-- Ticket codes that were replaced, so old QR codes are rejected with a clear reason.
CREATE TABLE revoked_codes (
  code        TEXT PRIMARY KEY,
  guest_id    TEXT REFERENCES guests (id) ON DELETE CASCADE,
  revoked_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Append-only audit trail of every scan and manual action.
CREATE TABLE checkins (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  guest_id    TEXT REFERENCES guests (id) ON DELETE SET NULL,
  user_id     TEXT REFERENCES users (id) ON DELETE SET NULL,
  action      TEXT NOT NULL CHECK (action IN ('checked_in', 'undone', 'duplicate', 'revoked', 'unknown')),
  method      TEXT NOT NULL DEFAULT 'scan' CHECK (method IN ('scan', 'manual')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_checkins_created ON checkins (created_at);
CREATE INDEX idx_checkins_guest ON checkins (guest_id);

-- ── Certificates ───────────────────────────────────────────────────────────────
-- Issued to checked-in guests or to anyone added by hand. Rendered in the
-- recipient's browser at /c/<id>, which also serves as a verification page.
CREATE TABLE certificates (
  id          TEXT PRIMARY KEY,
  guest_id    TEXT UNIQUE REFERENCES guests (id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  email       TEXT NOT NULL COLLATE NOCASE,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'sent', 'failed')),
  sent_at     TEXT,
  created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_certificates_status ON certificates (status);

-- ── Email outbox ───────────────────────────────────────────────────────────────
-- Bulk sends are queued here and drained by the cron trigger in small batches,
-- which keeps every invocation inside the Free plan's subrequest limit.
CREATE TABLE outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('ticket', 'certificate')),
  ref_id      TEXT NOT NULL,
  to_email    TEXT NOT NULL,
  base_url    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'failed')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  provider_id TEXT,
  created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at     TEXT
);
CREATE INDEX idx_outbox_status ON outbox (status, id);
CREATE INDEX idx_outbox_sent ON outbox (sent_at);
CREATE INDEX idx_outbox_ref ON outbox (ref_id, kind);
