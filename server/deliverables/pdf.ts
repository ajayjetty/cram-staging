/**
 * HTML → PDF for deliverables. Brokers email PDFs, not links.
 *
 * One headless Chromium, launched per render and closed in a finally, a leaked
 * browser process is the classic way this feature takes a server down. Renders are
 * serialised behind a single in-flight promise for the same reason: two owners
 * exporting at once should queue, not fork two Chromiums on a small dyno.
 *
 * Deployment note: puppeteer's bundled Chromium must exist in the image. If it
 * doesn't, this fails soft and the owner still has the share link, the document is
 * never lost, it just isn't a file yet. PUPPETEER_EXECUTABLE_PATH overrides the
 * binary when the platform supplies its own (see WORKLOG for the Railway step).
 */
import { backgroundWriteFailed } from "../notRead";
import { ENV } from "../_core/env";
import { storagePut } from "../storage";

const PAGE_TIMEOUT_MS = 30_000;

export function pdfDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PDF_EXPORT_DISABLED === "1";
}

/** Serialises renders: one Chromium at a time, whatever the request pattern. */
let queue: Promise<unknown> = Promise.resolve();

export async function htmlToPdf(html: string): Promise<Buffer | null> {
  if (pdfDisabled()) return null;
  const run = async (): Promise<Buffer | null> => {
    let browser: any = null;
    try {
      const puppeteer = (await import("puppeteer")).default as any;
      browser = await puppeteer.launch({
        headless: true,
        // --no-sandbox is required in containers; the input is our own rendered
        // HTML, never a third-party URL, so the sandbox buys us nothing here.
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
        ...(process.env.PUPPETEER_EXECUTABLE_PATH
          ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
          : {}),
      });
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "networkidle0", timeout: PAGE_TIMEOUT_MS });
      const buf = await page.pdf({
        format: "Letter",
        printBackground: true,
        preferCSSPageSize: true,
      });
      return Buffer.from(buf);
    } catch (e: any) {
      console.error("[pdf] render failed:", e?.message);
      return null;
    } finally {
      if (browser) await browser.close().catch((e: unknown) => backgroundWriteFailed("closing the PDF browser", e));
    }
  };
  const next = queue.then(run, run);
  queue = next.catch((e) => console.error("[pdf] the render queue:", e));
  return next as Promise<Buffer | null>;
}

/**
 * Say at boot whether PDFs can be produced on this instance.
 *
 * ⚠️ The renderer fails soft on purpose, which is also why a missing Chromium went unnoticed:
 * pnpm blocked puppeteer's install script, no browser was ever downloaded, and every PDF
 * link returned 503 for weeks while nothing errored. One line in the boot log turns a
 * broken deploy into something seen in minutes. A file check, not a launch, so it costs
 * nothing on a small dyno.
 */
export async function checkPdfRenderer(): Promise<boolean> {
  if (pdfDisabled()) {
    console.log("[pdf] PDF_EXPORT_DISABLED=1, documents will not be exported as PDF on this instance.");
    return false;
  }
  try {
    const { existsSync } = await import("fs");
    // Async in puppeteer 25: it resolves the managed browser from the cache directory.
    const path = process.env.PUPPETEER_EXECUTABLE_PATH
      || (await (await import("puppeteer")).default.executablePath());
    if (path && existsSync(path)) {
      console.log(`[pdf] Chromium ready, PDF export is on (${path}).`);
      return true;
    }
    console.error(`[pdf] ⚠️ Chromium NOT FOUND at ${path || "(no path)"}, every PDF link will 503 until it is installed. Fix: allow puppeteer's build script, or set PUPPETEER_EXECUTABLE_PATH.`);
    return false;
  } catch (e: any) {
    console.error(`[pdf] ⚠️ PDF export unavailable, puppeteer could not be loaded: ${e?.message}`);
    return false;
  }
}

/**
 * Keep a rendered PDF in the PRIVATE documents bucket and return its key (Improvement 40). It
 * was the public media bucket, whose address stayed readable by anyone for ever.
 */
export async function storePdfPrivately(businessId: number, slug: string, title: string, bytes: Buffer): Promise<string> {
  const safe = (title || "document").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "document"; // parse-only: slug for a URL or file name
  const { key } = await storagePut(`deliverables/${businessId}/${safe}-${slug}.pdf`, bytes, "application/pdf", { bucket: ENV.supabaseDocsBucket });
  return key;
}
