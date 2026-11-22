/**
 * A SCREEN WHOSE LOAD FAILED SAYS SO, AND NEVER THAT THE ACCOUNT IS EMPTY (the pictures of 10-10: with the
 * connection cut, Deals said "No deals yet", Customers "Nobody on file yet", Properties "No buildings on file yet",
 * and so on across eight screens: a failed load read as a book with nothing in it). One line, the same words
 * Today, Clients and Team already used. Nothing of why it failed: that is ours.
 */
export const notReadSaid = (what: string): string => `${what} could not be read just now. Try again in a moment.`;

export function NotRead({ what, center }: { what: string; center?: boolean }) {
  return <div role="status" className={`${center ? "py-16 text-center" : "py-12"} text-[13px] opacity-75`}>{notReadSaid(what)}</div>;
}
