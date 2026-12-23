from pathlib import Path
import sqlite3

migration = Path("migrations/0001_platform_identity_and_provider_keys.sql").read_text(encoding="utf-8")
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
db.executescript(migration)

expected = {"accounts", "sessions", "auth_rate_limits", "auth_flows", "api_tokens", "provider_keys"}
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
print("D1 migration schema passed: expected tables, account ownership and encrypted-key columns verified.")
