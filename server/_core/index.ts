import { registerLocalFiles } from "./localFiles";
import { MODULE_WORDS, moduleOfPath, moduleOn, modulesOn } from "./modules";
import "./utcFirst";
import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerAuthRoutes } from "./auth";
import { announceTenantMode } from "../tenant";
import { registerConnectorRoutes } from "./connectorRoutes";
import { registerMcpRoutes } from "../mcp";
import { registerReviewFileRoute } from "../reviewFileRoute";
import { registerUploadWorkbookRoute } from "../verticals/realestate/uploadWorkbookRoute";
import { registerMicrositeRoutes } from "../micrositePublic";
import { registerLivePageRoutes } from "../livePagePublic";
import { registerBlogRoutes } from "../blogPages";
import { registerSiteRoutes } from "../siteRoutes";
import { registerSamRoutes } from "../samChat";
import { allModules } from "../verticals/registry";
import { registerCrawlerRoutes } from "../crawlerFiles";
import { registerAdOAuthRoutes } from "../adOAuth";
import { registerPrintRoutes } from "../printPublic";
import { registerReviewMediaRoutes } from "../reviewMediaPublic";
import { registerPlacePhotoRoute } from "./placePhoto";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { optionalRead } from "../notRead";
import { serveStatic, setupVite } from "./vite";
import { schedulerBusy, startScheduler, stopScheduler } from "./scheduler";
import { startTurnRecovery, stopTurnRecovery, turnsInFlight, untilIdle } from "../turnRecovery";
import { backgroundJobsRunning, startJobRecovery, stopJobRecovery } from "../jobs";
import { setQueuedTurnRunner } from "../queuedTurns";
import { handleStripeWebhook, createCheckoutSession } from "../stripe";
import { registerResendWebhook } from "../resendWebhook";
import { registerWatchRoutes, reportRequestError, watchForCrashes } from "../watch";
import { registerEmailInbox } from "../emailInbox";
import { registerSocialWebhook } from "../socialWebhook";
import { registerEnquiryRoute } from "../siteEnquiry";
import { startGmbOAuth, handleGmbCallback } from "../gmb";
import { handleIncomingCall, handleVoiceTurn, handleTranscription, handleRecordingComplete, handleCallStatus } from "../twilio";
import { handleReviewSms } from "../reviewSms";
import { handleInboundSms } from "../twilioInbound";
import { verifyToken } from "./auth";
import { getUserById, getBusinessByUserId, getSocialPostImage } from "../db";
import { COOKIE_NAME } from "../../shared/const";
import cookieParser from "cookie-parser";
import { announceSettings } from "./settings";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  // A MODULE THAT IS SWITCHED OFF HAS NO PUBLIC ADDRESS (modules.ts): its routes answer "not found" before anything reads the request.
  app.use((req: Request, res: Response, next: () => void) => {
    const owner = moduleOfPath(req.path);
    if (owner && !moduleOn(owner)) { res.status(404).json({ error: `${MODULE_WORDS[owner]} is switched off on this server.` }); return; }
    next();
  });

  // ⚠️ Stripe webhook MUST use raw body BEFORE json middleware
  app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);
  // ⚠️ Same for Resend, the Svix signature is computed over the raw bytes, so this
  // must also be mounted above express.json() below.
  registerResendWebhook(app);
  // Email in (customer support push 3): raw body for the Svix check, so above express.json() too.
  registerEmailInbox(app);
  // Same constraint, the social connector signs over raw bytes too.
  registerSocialWebhook(app);
  // The website's contact form (Improvement 48): its own small body limit, so it is read here,
  // above the 75 MB parser the uploads need.
  registerEnquiryRoute(app);

  // Body parser sized for file uploads.
  //
  // ⚠️ 75mb, not 50mb, and the gap is deliberate. Uploads come through tRPC as
  // BASE64 inside a JSON body, which inflates the payload by 4/3. With this at
  // 50mb the "max 50 MB" video cap in businessRouter.uploadImage was unreachable:
  // a 40 MB video became a ~53 MB request that express rejected with a bare 413
  // before the validator (and its friendly message) ever ran. 75mb clears
  // 50 MB × 4/3 ≈ 67 MB with headroom for the rest of the JSON envelope, so the
  // stated cap is now the one that actually applies.
  app.use(express.json({ limit: "75mb" }));
  app.use(express.urlencoded({ limit: "75mb", extended: true }));
  // Anything still over the wire limit is a genuine oversize upload. Turn the body
  // parser's raw 413 into a JSON error the client can actually show the owner,
  // instead of an unparseable HTML error page surfacing as "something went wrong".
  app.use((err: any, _req: Request, res: Response, next: (e?: any) => void) => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({ error: "That file is too large to upload. A document or a video must be under 50 MB, and a picture under 8 MB." });
    }
    return next(err);
  });
  app.use(cookieParser());
  // Google Places photos, streamed server-side so GOOGLE_MAPS_API_KEY never ships to a
  // browser. Public (no auth): the photos are of public businesses and are already
  // visible on Google Maps, and partner cards render before any session-scoped fetch.
  registerPlacePhotoRoute(app);
  // Which modules are on, for the web app to hide the screens of the ones that are off. No secret in it.
  app.get("/api/modules", (_req: Request, res: Response) => { res.json({ on: Array.from(modulesOn()) }); });
  registerLocalFiles(app);
  registerAuthRoutes(app);
  // The health path an uptime check reads, and Railway's deploy webhook (Improvement 41).
  registerWatchRoutes(app);

  // Google Business Profile OAuth routes
  app.get("/api/auth/google/start", startGmbOAuth);
  // Private files behind review items (filled contracts): signs a fresh link per click.
  registerReviewFileRoute(app);
  // An upload's table as a spreadsheet to save (the right panel's workbook, phase 9).
  registerUploadWorkbookRoute(app);
  app.get("/api/auth/google/callback", handleGmbCallback);

  // Social connectors (generic OAuth connect/callback for all platforms)
  registerConnectorRoutes(app);
  // Cram inside ChatGPT, Claude and Gemini (New feature 87): /mcp and its sign-in.
  registerMcpRoutes(app);
  // A stop link in an outreach email (New feature 91): that address is not emailed by the business again.
  {
    const page = (name: string | null) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed</title></head><body style="font-family:system-ui,sans-serif;max-width:460px;margin:15vh auto;padding:0 20px">${name ? `<h1 style="font-size:20px">Done.</h1><p>You will not get emails from ${name.replace(/[<>&"]/g, "")} again.</p>` : "<p>This link could not be read. Reply to the email and ask not to be written to again.</p>"}</body></html>`; // parse-only: HTML escaping
    const stop = async (req: import("express").Request, res: import("express").Response) => {
      // A stop that could not be kept is said in our log, so it can be found and kept by hand (the desk, 10-10).
      const name = await (await import("../outreach")).stopEmails(String(req.params.token ?? "")).catch((e) => { console.error(`[outreach] a stop link was opened and the stop was NOT RECORDED: ${(e as Error)?.message ?? String(e)}`); return null; });
      res.status(name ? 200 : 400).type("html").send(page(name));
    };
    app.get("/u/:token", (req, res) => { void stop(req, res); });
    app.post("/u/:token", (req, res) => { void stop(req, res); });
  }

  // Generated social images are stored as data URIs in Postgres (durable, survives
  // redeploys, unlike ephemeral disk). Serve them via this lightweight endpoint so
  // the post-list payloads stay tiny (a short URL, not ~1.2MB of inlined base64 per
  // image). The list resolvers rewrite data-URI imageUrls to /api/social-image/:id.
  /**
   * WORD BY WORD (Improvement 3): a turn's answer as it is written, and its steps, as a live
   * stream for the web (server-sent events). Only the signed-in business's own turn; it closes
   * when the turn is done, or after five minutes. The phone reads the same record by polling.
   */
  app.get("/api/chat/stream/:runId", async (req: Request, res: Response) => {
    // A sign-in that could not be read is a failure, never "not signed in".
    let ctx: Awaited<ReturnType<typeof createContext>>;
    try { ctx = await createContext({ req, res } as never); }
    catch (e) { console.error("[chat stream] sign-in could not be read:", (e as Error)?.message); res.status(500).end(); return; }
    if (!ctx?.user) { res.status(401).end(); return; }
    // Heard before anything is waited for: a reader who leaves during the lookups below must
    // not be left with a timer asking the database about a turn nobody is watching.
    let gone = false;
    req.on("close", () => { gone = true; });
    const { getBusinessByUserId } = await import("../db");
    const { liveRead } = await import("../turnLive");
    let bizId: number | undefined;
    try { bizId = (await getBusinessByUserId(ctx.user.id))?.id; }
    catch (e) { console.error("[chat stream] business could not be read:", (e as Error)?.message); res.status(500).end(); return; }
    if (gone) return;
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders?.();
    const started = Date.now();
    let last = "";
    let asking = false;
    // From memory when this server runs the turn; from the turn's row when another one does
    // (Improvement 38), which is why a look can take a moment and is never started twice.
    const tick = setInterval(async () => {
      if (gone || res.writableEnded) { clearInterval(tick); return; }
      if (asking) return;
      asking = true;
      try {
        // A look that failed sends nothing: an empty turn would wipe what the screen already shows.
        let r: Awaited<ReturnType<typeof liveRead>>;
        try { r = await liveRead(String(req.params.runId).slice(0, 100), bizId); }
        catch (e) { console.error(`[chat stream] turn could not be read this look: ${(e as Error)?.message}`); return; }
        if (gone || res.writableEnded) return;
        const body = JSON.stringify(r ?? { steps: [], done: false, stopping: false, draft: "" });
        if (body !== last) { res.write(`data: ${body}\n\n`); last = body; }
        if (r?.done || Date.now() - started > 5 * 60_000) { clearInterval(tick); res.end(); }
      } finally {
        asking = false;
      }
    }, 150);
    req.on("close", () => clearInterval(tick));
  });

  app.get("/api/social-image/:id", async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).end();
      // Scope to the owner: img requests are same-origin and carry the session cookie.
      const token = req.cookies?.[COOKIE_NAME];
      const payload = token ? await verifyToken(token) : null;
      if (!payload) return res.status(401).end();
      const biz = await getBusinessByUserId(payload.userId);
      const post = await getSocialPostImage(id);
      if (!biz || !post || post.businessId !== biz.id || !post.imageUrl) return res.status(404).end();

      // External URL (real object storage) → just redirect.
      if (!post.imageUrl.startsWith("data:")) return res.redirect(post.imageUrl);

      const match = /^data:([^;]+);base64,([\s\S]*)$/.exec(post.imageUrl);
      if (!match) return res.status(404).end();
      const [, mime, b64] = match;
      const buf = Buffer.from(b64, "base64");
      res.setHeader("Content-Type", mime || "image/png");
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
      return res.end(buf);
    } catch (err) {
      console.error("[social-image] failed:", err);
      return res.status(500).end();
    }
  });

  // Twilio Voice webhook routes (Twilio sends application/x-www-form-urlencoded)
  app.post("/api/twilio/voice", handleIncomingCall);
  app.post("/api/twilio/voice/turn", handleVoiceTurn);
  app.post("/api/twilio/voice/transcription", handleTranscription);
  app.post("/api/twilio/voice/recording", handleRecordingComplete);
  app.post("/api/twilio/voice/status", handleCallStatus);
  app.post("/api/twilio/sms", handleReviewSms); // inbound text → live review wall
  // Inbound texts to numbers a module mapped to its own records (e.g. a property's
  // tenant line). Modules register handlers via registerInboundSmsHandler from their
  // registerRoutes hook; unclaimed texts are logged and dropped. Never auto-replies.
  app.post("/api/twilio/sms/inbound", handleInboundSms);
  // A reply from a customer a business texted (New feature 92), on this door too: that business's chat or STOP.
  void import("../twilioInbound").then(async (m) => {
    const { routeCustomerReply } = await import("../customerText");
    m.registerInboundSmsHandler((msg) => routeCustomerReply({ from: msg.from, body: msg.body }));
  }).catch((e) => console.error(`[boot] customer text replies are NOT routed: ${(e as Error)?.message}`));

  // Stripe checkout session creation, user identity derived from JWT session
  app.post("/api/stripe/checkout", async (req, res) => {
    try {
      // Authenticate from cookie, not from client-supplied body
      const token = req.cookies?.[COOKIE_NAME];
      if (!token) {
        return res.status(401).json({ error: "Authentication required" });
      }
      const payload = await verifyToken(token);
      if (!payload) {
        return res.status(401).json({ error: "Invalid session" });
      }
      const user = await getUserById(payload.userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      // The plan is the account owner's (New feature 83): a person added to the account is
      // refused in plain words and nothing is started.
      const refused = await (await import("../people")).refusedFor(user.id, "billing.manage");
      if (refused) return res.status(403).json({ error: refused });
      const origin = (req.headers.origin as string) ?? "";
      const url = await createCheckoutSession(user.id, user.email, user.name ?? "", origin);
      return res.json({ url });
    } catch (err) {
      console.error("[Stripe] Checkout error:", err);
      return res.status(500).json({ error: "Failed to create checkout session" });
    }
  });
  // CORS for the tRPC API. It was opened for the embeddable widget (widget.js), which now
  // calls the one visitor chat at /api/sam (samChat.ts sets its own CORS; G3.14a), so the
  // API allows any origin as before. We do NOT enable credentials, so this never exposes
  // cookie-authed endpoints cross-site (those still require the same-origin cookie);
  // the dashboard talks to the API same-origin and is unaffected.
  app.use("/api/trpc", (req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    res.header("Access-Control-Max-Age", "86400");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      // A real server fault in a request reaches our phones (Improvement 41). A refusal the
      // code raised on purpose is not one.
      onError: ({ error, path }) => { reportRequestError(path, error); },
    })
  );
  // Public server-rendered microsites (/s/:slug), MUST be before the SPA catch-all
  // so crawlers get real HTML + meta + JSON-LD, not the React shell.
  registerMicrositeRoutes(app);
  // The publish-by-chat Live Page (/p/:businessId + /embed/page/:businessId), same
  // constraint as the microsites: server HTML must win over the SPA catch-all.
  registerSiteRoutes(app);
  registerLivePageRoutes(app);
  // His blog page, made on the server (website item 3).
  registerBlogRoutes(app);
  // Sam's public chat on the Live Page, same public posture, JSON instead of HTML.
  registerSamRoutes(app);
  // Shared client-facing documents (/d/:slug), same public posture.
  // Every module's own public routes. Adding a trade registers its own.
  for (const m of allModules()) m.registerRoutes?.(app);
  // robots.txt / sitemap.xml / llms.txt over every hosted page, the discovery half of
  // catalog row 41. Also before the SPA catch-all, for the same reason.
  registerCrawlerRoutes(app);
  registerPrintRoutes(app);
  registerReviewMediaRoutes(app);
  // Paid Ads: OAuth connect for the owner's own Meta/Google ad account (gated by
  // PAID_ADS_LIVE until the platform app review lands).
  registerAdOAuthRoutes(app);

  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  // A crash tells our team before the process stops (Improvement 41). It still stops.
  watchForCrashes();

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    announceTenantMode();
    // The database's migration and the code's, in one line (the owner, 10-22: a test database behind the code cost a paid read).
    void import("../dbVersion").then((m) => m.announceMigrations());
    // Every setting is checked against the one list (Improvement 42): missing, not accepted,
    // no longer read, or set under a name nothing reads. A line in the log, never a stop.
    announceSettings();
    // Traces in the open standard, only when an address for them is set (Improvement 123).
    void import("./otel").then((m) => m.startTracing()).then((on) => { if (on) console.log("[Traces] OpenTelemetry spans are being sent"); }).catch((e) => console.warn(`[Traces] could not start: ${(e as Error)?.message}`));
    startScheduler();
    // A message caught by the last restart is answered now (Bug 30). The turn runs through
    // the same chat handler as if the owner had just sent it; nothing reads req or res.
    startTurnRecovery((user, input) =>
      appRouter.createCaller({ req: {} as never, res: {} as never, user }).dashboard.chat(input as never));
    // A message he sent while a reply was being written is answered the same way, as his own turn, in
    // order, when the turn before it ends (server/queuedTurns.ts). Set wherever this server answers chat.
    // An attachment emailed to his reports address is added as his own upload, through the same procedure (plan item d).
    void import("../emailInbox").then((m) => m.setReportUploader((user, input) =>
      appRouter.createCaller({ req: {} as never, res: {} as never, user: user as never }).business.addDocument(input)));
    setQueuedTurnRunner((user, input) =>
      appRouter.createCaller({ req: {} as never, res: {} as never, user }).dashboard.chat(input as never));
    // And the slow work a restart cut is started again, once (Improvement 87).
    startJobRecovery();
    // After listening, never before: a slow check must not delay the first request.
    // Its result kept for /api/health (watch.ts notePdfRenderer): the live smoke reads it there.
    void import("../deliverables/pdf").then((m) => m.checkPdfRenderer())
      .then(async (ok) => (await import("../watch")).notePdfRenderer(ok)).catch((e) => optionalRead("the PDF renderer check", e));
  });

  /**
   * A DEPLOY STOPS THIS PROCESS ONLY AFTER THE NEXT ONE IS UP (Bug 30).
   *
   * Railway sends SIGTERM once the new deployment is live, then SIGKILL after
   * deploy.drainingSeconds (railway.json). Node's default on SIGTERM is to die on the
   * spot, which is how a reply was lost mid-turn on 09-26. So: take no new work, stop
   * the scheduler (the new process runs it now), let the turns and background jobs
   * already running finish, then leave. A turn that outlives the window is picked up by
   * the next process (server/turnRecovery.ts).
   */
  process.once("SIGTERM", () => {
    const windowS = Number(process.env.RAILWAY_DEPLOYMENT_DRAINING_SECONDS) || 180;
    const busy = () => turnsInFlight() + backgroundJobsRunning() + (schedulerBusy() ? 1 : 0);
    console.log(`[Shutdown] SIGTERM: finishing ${turnsInFlight()} turn(s) and ${backgroundJobsRunning()} background job(s) before exiting`);
    stopScheduler();
    stopTurnRecovery();
    stopJobRecovery();
    server.close();
    server.closeIdleConnections?.();
    void untilIdle(busy, Date.now() + (windowS - 5) * 1000).then((idle) => {
      console.log(idle ? "[Shutdown] all work finished, exiting" : `[Shutdown] ${busy()} still running at the deadline; the next process picks the turns up`);
      // A moment for the last fire-and-forget writes (memory capture) to land.
      setTimeout(() => process.exit(0), 1000);
    });
  });
}

startServer().catch(console.error);
