const ALGORITHM = "AES-GCM";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const MAX_CREDENTIAL_BYTES = 16 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error("Invalid base64 value");
  }
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function associatedData(ownerId, keyId, version, purpose) {
  if (![ownerId, keyId].every(value => typeof value === "string" && value.length > 0 && value.length <= 256)) {
    throw new Error("Invalid credential ownership context");
  }
  return encoder.encode(`free-llm-api-directory|provider-key|v${version}|${purpose}|${ownerId}|${keyId}`);
}

function parseEncryptionKey(value) {
  const bytes = fromBase64(value);
  if (bytes.byteLength !== KEY_BYTES) throw new Error("Encryption key must be exactly 32 bytes");
  return bytes;
}

async function importAesKey(subtle, raw, usages) {
  return subtle.importKey("raw", raw, { name: ALGORITHM }, false, usages);
}

/**
 * Encrypts a provider credential using a random per-record DEK, then wraps
 * that DEK with the Worker-secret-backed KEK. The caller must persist only
 * the returned envelope; never log the plaintext or key material.
 */
export async function encryptProviderCredential({
  plaintext,
  ownerId,
  keyId,
  keyEncryptionKey,
  keyVersion = 1,
  cryptoImpl = globalThis.crypto
}) {
  if (typeof plaintext !== "string" || plaintext.length === 0) throw new Error("Credential must be a non-empty string");
  if (encoder.encode(plaintext).byteLength > MAX_CREDENTIAL_BYTES) throw new Error("Credential exceeds the 16 KiB limit");
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new Error("Invalid encryption key version");
  if (!cryptoImpl?.subtle || typeof cryptoImpl.getRandomValues !== "function") throw new Error("Web Crypto is unavailable");

  const kekBytes = parseEncryptionKey(keyEncryptionKey);
  const dekBytes = cryptoImpl.getRandomValues(new Uint8Array(KEY_BYTES));
  const credentialIv = cryptoImpl.getRandomValues(new Uint8Array(IV_BYTES));
  const wrappedDekIv = cryptoImpl.getRandomValues(new Uint8Array(IV_BYTES));
  let plaintextBytes;

  try {
    const kek = await importAesKey(cryptoImpl.subtle, kekBytes, ["encrypt"]);
    const dek = await importAesKey(cryptoImpl.subtle, dekBytes, ["encrypt"]);
    plaintextBytes = encoder.encode(plaintext);
    const ciphertext = await cryptoImpl.subtle.encrypt(
      { name: ALGORITHM, iv: credentialIv, additionalData: associatedData(ownerId, keyId, keyVersion, "credential"), tagLength: 128 },
      dek,
      plaintextBytes
    );
    const wrappedDek = await cryptoImpl.subtle.encrypt(
      { name: ALGORITHM, iv: wrappedDekIv, additionalData: associatedData(ownerId, keyId, keyVersion, "dek"), tagLength: 128 },
      kek,
      dekBytes
    );
    return {
      algorithm: "AES-256-GCM",
      keyVersion,
      ciphertext: toBase64(new Uint8Array(ciphertext)),
      ciphertextIv: toBase64(credentialIv),
      wrappedDek: toBase64(new Uint8Array(wrappedDek)),
      wrappedDekIv: toBase64(wrappedDekIv)
    };
  } finally {
    plaintextBytes?.fill(0);
    kekBytes.fill(0);
    dekBytes.fill(0);
  }
}

/** Decrypts only when the original owner, key ID and key version are supplied. */
export async function decryptProviderCredential({
  envelope,
  ownerId,
  keyId,
  keyEncryptionKey,
  expectedKeyVersion = 1,
  cryptoImpl = globalThis.crypto
}) {
  if (!envelope || envelope.algorithm !== "AES-256-GCM" ||
      envelope.keyVersion !== expectedKeyVersion ||
      !Number.isSafeInteger(expectedKeyVersion) || expectedKeyVersion < 1) {
    throw new Error("Unsupported credential envelope");
  }
  if (!cryptoImpl?.subtle) throw new Error("Web Crypto is unavailable");

  const kekBytes = parseEncryptionKey(keyEncryptionKey);
  let dekBytes;
  try {
    const kek = await importAesKey(cryptoImpl.subtle, kekBytes, ["decrypt"]);
    const wrappedDek = fromBase64(envelope.wrappedDek);
    const wrappedDekIv = fromBase64(envelope.wrappedDekIv);
    const ciphertext = fromBase64(envelope.ciphertext);
    const ciphertextIv = fromBase64(envelope.ciphertextIv);
    if (wrappedDekIv.byteLength !== IV_BYTES || ciphertextIv.byteLength !== IV_BYTES) {
      throw new Error("Invalid credential envelope");
    }

    const rawDek = await cryptoImpl.subtle.decrypt(
      { name: ALGORITHM, iv: wrappedDekIv, additionalData: associatedData(ownerId, keyId, expectedKeyVersion, "dek"), tagLength: 128 },
      kek,
      wrappedDek
    );
    dekBytes = new Uint8Array(rawDek);
    if (dekBytes.byteLength !== KEY_BYTES) throw new Error("Invalid credential envelope");

    const dek = await importAesKey(cryptoImpl.subtle, dekBytes, ["decrypt"]);
    const plaintext = await cryptoImpl.subtle.decrypt(
      { name: ALGORITHM, iv: ciphertextIv, additionalData: associatedData(ownerId, keyId, expectedKeyVersion, "credential"), tagLength: 128 },
      dek,
      ciphertext
    );
    return decoder.decode(plaintext);
  } catch {
    // Do not leak crypto/provider details through API errors.
    throw new Error("Credential decryption failed");
  } finally {
    kekBytes.fill(0);
    dekBytes?.fill(0);
  }
}
