/**
 * HIS MESSAGE, SHOWN THE INSTANT HE SENDS IT, STEPS ASIDE ONCE IT IS STORED (the owner's screen, 10-12, U4: a message with
 * two photos showed twice, the stored copy naming the photos in another order, and the echo stayed under the answer).
 * Pure.
 */
/** Stored: any message of his newer than the send, whatever order it lists his files in. */
export function echoStored(pending: string | null, turns: Array<{ role: string; id: number }>, afterId: number): boolean {
  return !!pending && turns.some((t) => t.role === "user" && t.id > afterId);
}

/** The echo let go when the send settles: his words alone, or with files the line his words and files made. */
export function echoAfterSettle(pending: string | null, message: string, echo?: string): string | null {
  return pending === message || (!!echo && pending === echo) ? null : pending;
}
