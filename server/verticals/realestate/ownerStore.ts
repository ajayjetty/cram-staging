/**
 * An owner's own small record, read and written (New feature 56; typed rows since G3.15b, 10-18): their approval limit and
 * his management fee for their buildings, one ownerFiles row per owner (OWNER_FILE_STORE), and their page's private address
 * (ownerPages). It was a notes row of our own JSON ("ownerfile"); scripts/copy-g3-15b-1018.ts copied those. Its own file so
 * the logic above it (owners.ts) can be checked without a database.
 */
import { eq } from "drizzle-orm";
import { ownerPages } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { OWNER_FILE_STORE } from "./entities/teamWork";
import { OWNER_PAGE_STORE } from "./entities/ownerLinks";
import { nullsStated } from "../../entities/stated";

/**
 * feePercent / feeFlat: his management fee for this owner's buildings, as he said it (the T4 questions, 10-13: "what are my
 * management fees" could not be answered with no rate kept anywhere): a percent of rent collected, or a flat dollar amount
 * a month. Never assumed; a statement with neither says so.
 */
export type OwnerFile = { contactId: number; approvalOver?: number; slug?: string; feePercent?: number; feeFlat?: number };

/** The owner's terms row, by the contact's id; null when none is kept. A failed read THROWS. */
async function termsRow(businessId: number, contactId: number) {
  const found = await OWNER_FILE_STORE.find(businessId, { contactId: [contactId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found[0] ?? null;
}

/** No database is always thrown (the desk, 10-10; every caller since G8, 10-17): a failed read is never "no limit". */
export async function readOwnerFile(businessId: number, contactId: number): Promise<OwnerFile> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const row = await termsRow(businessId, contactId);
  const page = await pageOf(businessId, contactId);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const f = row?.facts ?? {};
  return {
    contactId,
    ...(n(f.approvalOver) !== undefined ? { approvalOver: n(f.approvalOver) } : {}),
    ...(n(f.feePercent) !== undefined ? { feePercent: n(f.feePercent) } : {}),
    ...(n(f.feeFlat) !== undefined ? { feeFlat: n(f.feeFlat) } : {}),
    ...(page?.slug ? { slug: page.slug } : {}),
  };
}

/** The owner's terms written as the file holds them (a figure left off is taken off), through OWNER_FILE_STORE, one line per change. */
export async function saveOwnerFile(businessId: number, file: OwnerFile): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const facts = { approvalOver: file.approvalOver ?? null, feePercent: file.feePercent ?? null, feeFlat: file.feeFlat ?? null };
  const row = await termsRow(businessId, file.contactId);
  if (!row) {
    const given = Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null));
    if (Object.keys(given).length) {
      const w = await OWNER_FILE_STORE.create(businessId, { contactId: file.contactId, ...given });
      if (!w.ok) throw new Error(w.refused);
    }
  } else {
    const moved = Object.fromEntries(Object.entries(facts).filter(([k, v]) => (row.facts[k] ?? null) !== v));
    if (Object.keys(moved).length) {
      const w = await OWNER_FILE_STORE.update(businessId, row.id, moved, { clear: nullsStated(moved) });
      if (!w.ok) throw new Error(w.refused);
    }
  }
  // The page's address is found by its own row (g10c): written once per owner, never changed, through its store.
  if (file.slug && !(await pageOf(businessId, file.contactId))) {
    const w = await OWNER_PAGE_STORE.create(businessId, { contactId: file.contactId, slug: file.slug }, { op: "owner_page" });
    if (!w.ok) throw new Error(w.refused);
  }
}

/** The owner's page address, by the contact's id, through its store; null when none is kept. A failed read THROWS. */
async function pageOf(businessId: number, contactId: number): Promise<{ id: number; slug: string } | null> {
  const found = await OWNER_PAGE_STORE.find(businessId, { contactId: [contactId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found[0] ? { id: found[0].id, slug: String(found[0].facts.slug) } : null;
}

/** The owner a page's address belongs to, by the slug's own typed row (ownerPages, g10c); their file is read by the contact's id. */
export async function ownerFileBySlug(slug: string): Promise<(OwnerFile & { businessId: number }) | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [page] = await db.select({ businessId: ownerPages.businessId, contactId: ownerPages.contactId }).from(ownerPages).where(eq(ownerPages.slug, slug)).limit(1);
  if (!page) return null;
  const file = await readOwnerFile(page.businessId, page.contactId);
  return { ...file, slug, contactId: page.contactId, businessId: page.businessId };
}
