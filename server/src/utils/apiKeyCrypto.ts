import crypto from "crypto";

/**
 * Recoverable encryption for issued API keys.
 *
 * API keys are stored two ways: a SHA-256 hash (`keyHash`) for O(1) auth
 * lookups, and an AES-256-GCM ciphertext (`keyEnc`) so the full plaintext can
 * be shown to the seller (view/copy) and admin (issue/regenerate).
 *
 * The 32-byte AES key is derived from the app's JWT secret (`JWT_SECRET`) —
 * the same secret already trusted for signing access tokens — so no new secret
 * needs to be provisioned. Ciphertext is serialised as `ivHex:tagHex:cipherHex`.
 */

const ALGO = "aes-256-gcm";

/** Derive a stable 32-byte key from the app's JWT secret. */
function deriveKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured — cannot encrypt API keys");
  return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypt a plaintext API key. Returns `ivHex:tagHex:cipherHex`. */
export function encryptApiKey(plaintext: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypt a stored ciphertext back to the plaintext API key.
 * Returns null if the input is empty/legacy or cannot be decrypted.
 */
export function decryptApiKey(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const parts = enc.split(":");
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, cipherHex] = parts;
    const key = deriveKey();
    const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}
