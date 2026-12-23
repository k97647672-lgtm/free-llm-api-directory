import { decryptProviderCredential, encryptProviderCredential } from "./credential-vault.js";

const MAX_KEY_VERSIONS = 20;

export function loadProviderKeyring(env) {
  const raw = env?.PROVIDER_KEY_ENCRYPTION_KEYS;
  const activeVersionRaw = env?.PROVIDER_KEY_ACTIVE_VERSION;
  if ((raw === undefined || raw === "") && (activeVersionRaw === undefined || activeVersionRaw === "")) return null;
  if (typeof raw !== "string" || typeof activeVersionRaw !== "string") {
    throw new Error("Provider keyring configuration is incomplete");
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error("Provider keyring configuration is invalid"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.keys(parsed).length < 1 || Object.keys(parsed).length > MAX_KEY_VERSIONS) {
    throw new Error("Provider keyring configuration is invalid");
  }
  const keys = new Map();
  for (const [versionText, key] of Object.entries(parsed)) {
    const version = Number(versionText);
    if (!Number.isSafeInteger(version) || version < 1 || String(version) !== versionText ||
        typeof key !== "string" || !/^(?:[A-Za-z0-9+/]{43}=)$/.test(key)) {
      throw new Error("Provider keyring configuration is invalid");
    }
    let decoded;
    try { decoded = atob(key); } catch { throw new Error("Provider keyring configuration is invalid"); }
    if (decoded.length !== 32) throw new Error("Provider keyring configuration is invalid");
    keys.set(version, key);
  }
  const activeVersion = Number(activeVersionRaw);
  if (!Number.isSafeInteger(activeVersion) || activeVersion < 1 ||
      String(activeVersion) !== activeVersionRaw || !keys.has(activeVersion)) {
    throw new Error("Active provider key version is unavailable");
  }
  return { keys, activeVersion };
}

export async function rotateProviderCredentialEnvelope({
  envelope, ownerId, keyId, keyring, cryptoImpl = globalThis.crypto
}) {
  if (!keyring?.keys || !Number.isSafeInteger(keyring.activeVersion)) {
    throw new Error("Provider keyring is unavailable");
  }
  if (envelope?.keyVersion === keyring.activeVersion) return envelope;
  const oldKey = keyring.keys.get(envelope?.keyVersion);
  const activeKey = keyring.keys.get(keyring.activeVersion);
  if (!oldKey || !activeKey) throw new Error("Required provider key version is unavailable");
  const plaintext = await decryptProviderCredential({
    envelope, ownerId, keyId, keyEncryptionKey: oldKey,
    expectedKeyVersion: envelope.keyVersion, cryptoImpl
  });
  return encryptProviderCredential({
    plaintext, ownerId, keyId, keyEncryptionKey: activeKey,
    keyVersion: keyring.activeVersion, cryptoImpl
  });
}
