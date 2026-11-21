/**
 * THE CONNECTIONS SCREEN (New feature 84; the owner, 10-03: "once a client signs up, we show them a
 * button to connect" everything they already have).
 *
 * Every business: the Google profile, Google Drive, the customer list, and a ChatGPT, Claude or
 * Gemini history. A trade adds its own through its module (`connections`). Each says where it
 * stands, read from what is on file; nothing is stored here.
 */
import { isNotNull } from "drizzle-orm";
import { businessDocuments } from "../drizzle/schema";
import type { Connection } from "../shared/connections";
import { ENV } from "./_core/env";
import { getBusinessById } from "./db";
import { CONTACT } from "./entities/horizontal/contact";
import { UPLOAD } from "./entities/horizontal/upload";
import { rowsOf } from "./entities/store";


const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Every business's connections. */
export async function sharedConnections(businessId: number): Promise<Connection[]> {
  const biz = (await getBusinessById(businessId)) as { gmbAccessToken?: string | null } | null;
  const googleReady = !!ENV.googleClientId && !!ENV.googleClientSecret;
  // His contacts and his imported chat histories (by their typed source, item 2.8), each through its contract.
  const people = (await rowsOf(CONTACT, businessId)).length;
  const histories = (await rowsOf(UPLOAD, businessId, {}, { where: [isNotNull(businessDocuments.chatSource)] })).length;
  const driveReady = !!process.env.GOOGLE_PICKER_API_KEY && !!process.env.GOOGLE_CLOUD_PROJECT_NUMBER && googleReady;
  return [
    {
      key: "google_profile", label: "Google Business Profile", brings: "Your reviews and your listing, so replies and posts can go out from here.",
      ...(biz?.gmbAccessToken ? { state: "connected" as const, detail: "Connected. Reviews sync by themselves.", action: { label: "Settings", go: "/app/settings#google" } }
        : googleReady ? { state: "none" as const, detail: "Not connected yet.", action: { label: "Connect", href: "/api/auth/google/start" } }
          : { state: "not_available" as const, detail: "Not set up on our side yet. It will be offered here as soon as it is." }),
    },
    {
      key: "google_drive", label: "Google Drive", brings: "The files you choose, read as if you had uploaded them: exports, leases, reports.",
      ...(driveReady ? { state: "none" as const, detail: "Choose files or a folder and they are read.", action: { label: "Choose files", go: "drive:pick" } }
        : { state: "coming" as const, detail: "Coming soon. Until then, drop files into the chat." }),
    },
    {
      key: "customers", label: "Your customer list", brings: "The people you already know, so reviews, campaigns and follow-ups reach them.",
      state: people ? "some" : "none", detail: people ? `${plural(people, "customer")} on file.` : "Nobody on file yet.",
      action: { label: people ? "Open Customers" : "Upload a list", go: "/app/customers" },
    },
    {
      key: "chat_history", label: "ChatGPT, Claude or Gemini history", brings: "What you have already told another assistant about your business, so nothing is lost by switching.",
      state: histories ? "some" : "none",
      detail: `${histories ? `${plural(histories, "export")} read. ` : ""}To bring one in: ChatGPT, Settings, Data controls, Export data (a link comes by email). Claude, Settings, Privacy, Export data. Gemini, Google Takeout, My Activity, Gemini Apps. Then drop the file into the chat.`,
      action: { label: "Open the chat", go: "/app" },
    },
  ];
}

/** Every connection for this business: its trade's after every business's. */
export async function connectionsFor(businessId: number): Promise<Connection[]> {
  const shared = await sharedConnections(businessId);
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const mod = moduleById(await moduleForBusiness(businessId) as never);
  const trade = mod?.connections ? await mod.connections(businessId) : [];
  return [...shared, ...trade];
}
