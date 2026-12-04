/**
 * The shared document at /d/:slug, what a broker's client opens.
 *
 * ⚠️ PUBLIC and UNAUTHENTICATED, same posture as micrositePublic/livePagePublic:
 * the slug is an unguessable 22-char id, the page is noindex, and every value is
 * escaped by the renderer. Only READY documents render; a draft or failed one 404s
 * rather than showing a client a half-built memorandum.
 */
import path from "node:path";
import type { Express, Request, Response } from "express";
import { outsideScope, withBusinessScopeIf } from "../../tenant";
import { getBusinessById, getBusinessByUserId, getDeliverableBySlug, getDeliverablesByBusinessId, getMediaAssetsByBusinessId, updateDeliverable } from "../../db";
import { verifyToken } from "../../_core/auth";
import { COOKIE_NAME } from "../../../shared/const";
import { storePdfPrivately, htmlToPdf } from "../../deliverables/pdf";
import { keyOfPublicUrl, oncePerDocument, pagePrint, pdfOfPage } from "../../deliverables/pdfCache";
import { docxPdfEngine, docxToPdf } from "../../deliverables/docxPdf";
import { storageGetSignedUrl, storageGetBytes, storageRemove } from "../../storage";
import { ENV } from "../../_core/env";
import type { BOVSections } from "./bov";
import type { FlyerSections } from "./flyer";
import type { LandlordReportSections } from "./landlordReport";
import type { SurveySections } from "./availabilitySurvey";
import type { OMSections } from "./offeringMemorandum";
import { registerOwnerReviewRoutes } from "./ownerReview";
import { renderAvailabilitySurvey, renderBov, renderFlyer, renderLandlordReport, renderOfferingMemorandum } from "./render";
import { renderOmComparison, renderOmCritique, type OmComparisonSections, type OmCritiqueSections } from "./buyRender";
import { renderClientPage, type ClientPageSections } from "./clientPage";
import { renderClientPageDesigned, renderFlyerDesigned } from "./designedPages";
import type { PageBrand } from "../../pageDesign";
import { renderSnapshot, type SnapshotSections } from "./marketSnapshot";
import { renderListingReport, type ListingReportSections } from "./listingReport";
import { renderListingPackage, type PackageSections } from "./listingPackage";
import { forOthers, renderNegotiationHistory, type NegotiationHistorySections } from "./negotiationHistory";
import { registerClientReactionRoutes } from "./clientReactions";
import {
  documentIsGated, ndaGateHtml, ndaToken, ndaTokenOk, recordAcknowledgment,
} from "./offMarket";
import { isDocSlug } from "./docSlug";
import { heldBecause, heldUntilSentNow, legalFlagsOf } from "./docWork";

/**
 * A letter of intent is the firm's own Word file, filled, there are no sections to
 * render, and rebuilding it as a page would lose the letterhead the template feature
 * exists to preserve. Both /d routes hand the .docx itself over through a short-lived
 * signed link, so the Documents row's buttons open the real file.
 */
/**
 * The filled LOI (or addendum) .docx, rendered to a real PDF.
 *
 * We have no LibreOffice, but we do ship Chromium (it renders every other PDF), so the
 * path is docx → HTML (mammoth, which inlines the body and its images) → PDF (puppeteer).
 * Not pixel-identical to Word's own export, Word headers/footers do not survive, but a
 * real, sendable PDF made on our own server, no third party touching the deal terms.
 * Returns null when there is no file or the renderer is off, and the caller falls back to
 * handing over the .docx.
 */
/**
 * The firm's Word file as a page of HTML, keeping what makes it THEIR letter.
 *
 * mammoth reads the body and nothing else, and it reads it loosely. Three things went
 * missing on the first real letter and each one is the firm's own layout, not ours:
 *
 *   - the TABS. Every "Premises:\t12,500 SF" row lines up on a tab stop in Word, and the
 *     two-line label "Condition of\tLessor shall deliver… / Premises:\tand components…"
 *     only reads at all because of them. mammoth drops them, so the labels ran into the
 *     text. The tab runs are kept as tab CHARACTERS and the page renders them as stops.
 *   - the LOGO's size. It is an inline drawing 3.5 inches wide in Word; rendered at the
 *     image's own pixel size it filled the page. Its width comes from the drawing's
 *     extent (EMUs, 914,400 to the inch), never from the pixels.
 *   - the FOOTER: address, phone, fax, BRE number. The letterhead's contact block, on
 *     every page in Word and on none of ours. Rendered fixed at the foot of each page.
 *
 * Exported so a script can render a file without a server; public.ts calls it.
 */
