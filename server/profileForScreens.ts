/**
 * HIS PROFILE AS THE SCREENS READ IT (0045). The web's Settings and onboarding and the phone app read the profile's lists
 * by the names they always had (hours, brandPhotos, goals, toolsUsed, toolsWanted, preferredChannels, languages); each is
 * made here from its typed home (the hours from businessHours rows, the rest from their typed columns), so neither screen
 * changes. Nothing here is stored. Pure.
 */
import type { Business } from "../drizzle/schema";

export function profileForScreens<B extends Pick<Business, "openingHours" | "brandPhotoUrls" | "goalKeys" | "toolsInUse" | "helpWantedKeys" | "prefersSms" | "prefersEmail" | "languageCodes">>(biz: B) {
  return {
    ...biz,
    hours: biz.openingHours,
    brandPhotos: biz.brandPhotoUrls ?? [],
    goals: biz.goalKeys ?? [],
    toolsUsed: biz.toolsInUse ?? [],
    toolsWanted: biz.helpWantedKeys ?? [],
    preferredChannels: {
      ...(biz.prefersSms != null ? { sms: biz.prefersSms } : {}),
      ...(biz.prefersEmail != null ? { email: biz.prefersEmail } : {}),
    },
    languages: biz.languageCodes ?? [],
  };
}
