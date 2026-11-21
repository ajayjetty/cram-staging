/** Adapter registry, the only thing the rest of the app imports. */
import { metaAdapter } from "./meta";
import { googleAdapter } from "./google";
import type { AdPlatform, AdPlatformAdapter } from "./types";

const ADAPTERS: Record<AdPlatform, AdPlatformAdapter> = {
  meta: metaAdapter,
  google: googleAdapter,
};

export const getAdapter = (platform: AdPlatform): AdPlatformAdapter => ADAPTERS[platform];
export const AD_PLATFORMS: AdPlatform[] = ["meta", "google"];

export * from "./types";
