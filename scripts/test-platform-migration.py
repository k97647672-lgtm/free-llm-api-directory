from pathlib import Path
import sqlite3

migration = Path("migrations/0001_platform_identity_and_provider_keys.sql").read_text(encoding="utf-8")
usage_migration = Path("migrations/0002_usage_events.sql").read_text(encoding="utf-8")
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
db.executescript(migration)
db.executescript(usage_migration)

expected = {"accounts", "sessions", "auth_rate_limits", "auth_flows", "api_tokens", "provider_keys", "usage_events"}
actual = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
missing = expected - actual
assert not missing, f"Missing migration tables: {sorted(missing)}"

account_id = "account-test"
db.execute(
    "INSERT INTO accounts (id, auth_issuer, auth_subject, email, email_verified_at) VALUES (?, ?, ?, ?, ?)",
    (account_id, "https://identity.example/auth/v1", "subject-test", "user@example.com", "2026-12-23T00:00:00Z"),
)
db.execute(
    "INSERT INTO sessions (id, account_id, session_token_hash, expires_at) VALUES (?, ?, ?, ?)",
    ("session-test", account_id, "a" * 64, "2027-01-01T00:00:00Z"),
)
try:
    db.execute(
        "INSERT INTO sessions (id, account_id, session_token_hash, expires_at) VALUES (?, ?, ?, ?)",
        ("orphan-session", "missing-account", "b" * 64, "2027-01-01T00:00:00Z"),
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Account foreign-key constraint did not reject an orphan session")

provider_columns = {row[1] for row in db.execute("PRAGMA table_info(provider_keys)")}
assert "ciphertext" in provider_columns and "wrapped_dek" in provider_columns
assert "plaintext" not in provider_columns and "api_key" not in provider_columns
usage_columns = {row[1] for row in db.execute("PRAGMA table_info(usage_events)")}
assert {"account_id", "api_token_id", "provider_key_id", "provider_id", "model_id", "status", "latency_ms", "input_tokens", "output_tokens"} <= usage_columns
assert not {"prompt", "completion", "response_body", "api_key", "credential"} & usage_columns
print("D1 migrations passed: account ownership, encrypted-key columns and redacted usage ledger verified.")
