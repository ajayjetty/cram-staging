// Open a feed item's link. Most are routes; the sentinel "oj:gameplan" instead opens
// the Game Plan morph (owned by the top-bar island) via a global event, since the plan
// isn't a standalone page anymore.
export function openFeedLink(link: string | null | undefined, navigate: (to: string) => void) {
  if (!link) return;
  if (link === "oj:gameplan") { window.dispatchEvent(new Event("oj:open-gameplan")); return; }
  navigate(link);
}

// Warm the target list's cache the moment a feed deep-link is clicked (or hovered), so the
// page has its rows ready, or already in flight, on mount, instead of only starting the
// fetch after it renders.
//
// ⚠️ THIS IS WHY A DEEP-LINK USED TO SIT ON THE TAB FOR SECONDS BEFORE JUMPING.
//
// The scroll is not slow; the DATA is. `useFocusParam` waits for `!isLoading` before it can
// find the row, so the wait an owner sees IS the query round-trip to a remote database. The
// map below only covered /marketer, /social-media and /reputation, every other
// destination fell straight through this function and prefetched nothing, which is exactly
// the set of links that felt broken: microsites, designs, loyalty, co-marketing, contacts.
//
// A route is listed here with the queries that page fires WITH NO ARGUMENTS on mount -
// those are the ones that gate the row appearing. Parameterised queries (a single
// microsite's leads, one partnership's messages) are deliberately left out: they depend on
// a selection that has not happened yet, so prefetching them would spend a request on a
// row the owner may never open.
//
// Keep this in step when a new page becomes a deep-link target, a missing entry is not an
// error, it is just a slow link, which is the failure mode that is hard to notice.
const PREFETCH: Record<string, (u: any) => void> = {
  "/marketer": (u) => u.marketer.getCampaigns.prefetch(),
  "/social-media": (u) => u.socialPosts.listMine.prefetch(),
  "/reputation": (u) => {
    u.reputation.getReviews.prefetch();
    u.reputation.getResponses.prefetch();
  },
  "/microsites": (u) => u.microsites.list.prefetch(),
  "/design": (u) => u.design.list.prefetch(),
  "/loyalty": (u) => {
    u.loyalty.get.prefetch();
    u.loyalty.members.prefetch();
  },
  "/co-marketing": (u) => {
    u.coMarketing.listPartnerships.prefetch();
    u.coMarketing.listCampaigns.prefetch();
  },
  // /contacts and /retention are the same page (App.tsx routes both to Retention).
  "/contacts": (u) => u.retention.listContacts.prefetch(),
  "/retention": (u) => u.retention.listContacts.prefetch(),
  "/offers": (u) => u.offers.list.prefetch(),
  "/appointments": (u) => u.appointments.list.prefetch(),
  "/task-queue": (u) => u.taskQueue.listMine.prefetch(),
  "/review-requests": (u) => {
    u.retention.listContacts.prefetch();
    u.reviewRequests.listRequests.prefetch();
  },
  "/geo-seo": (u) => u.geo.getScore.prefetch(),
};

export function prefetchFeedLink(utils: any, link?: string | null) {
  if (!link) return;
  const path = link.split("?")[0];
  try {
    PREFETCH[path]?.(utils);
  } catch {
    /* prefetch is an optimization only, never block navigation on it */
  }
}
