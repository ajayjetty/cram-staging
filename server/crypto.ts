/**
 * Symmetric encryption for secrets we must store at rest, today: the OAuth access /
 * refresh tokens for a business's own Meta / Google **ad account** (server/adPlatforms).
 *
 * AES-256-GCM (authenticated: tampering fails to decrypt rather than silently returning
 * garbage). Format: `v1:<iv-b64>:<tag-b64>:<ciphertext-b64>`, versioned so the scheme
 * can be rotated later without guessing.
 *
 * Key resolution (never hardcode a key, never log a token):
 *   AD_TOKEN_ENC_KEY  → use it (any length; hashed to 32 bytes)
 *   else JWT_SECRET   → derive, so a deploy that already has a strong JWT secret works
 * A dev key exists ONLY so local dev runs keyless; it is refused in production.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const PREFIX = "v1";

function key(): Buffer {
  const raw = process.env.AD_TOKEN_ENC_KEY || process.env.JWT_SECRET || "";
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("No AD_TOKEN_ENC_KEY / JWT_SECRET set, refusing to store ad tokens in production.");
    }
    return createHash("sha256").update("dev-only-insecure-key").digest();
  }
  // Hash to exactly 32 bytes so any secret length works.
  return createHash("sha256").update(raw).digest();
}

/** Encrypt a secret for storage. Returns null for empty input (so optional tokens stay null). */
export function encryptSecret(plain: string | null | undefined): string | null {
  if (!plain) return null;
  const iv = randomBytes(12); // 96-bit nonce, the GCM standard
  const c = createCipheriv(ALGO, key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

/** Decrypt a stored secret. Returns null when absent or unreadable (never throws at callers). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  try {
    const [v, ivB64, tagB64, ctB64] = stored.split(":");
    if (v !== PREFIX || !ivB64 || !tagB64 || !ctB64) return null;
    const d = createDecipheriv(ALGO, key(), Buffer.from(ivB64, "base64"));
    d.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([d.update(Buffer.from(ctB64, "base64")), d.final()]).toString("utf8");
  } catch {
    return null; // wrong key or tampered payload
  }
}
