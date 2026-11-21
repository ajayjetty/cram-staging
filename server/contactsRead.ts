/**
 * HIS CONTACTS, READ SO THAT A FAILED READ IS NEVER "NOBODY BY THAT NAME" (the desk, 10-10; the sweep's second
 * reader).
 *
 * A tool that puts a person on something looks in his contacts first: found, that contact is used; not found, a
 * new one is made. The list fails loudly by itself, and each tool softened the failure by hand, so a read that
 * failed came back as an empty list: the person "was not in his contacts", and a SECOND contact of the same name
 * was made and used. This is the one read for a tool that writes on the answer: it throws when the list cannot
 * be read, and the tool writes nothing and says so.
 *
 * The reader everyone else calls (getCustomersByBusinessId) is unchanged. For a path that SENDS, the reader is
 * contactsForSending (optOuts.ts), which also refuses with no database. Shared by every business's tools.
 */
import { getCustomersByBusinessId } from "./db";

/** His contacts, as the everyday reader gives them. A read that fails is thrown. */
export async function contactsRead<T = { id: number; name: string; email?: string | null; phone?: string | null }>(businessId: number): Promise<T[]> {
  return (await getCustomersByBusinessId(businessId)) as unknown as T[];
}

/** Said in place of a write when his contacts could not be read: `nothing` is what was not done ("nobody was added"). */
export const contactsNotRead = (nothing: string): string => `Your contacts could not be read just now, so ${nothing}.`;

/** The same failure, for our log. */
export const logContactsNotRead = (where: string, businessId: number, e: unknown): void =>
  console.error(`[${where}] biz=${businessId}: the contacts could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