async function docxToLetterHtml(bytes: Buffer, title: string): Promise<string | null> {
  const mammoth = (await import("mammoth")).default as typeof import("mammoth");
  const PizZip = (await import("pizzip")).default;
  const zip = new PizZip(bytes);
  const part = "word/document.xml";
  const original = zip.file(part)?.asText();
  if (!original) return null;

  // Tabs survive as characters; the page turns them back into stops.
  // parse-only: HTML/XML markup
  zip.file(part, original.replace(/<w:tab\s*\/>/g, `<w:t xml:space="preserve">\t</w:t>`));
  const widths: number[] = [];
  for (let m: RegExpExecArray | null, re = /<wp:extent cx="(\d+)"/g; (m = re.exec(original));) widths.push(Number(m[1]) / 914400);
  const buffer = zip.generate({ type: "nodebuffer" });

  const { value: body } = await mammoth.convertToHtml({ buffer });
  if (!body?.trim()) return null;

  // The footer's lines, in order, as the letterhead prints them.
  const { xmlToText } = await import("../../templates/docx");
  const footerXml = zip.file("word/footer1.xml")?.asText() ?? "";
  // parse-only: HTML/XML markup
  const footerText = xmlToText(footerXml).replace(/\t/g, "   ").split("\n").map((l) => l.trim()).filter(Boolean);
  // parse-only: HTML/JSON escaping
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

  // Each image gets the width Word gave it, in document order.
  let n = 0;
  // parse-only: HTML/XML markup
  const sized = body.replace(/<img /g, () => {
    const w = widths[n++];
    return w ? `<img style="width:${w.toFixed(2)}in;height:auto" ` : "<img ";
  });

  // A row that opens "Label:<tab>value" becomes a label column of one fixed width, which
  // is what a tab stop IS in Word: every value on the page starts at the same place.
  // Rendering the tab as whitespace put each value wherever the label happened to end.
  // Tabs further along a line are plain spacing.
  // parse-only: HTML/XML markup
  const aligned = sized.replace(/<p>([\s\S]*?)<\/p>/g, (whole, inner: string) => {
    // Leading tabs (the acceptance block: "\tLessee's Acceptance", "\tBy:____") are
    // dropped: half of that block's lines carry one and half do not, so any indent
    // reads as a mistake. One flush column is what a signature block looks like.
    // The tab may sit inside the opening tags ("<strong>\tLessee</strong>"), which is
    // where mammoth puts it on a bold line, so the strip skips over any leading tags.
    const lead = /^((?:<[^>]+>)*)\t+/.exec(inner);
    // parse-only: HTML/XML markup
    if (lead) return `<p>${(lead[1] + inner.slice(lead[0].length)).replace(/\t/g, "  ")}</p>`;
    const at = inner.indexOf("\t");
    if (at < 0) return whole;
    const label = inner.slice(0, at);
    // parse-only: HTML/XML markup
    const rest = inner.slice(at + 1).replace(/\t/g, "  ");
    // Whatever stands before the tab stop is its column, as Word sets it: no length decides a label (the audit, 10-05).
    // parse-only: HTML/XML markup
    if (!label.replace(/<[^>]+>/g, "").trim()) return `<p>${inner.replace(/\t/g, "  ")}</p>`;
    return `<p class="row"><span class="lbl">${label}</span><span class="val">${rest}</span></p>`;
  });

  // The footer lives in the PAGE MARGIN, at the true foot of every page including the
  // last, through the @page margin boxes Chrome has printed since 131. A table footer
  // (the previous attempt) prints after the content, so on a final page holding two
  // lines it sat two lines from the top. The lines are a CSS string; "\A" is a newline.
  // parse-only: HTML/JSON escaping
  const cssString = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const footerCss = footerText.length
    ? `@page{@bottom-center{content:"${footerText.map(cssString).join("\\A ")}";white-space:pre;font-family:'Times New Roman',Georgia,serif;font-size:8.5pt;line-height:1.3;color:#333;text-align:center;vertical-align:top;padding-top:6px;border-top:1px solid #bbb}}`
    : "";

  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>` +
    `@page{size:Letter;margin:0.8in 1in ${footerText.length ? "1.15in" : "0.8in"} 1in}` +
    footerCss +
    `body{font-family:'Times New Roman',Georgia,serif;font-size:12pt;line-height:1.4;color:#111;margin:0}` +
    `p{margin:0 0 6px;white-space:pre-wrap;orphans:3;widows:3}` +
    // The template's spacer lines (a tab and nothing else) keep a line's height, so the
    // signature block still has air above it once the tab is gone.
    `p:empty{min-height:1.2em}` +
    `p.row{display:flex;align-items:baseline;break-inside:avoid}p.row .lbl{flex:0 0 1.7in;padding-right:8px}p.row .val{flex:1 1 auto;min-width:0}` +
    `h1,h2,h3{font-family:inherit;font-weight:700}` +
    `img{max-width:100%}` +
    `</style></head><body>${aligned}</body></html>`
  );
}

