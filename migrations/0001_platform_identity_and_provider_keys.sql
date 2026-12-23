-- Initial platform schema. This migration is additive and is not applied automatically.
-- No plaintext provider credentials or bearer tokens are stored in this schema.

-- Cloudflare D1 enforces foreign keys by default; do not toggle the pragma inside a migration transaction.

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  auth_issuer TEXT NOT NULL,
  auth_subject TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (auth_issuer, auth_subject)
);

-- Opaque browser sessions: only a SHA-256 token hash is persisted.
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  session_token_hash BLOB NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_account_active
  ON sessions(account_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash BLOB NOT NULL UNIQUE,
  label TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_account_active
  ON api_tokens(account_id, revoked_at);

CREATE TABLE IF NOT EXISTS provider_keys (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  label TEXT NOT NULL,
  algorithm TEXT NOT NULL CHECK (algorithm = 'AES-256-GCM'),
  encryption_version INTEGER NOT NULL CHECK (encryption_version > 0),
  ciphertext BLOB NOT NULL,
  ciphertext_iv BLOB NOT NULL CHECK (length(ciphertext_iv) = 12),
  wrapped_dek BLOB NOT NULL,
  wrapped_dek_iv BLOB NOT NULL CHECK (length(wrapped_dek_iv) = 12),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_verified_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_provider_keys_account
  ON provider_keys(account_id, provider_id);
