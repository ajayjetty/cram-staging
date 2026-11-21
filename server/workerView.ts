/**
 * What a worker is allowed to see.
 *
 * Handlers are passed the business row. The row carries live Google OAuth tokens
 * (`gmbAccessToken`, `gmbRefreshToken`), the receptionist's phone configuration and the
 * whole knowledge base, and every call site was casting it to `any` so the compiler
 * stopped asking questions.
 *
 * Nothing today prints those into a prompt. That is not the same as nothing ever doing
 * it: one `JSON.stringify(biz)` in a debug line, or one prompt that says "here is
 * everything we know about the business", and a live refresh token goes to a model
 * provider and into their logs. The fix is that the worker is never given it.
 *
 * So a worker gets a VIEW: the fields it needs to write in the owner's voice about the
 * owner's business, and nothing else. Adding a field here should feel like a decision,
 * which is why the list is written out rather than derived by omission.
 */
import { voiceProfileOf, type VoiceColumns } from "./voiceProfile";

/** Everything a document or campaign worker may read about the business. */
export type WorkerView = {
  id: number;
  name: string;
  industry?: string | null;
  vertical?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  timezone?: string | null;
  description?: string | null;
  /** How the business sounds. See server/voiceProfile.ts. */
  voiceProfile?: unknown;
  /** Brand kit, for anything that renders. */
  logoUrl?: string | null;
  brandColorPrimary?: string | null;
  brandColorSecondary?: string | null;
  brandStyleNotes?: string | null;
};

/**
 * Deliberately a whitelist, never a blacklist.
 *
 * A blacklist is wrong the day somebody adds a column: a new secret is exposed until
 * somebody remembers to exclude it, and nobody remembers. A whitelist is wrong in the
 * safe direction, because a new field is simply absent until someone decides a worker
 * needs it.
 */
export function workerView(biz: Record<string, unknown> | null | undefined): WorkerView {
  const b = (biz ?? {}) as Record<string, unknown>;
  const str = (k: string): string | null => {
    const v = b[k];
    return typeof v === "string" && v.trim() ? v : null;
  };
  return {
    id: typeof b.id === "number" ? b.id : 0,
    name: str("name") ?? "",
    industry: str("industry"),
    vertical: str("vertical"),
    address: str("address"),
    city: str("city"),
    state: str("state"),
    website: str("website"),
    phone: str("phone"),
    email: str("email"),
    timezone: str("timezone"),
    description: str("description"),
    // The voice as one profile, built from its typed columns (0045), the shape a worker has always read.
    voiceProfile: voiceProfileOf(b as VoiceColumns),
    logoUrl: str("logoUrl"),
    brandColorPrimary: str("brandColorPrimary"),
    brandColorSecondary: str("brandColorSecondary"),
    brandStyleNotes: str("brandStyleNotes"),
  };
}

