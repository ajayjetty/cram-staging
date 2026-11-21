/**
 * ONE CONNECTION ON THE CONNECTIONS SCREEN (New feature 84): what it brings in, where it stands,
 * and the one thing to press. Shared by the server, the web and the phone.
 */
export type ConnectionState = "connected" | "some" | "none" | "not_available" | "coming";
export type Connection = {
  key: string;
  label: string;
  /** What it brings in, one short line. */
  brings: string;
  state: ConnectionState;
  /** Where it stands, in plain words: "Connected", "214 customers on file", "Not set up on our side yet". */
  detail: string;
  /** The one thing to press: a page in the app, a link, or a sentence said in the chat. None when there is nothing to press yet. */
  action?: { label: string; go?: string; href?: string; say?: string };
};
