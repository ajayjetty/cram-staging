/**
 * READS ACROSS ACCOUNTS, ON PURPOSE, EACH WITH WHY (step reads2, 10-19). Every read of a record table reaches the database
 * through its contract (the store, a view: entities/view.ts), which reads one business's rows. The reads below are the
 * exceptions a screen, a public page, our staff or the scheduler needs: rows of another account, of every account, or of
 * no account yet known. Each is named by its file and its function (a function written inside it is covered by it).
 *
 * The build check (scripts/hand-reads.mjs, run before every build) fails when a screen reaches a read of a record table
 * that is neither through a contract nor named here, and when a view's read across accounts (acrossAccounts,
 * firstAcrossAccounts) is made outside a function named here. A name here that no longer exists fails it too.
 *
 * Read by the build check only; nothing at run time imports it.
 */
export type DeclaredRead = { file: string; read: string; why: string };

export const CROSS_ACCOUNT_READS: readonly DeclaredRead[] = [
  // ── Sign-in and the account itself ──
  { file: "server/db.ts", read: "getBusinessByUserId", why: "sign-in: the account a login holds, found by the login before any account is known" },
  { file: "server/db.ts", read: "createBusiness", why: "sign-up: the account just made, read back by its holder's login" },
  { file: "server/people.ts", read: "addPerson", why: "adding a person: whether that email already holds an account of its own" },
  { file: "server/_core/auth.ts", read: "registerAuthRoutes", why: "super admin: the accounts a login holds, when that login is closed" },

  // ── Partners: two businesses on one partnership ──
  { file: "server/db.ts", read: "getAllBusinessesExcept", why: "the partner directory: every other account, to pick a partner from" },
  { file: "server/db.ts", read: "getBusinessesByIds", why: "a partner's business, by its id, for its name on a partnership (and our staff's list)" },
  { file: "server/db.ts", read: "getPartnershipsForBusiness", why: "the partnerships another business proposed to him are kept on that business's row" },
  { file: "server/db.ts", read: "getMessagesForPartnerships", why: "a partnership's thread holds both businesses' messages, each kept on its sender's business" },
  { file: "server/db.ts", read: "getPartnershipMessages", why: "one partnership's thread, both businesses' messages" },

  // ── Public pages, by their token: the token is the key and names its business ──
  { file: "server/db.ts", read: "getPartnershipByInviteToken", why: "public: the partner invite page, by its token" },
  { file: "server/db.ts", read: "getInspectionByToken", why: "public: the customer's inspection report page, by its share token" },

  // ── His site's address (0174): unique across every account, and the public page an address names ──
  { file: "server/sitePublic.ts", read: "freeSlug", why: "his site's address: whether another account has those words, now or before (an address is unique)" },
  { file: "server/sitePublic.ts", read: "businessOfSlug", why: "public: the account a site address names, before any account is known" },

  // ── Calls, texts and webhooks: they arrive before anyone knows which account they are for ──
  { file: "server/db.ts", read: "businessByPhone", why: "an incoming call or text: whose number it is" },
  { file: "server/db.ts", read: "businessByTwilioNumber", why: "an incoming call: whose dedicated number was dialed" },
  { file: "server/db.ts", read: "getBusinessBySocialProfileId", why: "the social webhook: the account a provider's profile id is ours for" },

  // ── Our staff and the super admin ──
  { file: "server/routers/staff.ts", read: "queueFor", why: "staff: the managers' queue across the accounts they look after" },
  { file: "server/routers/staff.ts", read: "finishedFor", why: "staff: what our team finished across the accounts they look after" },
  { file: "server/routers/staff.ts", read: "overview", why: "staff: where each account they look after stands" },
  { file: "server/staffRows.ts", read: "rowFacts", why: "staff: each account's facts on the staff list" },
  { file: "server/capabilityGaps.ts", read: "publishedRows", why: "our published list of features, kept on no account" },
  { file: "server/capabilityGaps.ts", read: "othersAsking", why: "how many other accounts asked the same, a count only" },
  { file: "server/capabilityGaps.ts", read: "listShared", why: "how many accounts voted for each published item, a count only" },
  { file: "server/capabilityGaps.ts", read: "staffAsks", why: "staff: every ask on the accounts they look after" },
  { file: "server/db.ts", read: "getAllTasks", why: "super admin: every account's tasks" },
  { file: "server/db.ts", read: "getAllSocialPosts", why: "super admin: every account's posts" },
  { file: "server/weeklyRead.ts", read: "realTurns", why: "our weekly read of real turns: every account but our staff's, with each account's name" },

  // ── The scheduler and the sitemap: every account, one at a time ──
  { file: "server/db.ts", read: "getAllBusinesses", why: "the scheduler, the sitemap and the super admin: every account" },
  { file: "server/db.ts", read: "getActiveBusinesses", why: "the scheduler: the accounts whose holder signed in lately" },
  { file: "server/taskStore.ts", read: "dueUnprocessedTasks", why: "the scheduler: every account's tasks now due" },
  { file: "server/livePage.ts", read: "liveBlockCounts", why: "the sitemap: how many blocks each account's Live Page holds" },
  { file: "server/verticals/realestate/listingCoords.ts", read: "geocodeTick", why: "the scheduler: each account's listings still to place on the map" },
];
