import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptProviderCredential, decryptProviderCredential } from "./credential-vault.js";
import { loadProviderKeyring, rotateProviderCredentialEnvelope } from "./keyring.js";

const key1 = Buffer.alloc(32, 11).toString("base64");
const key2 = Buffer.alloc(32, 22).toString("base64");
const cryptoImpl = webcrypto;

test("loads a versioned keyring and rejects incomplete or unsafe configuration", () => {
  const keyring = loadProviderKeyring({
    PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "1": key1, "2": key2 }),
    PROVIDER_KEY_ACTIVE_VERSION: "2"
  });
  assert.equal(keyring.activeVersion, 2);
  assert.equal(keyring.keys.get(1), key1);
  assert.equal(loadProviderKeyring({}), null);
  assert.throws(() => loadProviderKeyring({ PROVIDER_KEY_ACTIVE_VERSION: "2" }));
  assert.throws(() => loadProviderKeyring({
    PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "1": key1 }),
    PROVIDER_KEY_ACTIVE_VERSION: "2"
  }));
  assert.throws(() => loadProviderKeyring({
    PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "01": key1 }),
    PROVIDER_KEY_ACTIVE_VERSION: "1"
  }));
});

test("rotates an envelope to the active KEK without changing its owner binding", async () => {
  const context = { ownerId: "account-1", keyId: "key-1", cryptoImpl };
  const oldEnvelope = await encryptProviderCredential({
    ...context, plaintext: "provider-secret", keyEncryptionKey: key1, keyVersion: 1
  });
  const keyring = { keys: new Map([[1, key1], [2, key2]]), activeVersion: 2 };
  const rotated = await rotateProviderCredentialEnvelope({
    ...context, envelope: oldEnvelope, keyring
  });
  assert.equal(rotated.keyVersion, 2);
  assert.equal(await decryptProviderCredential({
    ...context, envelope: rotated, keyEncryptionKey: key2, expectedKeyVersion: 2
  }), "provider-secret");
  await assert.rejects(decryptProviderCredential({
    ...context, envelope: rotated, keyEncryptionKey: key1, expectedKeyVersion: 2
  }));
  await assert.rejects(rotateProviderCredentialEnvelope({
    ...context, envelope: oldEnvelope, keyring: { keys: new Map([[2, key2]]), activeVersion: 2 }
  }));
});

test("does not rotate an envelope that already uses the active version", async () => {
  const context = { ownerId: "account-1", keyId: "key-1", cryptoImpl };
  const envelope = await encryptProviderCredential({
    ...context, plaintext: "secret", keyEncryptionKey: key2, keyVersion: 2
  });
  const result = await rotateProviderCredentialEnvelope({
    ...context, envelope, keyring: { keys: new Map([[2, key2]]), activeVersion: 2 }
  });
  assert.equal(result, envelope);
});
