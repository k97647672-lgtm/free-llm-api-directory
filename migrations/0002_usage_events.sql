-- Additive usage ledger for the optional, explicitly enabled inference endpoint.
-- Never store prompts, completions, provider credentials, or raw upstream errors.
CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  api_token_id TEXT REFERENCES api_tokens(id) ON DELETE SET NULL,
  provider_key_id TEXT REFERENCES provider_keys(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'upstream_rejected', 'upstream_unavailable', 'invalid_response')),
  upstream_status INTEGER CHECK (upstream_status IS NULL OR (upstream_status >= 100 AND upstream_status <= 599)),
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_usage_events_account_created ON usage_events(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_events_token_created ON usage_events(api_token_id, created_at);