/**
 * The letter as a PDF: a Word engine when one is reachable (the firm's layout, exactly),
 * the HTML rendering when not (a faithful-enough preview, and logged as such).
 */
async function loiDocxToPdf(doc: { fileKey?: string | null; fileName?: string | null; title?: string }): Promise<Buffer | null> {
  if (typeof doc.fileKey !== "string" || !doc.fileKey) return null;
  try {
    return await wordFileToPdf(await storageGetBytes(doc.fileKey), /* rule4-ok: the download's file name when the letter has none, not a record's value */ doc.fileName || "letter.docx", doc.title ?? "Letter of Intent");
  } catch {
    return null;
  }
}

/** A filled Word file as a PDF: the Word engine when reachable, the HTML rendering when not. */
export async function wordFileToPdf(bytes: Buffer, fileName: string, title: string): Promise<Buffer | null> {
  try {
    const exact = await docxToPdf(bytes, fileName);
    if (exact) return exact;
    if (!docxPdfEngine()) {
      console.warn("[docx-pdf] no Word engine (set GOTENBERG_URL or SOFFICE_PATH); rendering the HTML preview instead");
    }
    const html = await docxToLetterHtml(bytes, title);
    return html ? await htmlToPdf(html) : null;
  } catch {
    return null;
  }
}

/** Kinds kept as the firm's own filled Word file: letters, addenda and forms (fill_document packet). */
export const WORD_KINDS = new Set(["loi", "addendum", "form"]);

/**
 * A LETTER SHOWN, NEVER DOWNLOADED BY ITSELF (R1 fix 4, the owner 11-04: letter 2 downloaded 3 times). Its address shows it: the PDF inline,
 * else the letter as a page when no PDF can be made. The Word file goes out only on a Download (?download, or /d/:slug.docx). Every Word kind.
 */
async function showLetter(doc: { fileKey?: string | null; fileName?: string | null; title?: string | null }, res: Response): Promise<boolean> {
  const pdf = await loiDocxToPdf({ ...doc, title: doc.title ?? undefined });
  res.setHeader("Cache-Control", "private, no-store");
  if (pdf) {
    // parse-only: slug / file name characters
    const name = `${(doc.title ?? "letter-of-intent").replace(/[^\w.-]+/g, "-")}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${name}"`);
    res.send(pdf);
    return true;
  }
  if (typeof doc.fileKey !== "string" || !doc.fileKey) return false;
  const html = await docxToLetterHtml(await storageGetBytes(doc.fileKey), doc.title ?? "Letter");
  if (!html) return false;
  res.status(200).type("html").send(html);
  return true;
}

async function redirectLoiFile(doc: { fileKey?: string | null; fileName?: string | null; title?: string }, res: Response): Promise<boolean> {
  if (typeof doc.fileKey !== "string" || !doc.fileKey) return false;
  try {
    let url = await storageGetSignedUrl(doc.fileKey, 15 * 60);
    const name = doc.fileName || `${doc.title ?? "letter-of-intent"}.docx`;
    // parse-only: URL / tel link format
    url += `${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(name)}`;
    // The signed address is for this one person, for fifteen minutes: no cache keeps the way to it.
    res.setHeader("Cache-Control", "private, no-store");
    res.redirect(302, url);
    return true;
  } catch {
    return false;
  }
}

/**
 * A HELD DOCUMENT OPENS FOR ITS OWNER, AND ONLY FOR THEM (Bug 54).
 *
 * A document that repeats a figure from a confidential file is held ("needs_owner"), and
 * the reply that says so carries its link, so the owner can read what they are asked to
 * check. The link 404'd for everyone, the owner included. Now the signed-in owner of the
 * business sees it, with a line saying why it is held; anyone else still gets nothing, and
 * someone with no session is sent to sign in first. The page is never cached, and its PDF is
 * made per request and never stored under a public address.
 */
export async function heldFor(req: Request, doc: any): Promise<"owner" | "signin" | "no"> {
  // An earlier version of a private activity report, kept marked replaced (#3755): still his alone to open.
  const replacedPrivate = doc?.status === "superseded" && doc.kind === "listing_report" && doc.supersededFrom === "needs_owner";
  if (!doc || (doc.status !== "needs_owner" && !replacedPrivate)) return "no";
  if (WORD_KINDS.has(doc.kind) || doc.kind === "packet") return "no";
  return ownerOf(req, doc);
}

