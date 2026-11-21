/**
 * IS THIS AN ADDRESS ON THE PUBLIC INTERNET? Asked before the server fetches a page for an
 * owner (their website, a sitemap it names, a page opened in the headless browser).
 *
 * The address is the owner's to type, and a site's own robots.txt and sitemaps name more. With
 * no check, "http://localhost:3000", a private-range host or the cloud's metadata address
 * (169.254.169.254) was fetched from inside our own network and its text could come back as
 * "facts" (found by review of the Testing merge, 10-01). Only http and https, never a
 * loopback, private, link-local or internal name. A name that does not resolve at all is let
 * through: there is nothing there to reach, and the fetch fails by itself.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";

/** A loopback, private, link-local, carrier or unspecified address, in either family. Pure. */
export function isPrivateAddress(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (v === 6) {
    const low = ip.toLowerCase();
    if (low === "::1" || low === "::") return true;
    // An IPv4 address written as IPv6 (::ffff:10.0.0.1) is judged as the IPv4 one.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(low);
    if (mapped) return isPrivateAddress(mapped[1]);
    return low.startsWith("fc") || low.startsWith("fd") || low.startsWith("fe8") || low.startsWith("fe9") || low.startsWith("fea") || low.startsWith("feb");
  }
  return false;
}

/** A name that is ours or the machine's, never a public site: localhost, *.internal, *.local, a bare word. Pure. */
export function nameLooksInternal(hostname: string): boolean {
  // parse-only: URL syntax
  const h = hostname.toLowerCase().replace(/\.$/, "");
  // parse-only: URL syntax
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local") || !h.includes(".");
}

type Resolve = (hostname: string) => Promise<string[]>;
const resolveAll: Resolve = async (hostname) => (await lookup(hostname, { all: true })).map((a) => a.address);

/** True when the server may fetch this address for an owner. Never throws. */
export async function isPublicHttpUrl(url: string, resolve: Resolve = resolveAll): Promise<boolean> {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  // parse-only: URL syntax
  const hostname = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(hostname)) return !isPrivateAddress(hostname);
  if (nameLooksInternal(hostname)) return false;
  let addresses: string[];
  try { addresses = await resolve(hostname); } catch { return true; }
  return !addresses.some(isPrivateAddress);
}
