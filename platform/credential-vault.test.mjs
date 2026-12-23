import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptProviderCredential, decryptProviderCredential } from "./credential-vault.js";

const cryptoImpl = webcrypto;
const keyEncryptionKey = Buffer.alloc(32, 7).toString("base64");
const context = { ownerId: "account-1", keyId: "provider-key-1", keyEncryptionKey, cryptoImpl };

test("encrypts and decrypts a provider credential", async () => {
  const envelope = await encryptProviderCredential({ ...context, plaintext: "provider-secret-value" });
  assert.equal(envelope.algorithm, "AES-256-GCM");
  assert.equal(envelope.keyVersion, 1);
  assert.equal(await decryptProviderCredential({ ...context, envelope }), "provider-secret-value");
  assert.equal(JSON.stringify(envelope).includes("provider-secret-value"), false);
});

test("uses fresh nonces and data keys for each encryption", async () => {
  const first = await encryptProviderCredential({ ...context, plaintext: "same-secret" });
  const second = await encryptProviderCredential({ ...context, plaintext: "same-secret" });
  assert.notEqual(first.ciphertextIv, second.ciphertextIv);
  assert.notEqual(first.wrappedDekIv, second.wrappedDekIv);
  assert.notEqual(first.ciphertext, second.ciphertext);
});

test("rejects decryption under a different owner or key ID", async () => {
  const envelope = await encryptProviderCredential({ ...context, plaintext: "secret" });
  await assert.rejects(
    decryptProviderCredential({ ...context, ownerId: "account-2", envelope }),
    /Credential decryption failed/
  );
  await assert.rejects(
    decryptProviderCredential({ ...context, keyId: "different-key", envelope }),
    /Credential decryption failed/
  );
});

test("rejects tampered ciphertext", async () => {
  const envelope = await encryptProviderCredential({ ...context, plaintext: "secret" });
  const bytes = Buffer.from(envelope.ciphertext, "base64");
  bytes[0] ^= 1;
  const tampered = { ...envelope, ciphertext: bytes.toString("base64") };
  await assert.rejects(
    decryptProviderCredential({ ...context, envelope: tampered }),
    /Credential decryption failed/
  );
});

test("rejects wrong key versions and malformed encryption keys", async () => {
  const envelope = await encryptProviderCredential({ ...context, plaintext: "secret" });
  await assert.rejects(
    decryptProviderCredential({ ...context, envelope, expectedKeyVersion: 2 }),
    /Unsupported credential envelope/
  );
  await assert.rejects(
    encryptProviderCredential({ ...context, keyEncryptionKey: "not-a-key", plaintext: "secret" }),
    /Invalid base64 value/
  );
});

test("rejects empty and oversized credentials", async () => {
  await assert.rejects(
    encryptProviderCredential({ ...context, plaintext: "" }),
    /non-empty/
  );
  await assert.rejects(
    encryptProviderCredential({ ...context, plaintext: "x".repeat(17 * 1024) }),
    /16 KiB/
  );
});