/** The signed-in owner of the document's business, or not: the one sign-in rule every held document opens by. */
async function ownerOf(req: Request, doc: { businessId?: unknown }): Promise<"owner" | "signin" | "no"> {
  const token = (req as { cookies?: Record<string, string> }).cookies?.[COOKIE_NAME];
  // Outside the document's account: whoever is signed in may be of another one.
  const user = token ? await outsideScope(() => verifyToken(token)) : null;
  if (!user) return "signin";
  // Unread, it throws: a failed read is never "not the owner".
  const biz = await outsideScope(() => getBusinessByUserId(user.userId));
  return biz && biz.id === doc.businessId ? "owner" : "no";
}

/**
 * A LETTER HIS ALONE UNTIL HIS EMAIL TO IT GOES (the desk, 10-15; docWork.letterHeldUntilSent): its page, PDF and Word
 * file open only for the signed-in owner, by the same rule as a held survey. "open" for any other document, or a letter
 * already sent or made before the mark. The mailer builds its attachment from the record, never through this link.
 */
async function letterFor(req: Request, doc: any): Promise<"open" | "owner" | "signin" | "no"> {
  // And one made before the mark, still ready and never sent or shared (the owner's yes, 10-16; docWork.oldOpenLink).
  return (await heldUntilSentNow(doc, "its link")) ? ownerOf(req, doc) : "open";
}

/**
 * The PDF of a survey only he can see, for the email he approved (the desk, 10-14): rendered from its record as the
 * recipient will read it once it goes, without opening its link. Null when it is not his survey or cannot be rendered.
 */
export async function surveyPdfForSend(businessId: number, documentId: number): Promise<Buffer | null> {
  const doc = (await getDeliverablesByBusinessId(businessId)).find((d) => d.id === documentId);
  // A letter his alone until sent: its own filled Word file as a PDF (the desk, 10-15).
  if (doc?.kind === "loi" || doc?.kind === "form") return loiDocxToPdf(doc);
  // A packet his alone until sent: the PDF it was filed as (the desk, 10-15).
  if (doc?.kind === "packet") {
    const key = doc.fileKey;
    return typeof key === "string" && key ? storageGetBytes(key) : null;
  }
  if (!doc || doc.kind !== "availability_survey") return null;
  const html = await buildDeliverableHtml({ ...doc, status: "ready" });
  return html ? await htmlToPdf(html) : null;
}

function withHeldBanner(html: string, why = "", kind = "", replacedBy?: unknown): string {
  // parse-only: HTML/JSON escaping
  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  const banner = replacedBy != null
    ? "<div style='position:sticky;top:0;z-index:50;background:#fff7e0;border-bottom:1px solid #e8c766;color:#5c4500;font:14px/1.45 system-ui,-apple-system,sans-serif;padding:10px 16px'>"
      + "<strong>An earlier version, kept.</strong> A newer version of it was made. Only you can open this; the link shows nothing to anyone else.</div>"
    :
    "<div style='position:sticky;top:0;z-index:50;background:#fff7e0;border-bottom:1px solid #e8c766;" +
    "color:#5c4500;font:14px/1.45 system-ui,-apple-system,sans-serif;padding:10px 16px'>" +
    (kind === "availability_survey" && !why ? "<strong>Only you can see this survey until you send it or share its link.</strong>" : "<strong>Held for your review.</strong> ") +
    (kind === "availability_survey" && !why ? "" : why ? esc(why) : "A figure in it also appears in a file that stays in your account unless you approve the send.") +
    (kind === "availability_survey" && !why
      ? "</div>"
      : kind === "client_page" || kind === "market_snapshot" || kind === "listing_report" || kind === "negotiation_history" || kind === "listing_package"
      // A client page, a snapshot and an activity report are held by rule, not for a figure (Bug 106): their yes is "publish".
      // say-ok: a page he reads himself (the held banner on his own preview)
      ? ` Only you can open this; the link shows nothing to anyone else. Say "publish the ${kind === "client_page" ? "client page" : kind === "listing_report" ? "activity report" : kind === "negotiation_history" ? "negotiation history" : kind === "listing_package" ? "marketing package" : "snapshot"}" in your chat and it goes live at this same link.</div>`
      : " Only you can open this; the link shows nothing to anyone else. Say \"release it\" in your chat once you have looked.</div>"); // say-ok: a page he reads himself (the held banner on his own preview)
  // parse-only: HTML/XML markup
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + banner) : banner + html;
}

const signIn = (req: Request, res: Response) =>
  res.redirect(302, `/signin?return=${encodeURIComponent(req.originalUrl)}`);

