/**
 * A NOTICE TO THE TEAM THAT RUNS THIS INSTALL (not to any account's contacts).
 *
 * Every notice is written to the server log. When email is set up and SUPPORT_EMAIL names the team's inbox, it is also
 * mailed there, as one of the app's own mails (sendDoor.ts sendOwnMail: its address is fixed in code, so it can never
 * reach a contact). Returns true only when the mail was handed to the provider; false when it was logged only.
 *
 * This replaces a notification service of a hosting vendor the project no longer uses.
 */
import { TRPCError } from "@trpc/server";

export type NotificationPayload = {
  title: string;
  content: string;
};

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

export async function notifyOwner(payload: NotificationPayload): Promise<boolean> {
  if (!isNonEmptyString(payload?.title)) throw new TRPCError({ code: "BAD_REQUEST", message: "Notification title is required." });
  if (!isNonEmptyString(payload?.content)) throw new TRPCError({ code: "BAD_REQUEST", message: "Notification content is required." });
  const title = payload.title.trim(), content = payload.content.trim();
  console.log(`[Notice to the team] ${title}\n${content.slice(0, 2000)}`);
  // Only to an inbox the builder named: with none set there is nowhere of theirs to mail it.
  if (!(process.env.SUPPORT_EMAIL ?? "").trim()) return false;
  try {
    const { sendOwnMail } = await import("../sendDoor");
    const sent = await sendOwnMail({ kind: "team" }, { subject: title.slice(0, 200), text: content });
    return !!sent.success;
  } catch (e) {
    console.warn(`[Notice to the team] logged only, the mail did not go: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return false;
  }
}
