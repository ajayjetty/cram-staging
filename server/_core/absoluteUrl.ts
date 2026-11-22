import { ENV } from "./env";

/** A link as a whole address: one already whole is left as it is; a path gets this server's own address. */
export function absoluteUrl(url: string): string {
  // parse-only: URL syntax
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  // parse-only: URL syntax
  return `${ENV.appUrl.replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}