const notFound = (res: Response) =>
  res.status(404).type("html").send(
    "<!doctype html><meta charset='utf-8'><title>Not found</title>" +
    "<body style='font-family:system-ui;padding:3rem'>This document isn't available.</body>",
  );

/** The document's HTML, whichever kind it is. One path, so the page a client reads
 *  and the PDF they are emailed can never drift apart. */
/**
 * own: the page his own signed-in view shows while the document is held (never a PDF, which can be
 * attached to an email). Only that copy carries what he and his client said (Improvement 91).
 */
async function buildDeliverableHtml(doc: any, opts: { public?: boolean; own?: boolean } = {}): Promise<string | null> {
  if (!doc || doc.status !== "ready" || !doc.sections) return null;
  const biz = await getBusinessById(doc.businessId);
  const contactLine = [biz?.name, (biz as any)?.phone, (biz as any)?.email].filter(Boolean).join(" · ");
  const accent = (biz as any)?.brandColorPrimary ?? undefined;

  /** mediaAssets ids to urls, scoped to this business so one tenant's ids can never
   *  reach another's photographs. */
  const resolvePhotos = async (ids: unknown): Promise<string[]> => {
    const list = Array.isArray(ids) ? ids : [];
    if (!list.length) return [];
    const assets = await getMediaAssetsByBusinessId(doc.businessId);
    const byId = new Map(assets.map((a: any) => [a.id, a]));
    // A document opened by its link is public: a private photo by its public copy (photoPublic.ts), made the first time.
    const { publicUrlFor } = await import("../../photoPublic");
    const out: string[] = [];
    for (const a of list.map((id) => byId.get(id as number)) as any[]) {
      if (!a || a.kind !== "photo") continue;
      const pub = await publicUrlFor(doc.businessId, a);
      if ("url" in pub) out.push(pub.url);
    }
    return out;
  };

  if (doc.kind === "property_report") {
    return renderLandlordReport(doc.sections as LandlordReportSections, {
      businessName: biz?.name ?? "",
      accent,
      logoUrl: (biz as { logoUrl?: string } | undefined)?.logoUrl ?? undefined,
    });
  }

  // A page made in the new design carries its template and is drawn in it (designedPages.ts); one made before keeps its look.
  const designBrand = (): PageBrand => ({
    name: biz?.name ?? "", primary: accent ?? null,
    logoUrl: (biz as { logoUrl?: string } | undefined)?.logoUrl ?? null,
    phone: (biz as { phone?: string } | undefined)?.phone ?? null,
    email: (biz as { email?: string } | undefined)?.email ?? null,
  });

  if (doc.kind === "flyer") {
    const sections = doc.sections as FlyerSections & { template?: string };
    if (sections.template) return renderFlyerDesigned(sections, designBrand(), await resolvePhotos(sections.photoAssetIds));
    return renderFlyer(sections, {
      businessName: biz?.name ?? "",
      accent,
      logoUrl: (biz as any)?.logoUrl ?? undefined,
      photoUrls: await resolvePhotos(sections.photoAssetIds),
    });
  }

  if (doc.kind === "bov") {
    return renderBov(doc.sections as BOVSections, {
      businessName: biz?.name ?? "", accent, contact: contactLine || undefined,
    });
  }

  // HIS PHOTOS OF EACH PLACE (tracker 21-25 T1): the document's own photos, each under the place it shows (spacePhotos.ts).
  const placed = async (listingIds: Array<string | null | undefined>) => (await import("./spacePhotos")).placedPhotos(doc.businessId, doc.id, listingIds.map(Number).filter((n) => Number.isInteger(n) && n > 0));

  if (doc.kind === "availability_survey") {
    const survey = doc.sections as SurveySections;
    return renderAvailabilitySurvey(survey, {
      businessName: biz?.name ?? "", accent, contact: contactLine || undefined,
      photosByListing: await placed(survey.properties.map((p) => p.listingId)),
    });
  }

  // A client's options as a web page (clientPage.ts): drawn from the records, no prose to gate.
  if (doc.kind === "client_page") {
    const sections = doc.sections as ClientPageSections & { template?: string };
    // Its header's figures by Postgres, from its rows as stored (L43+).
    const figures = await (await import("./documentFigures")).pageFigures(doc.businessId, doc.id);
    const photosByListing = await placed(sections.properties.map((p) => p.listingId));
    if (sections.template) return renderClientPageDesigned(sections, designBrand(), { ...(opts.public ? { react: doc.slug } : {}), figures, photosByListing });
    return renderClientPage(doc.sections as ClientPageSections, {
      businessName: biz?.name ?? "", accent,
      logoUrl: (biz as { logoUrl?: string } | undefined)?.logoUrl ?? null,
      phone: (biz as { phone?: string } | undefined)?.phone ?? null,
      email: (biz as { email?: string } | undefined)?.email ?? null,
    // The client answers each property only on the published page it was sent (New feature 39).
    }, { ...(opts.public ? { react: doc.slug } : {}), figures, photosByListing });
  }

  // A one-page market snapshot from his exports (marketSnapshot.ts): all computed.
  if (doc.kind === "market_snapshot") {
    return renderSnapshot(doc.sections as SnapshotSections, {
      businessName: biz?.name ?? "", accent,
      phone: (biz as { phone?: string } | undefined)?.phone ?? null,
      email: (biz as { email?: string } | undefined)?.email ?? null,
    });
  }

  // One listing's activity for the owner of the building (listingReport.ts): every line a record.
  if (doc.kind === "listing_report") {
    return renderListingReport(doc.sections as ListingReportSections, {
      businessName: biz?.name ?? "", accent,
      phone: (biz as { phone?: string } | undefined)?.phone ?? null,
      email: (biz as { email?: string } | undefined)?.email ?? null,
      tz: (biz as { timezone?: string } | undefined)?.timezone ?? null,
    });
  }

  // A year's triple-net statement for a tenant, or the owner's summary (nnnStatement.ts): every figure a record.
  if (doc.kind === "nnn_statement") {
    const { renderNnnStatement } = await import("./nnnStatement");
    return renderNnnStatement(doc.sections as import("./nnnStatement").NnnStatementSections, {
      businessName: biz?.name ?? "", accent,
      phone: (biz as { phone?: string } | undefined)?.phone ?? null,
      email: (biz as { email?: string } | undefined)?.email ?? null,
    });
  }

  // A listing's marketing package, each fact with its source (listingPackage.ts): every line as Claude passed it.
  if (doc.kind === "listing_package") {
    return renderListingPackage(doc.sections as PackageSections, { businessName: biz?.name ?? "", accent });
  }

  // One deal's negotiation, start to where it ended (negotiationHistory.ts): every line a record.
  if (doc.kind === "negotiation_history") {
    // His own held copy shows what he and his client said, marked internal; any other copy (published,
    // or a PDF made to send) leaves it out (Improvement 91).
    const own = opts.own === true;
    const sections = doc.sections as NegotiationHistorySections;
    return renderNegotiationHistory(own ? sections : forOthers(sections), {
      businessName: biz?.name ?? "", accent,
      phone: (biz as { phone?: string } | undefined)?.phone ?? null,
      email: (biz as { email?: string } | undefined)?.email ?? null,
    });
  }

  // The buy-side documents (buyWork.ts). All-computed content; no prose to gate.
  if (doc.kind === "om_critique") {
    return renderOmCritique(doc.sections as OmCritiqueSections, { businessName: biz?.name ?? "" });
  }
  if (doc.kind === "om_comparison") {
    return renderOmComparison(doc.sections as OmComparisonSections, { businessName: biz?.name ?? "" });
  }

  const sections = doc.sections as OMSections;
  const photoUrls = await resolvePhotos(sections.photoAssetIds);
  return renderOfferingMemorandum(sections, {
    businessName: biz?.name ?? "", accent, contact: contactLine || undefined, photoUrls,
  });
}

