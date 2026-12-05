// Decision 53: the Google refresh token is stored encrypted (AES-256-GCM, key = TOKEN_ENCRYPTION_KEY, 32 bytes in
// base64). Stored form: "v1:<iv>:<tag>:<ciphertext>", each part base64 (checked by the migration's format check).
// A random 12-byte IV per encryption; the GCM tag makes a changed or foreign value fail instead of decrypting to junk.
// Never log the token, the key or the stored value.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

/** The 32-byte key from its base64 text; throws (without echoing it) when it is not 32 bytes. */
export function parseKey(base64Key) {
  const key = Buffer.from(base64Key ?? "", "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes in base64.");
  return key;
}

export function encryptToken(plain, base64Key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", parseKey(base64Key), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function decryptToken(stored, base64Key) {
  const [version, iv, tag, data] = String(stored).split(":");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Unknown encrypted token format.");
  const decipher = createDecipheriv("aes-256-gcm", parseKey(base64Key), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}