export function registerDeliverableRoutes(app: Express) {
  // WHOSE DOCUMENT IT IS, ONCE, THEN ONLY THEIR ROWS: the link is looked up across accounts (entryPoints.ts), and everything the
  // request then reads or writes, on every /d route below, is inside that one account's scope.
  app.use("/d/:slug", async (req: Request, res: Response, next: () => void) => {
    const slug = path.parse(String(req.params.slug ?? "")).name; // the .pdf and .docx of a link are the same document
    const doc = isDocSlug(slug) ? await outsideScope(() => getDeliverableBySlug(slug)).catch((e: unknown) => {
      console.error("[deliverables] the document's account could not be read:", (e as Error)?.message);
      return "unread" as const;
    }) : null;
    if (doc === "unread") return void res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    await withBusinessScopeIf(doc?.businessId, async () => { next(); });
  });

  // Before /d/:slug, and a longer path, so the two can never shadow each other.
  registerOwnerReviewRoutes(app);
  // A client's answer to each property on their page (New feature 39).
  registerClientReactionRoutes(app);

  /** The file a broker attaches to an email. Rendered once, then cached on the row. */
  app.get("/d/:slug.pdf", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      if (!isDocSlug(slug)) return notFound(res);
      const doc = await getDeliverableBySlug(slug);
      const letter = await letterFor(req, doc);
      if (letter === "signin") return signIn(req, res);
      if (letter === "no") return notFound(res);
      const held = await heldFor(req, doc);
      if (held === "signin") return signIn(req, res);
      if (held === "owner") {
        const html = await buildDeliverableHtml({ ...doc, status: "ready" });
        // THE HELD NOTE IS ON HIS SCREEN, NEVER IN A FILE (the test lane's Flow 1 and retest, 10-15: the survey, the
        // negotiation history and the marketing package PDFs printed it). A PDF can be attached or forwarded, so every held
        // document prints as its recipient reads it; his page and the Library say it is held.
        const pdf = html ? await htmlToPdf(html) : null;
        res.setHeader("Cache-Control", "private, no-store");
        if (!pdf) {
          return void res.status(503).type("html").send(
            "<!doctype html><meta charset='utf-8'><title>PDF unavailable</title>" +
            `<body style='font-family:system-ui;padding:3rem'>The PDF isn't ready yet. ` +
            `<a href='/d/${encodeURIComponent(slug)}'>Open the document</a> and use Print to PDF.</body>`,
          );
        }
        // parse-only: slug / file name characters
        const name = `${String(doc?.title ?? "document").replace(/[^\w.-]+/g, "-")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${name}"`);
        return void res.send(pdf);
      }
      if (!doc || doc.status !== "ready") return notFound(res);

      // An off-market document's PDF is behind the same acknowledgment as its page.
      if ((await documentIsGated(doc)) && !ndaTokenOk(req.query.ack, slug)) {
        return res.redirect(302, `/d/${encodeURIComponent(slug)}`);
      }

      // A packet is a PDF already (propertyWork.ts, merged_packet), and so is one Claude's code wrote in a chat's sandbox
      // (server/sandboxPdfFiled.ts, made_pdf, 10-11): hand the bytes over.
      if (doc.kind === "packet" || doc.kind === "made_pdf") {
        if (!doc.fileKey) return notFound(res);
        const bytes = await storageGetBytes(doc.fileKey);
        res.setHeader("Content-Type", "application/pdf");
        // parse-only: file name characters
        res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${(doc.fileName ?? (doc.kind === "packet" ? "packet.pdf" : "document.pdf")).replace(/"/g, "")}"`);
        res.setHeader("Cache-Control", "private, no-store");
        return void res.send(bytes);
      }
      if (WORD_KINDS.has(doc.kind)) {
        // A real PDF, rendered from the filled .docx. Falls back to the Word file only
        // if the renderer is off or the conversion fails, never a "export it yourself".
        const pdf = await loiDocxToPdf(doc);
        if (pdf) {
          // parse-only: slug / file name characters
          const name = `${(doc.title ?? "letter-of-intent").replace(/[^\w.-]+/g, "-")}.pdf`;
          // "Open" views it inline in the browser's PDF reader; "Download" (?download=1)
          // saves the file. Same render, one disposition apart.
          const disposition = req.query.download ? "attachment" : "inline";
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader("Content-Disposition", `${disposition}; filename="${name}"`);
          // One person's letter: never kept by a shared cache between them and us (the other
          // branches set this; this one did not).
          res.setHeader("Cache-Control", "private, no-store");
          return void res.send(pdf);
        }
        if (req.query.download ? await redirectLoiFile(doc, res) : await showLetter(doc, res)) return;
        return notFound(res);
      }
      // The PDF is kept privately and handed over here, after the checks above, every time
      // (Improvement 40). It used to be stored in the public bucket and its storage address
      // given out, which then worked for anyone, for ever, whatever happened to the document.
      const html = await buildDeliverableHtml(doc);
      if (!html) return notFound(res);
      // Ten people opening a new document at once is one render and one kept copy, not ten.
      const pdf = await oncePerDocument(`${doc.id}:${pagePrint(html)}`, () => pdfOfPage(doc.pdfUrl, html, {
        render: htmlToPdf,
        store: (bytes) => storePdfPrivately(doc.businessId, doc.slug, doc.title, bytes),
        read: storageGetBytes,
        remove: async (key: string) => { await storageRemove(key); },
        save: async (pointer) => { await updateDeliverable(doc.businessId, doc.id, { pdfUrl: pointer } as any); },
        publicKey: (url) => keyOfPublicUrl(url, ENV.supabaseUrl),
      }));
      if (!pdf) {
        // Fail soft and say so: the document still exists as a page.
        res.status(503).type("html").send(
          "<!doctype html><meta charset='utf-8'><title>PDF unavailable</title>" +
          `<body style='font-family:system-ui;padding:3rem'>The PDF isn't ready yet. ` +
          `<a href='/d/${encodeURIComponent(slug)}'>Open the document</a> and use Print to PDF.</body>`,
        );
        return;
      }
      // parse-only: slug / file name characters
      const name = `${String(doc.title ?? "document").replace(/[^\w.-]+/g, "-")}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${name}"`);
      // Never kept by a shared cache: the next request is checked again.
      res.setHeader("Cache-Control", "private, no-store");
      res.send(pdf);
    } catch (e: any) {
      console.error("[deliverables/pdf]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });

  /** The editable Word file itself, for a broker who wants to tweak the letter. The PDF
   *  is at /d/:slug.pdf; this route hands over the .docx a template-based document keeps. */
  app.get("/d/:slug.docx", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      if (!isDocSlug(slug)) return notFound(res);
      const doc = await getDeliverableBySlug(slug);
      if (!doc || doc.status !== "ready") return notFound(res);
      const letter = await letterFor(req, doc);
      if (letter === "signin") return signIn(req, res);
      if (letter === "no") return notFound(res);
      if ((await documentIsGated(doc)) && !ndaTokenOk(req.query.ack, slug)) {
        return res.redirect(302, `/d/${encodeURIComponent(slug)}`);
      }
      if (await redirectLoiFile(doc, res)) return;
      return notFound(res);
    } catch (e: any) {
      console.error("[deliverables/docx]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });

  /**
   * The acknowledgment on an off-market document (offMarket.ts): the reader types a
   * name, it is recorded on the deliverable row, who, when, which document, and only
   * then is the content served, via a redirect carrying a short-lived pass token.
   */
  app.post("/d/:slug/nda", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      if (!isDocSlug(slug)) return notFound(res);
      const doc = await getDeliverableBySlug(slug);
      if (!doc || doc.status !== "ready") return notFound(res);
      // A document that is not gated has nothing to acknowledge; just show it.
      if (!(await documentIsGated(doc))) return res.redirect(302, `/d/${encodeURIComponent(slug)}`);

      const name = String((req.body as { name?: unknown } | undefined)?.name ?? "").trim();
      if (!name) {
        return res.status(400).type("html")
          .send(ndaGateHtml({ title: doc.title, slug }, "Type your name to continue."));
      }
      await recordAcknowledgment(doc, name);
      res.redirect(302, `/d/${encodeURIComponent(slug)}?ack=${ndaToken(slug)}`);
    } catch (e: any) {
      console.error("[deliverables/nda]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });

  app.get("/d/:slug", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      if (!isDocSlug(slug)) return notFound(res);

      const doc = await getDeliverableBySlug(slug);
      const letter = await letterFor(req, doc);
      if (letter === "signin") return signIn(req, res);
      if (letter === "no") return notFound(res);
      const held = await heldFor(req, doc);
      if (held === "signin") return signIn(req, res);
      if (held === "owner") {
        const html = await buildDeliverableHtml({ ...doc, status: "ready" }, { own: true });
        if (!html) return notFound(res);
        res.setHeader("Cache-Control", "private, no-store");
        // Why it is held, from the hold's own columns and legal flags (docWork.heldBecause).
        const flags = doc ? (await legalFlagsOf(doc.businessId, [doc.id])).get(doc.id) ?? [] : [];
        return void res.status(200).type("html").send(withHeldBanner(html, heldBecause(doc ? { ...doc, legalFlags: flags } : null), doc?.kind, doc?.status === "superseded" ? doc?.supersededById ?? undefined : undefined));
      }
      // The off-market gate, before ANY kind renders: the reader acknowledges by name
      // (recorded server-side) and comes back with a pass token. See offMarket.ts.
      if (doc && doc.status === "ready" && (await documentIsGated(doc)) && !ndaTokenOk(req.query.ack, slug)) {
        return res.status(200).type("html").send(ndaGateHtml({ title: doc.title, slug }));
      }
      if (doc && doc.status === "ready" && doc.kind === "packet") {
        return res.redirect(302, `/d/${encodeURIComponent(slug)}.pdf`);
      }
      if (doc && doc.status === "ready" && WORD_KINDS.has(doc.kind)) {
        if (req.query.download ? await redirectLoiFile(doc, res) : await showLetter(doc, res)) return;
        return notFound(res);
      }
      // ONE path for both the page and the PDF, buildDeliverableHtml decides which
      // renderer a document needs. An earlier version duplicated that decision here
      // and the copy fell out of step, returning HTML from the handler instead of
      // sending it, which hung the request until the client gave up.
      const html = await buildDeliverableHtml(doc, { public: true });
      if (!html) return notFound(res);
      res.status(200).type("html").send(html);
    } catch (e: any) {
      console.error("[deliverables/public]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });
}
