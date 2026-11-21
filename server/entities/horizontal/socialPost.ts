/**
 * A SOCIAL POST, ONE CONTRACT (entity contracts, G3.14c, 10-18). Horizontal: every business posts.
 *
 * A post written for one of his social accounts: which platform, its words, where it stands (a draft, approved, queued
 * for a time, posted, or waiting for him to post it by hand), when it is to go and when it went. Every write goes
 * through SOCIAL_POST_STORE, by way of server/posts.ts: each change of its words or its state is a line on the record of
 * changes, so "put it back" is that line's undo (undo_edit and answer_changes), never a copy kept in memory.
 *
 * The row's bookkeeping, never facts and never on the record of changes: its picture (a link that may be the picture
 * itself, kept whole) and whether one is being drawn, his stars and note on the picture, why the platform refused it,
 * and who asked for it. A change of its words that also swaps its picture keeps the picture it replaced on its line, so
 * its undo puts both back.
 */
import { socialPostPlatformEnum, socialPostStatusEnum, socialPosts } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore, registerDomainUndo } from "../store";
import { nullsStated } from "../stated";

export const POST_PLATFORMS = socialPostPlatformEnum.enumValues;
export const POST_STATUSES = socialPostStatusEnum.enumValues;

/** No length is put on his words (rule 1); the column is text. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const SOCIAL_POST = defineEntity({
  name: "social_post",
  label: "post",
  owner: "horizontal",
  table: socialPosts,
  idColumn: socialPosts.id,
  tenantColumn: socialPosts.businessId,
  changeKind: "social_post",
  labelField: "platform", identity: [],
  facts: {
    platform: fact.enum({ label: "platform", column: socialPosts.platform, vocabulary: POST_PLATFORMS, describe: "The account it is for." }),
    content: fact.words({ label: "words", column: socialPosts.content, maxLength: WHOLE, notFor: ["scheduledAt", "status"], describe: "The post's words as written." }),
    status: fact.enum({ label: "status", column: socialPosts.status, vocabulary: POST_STATUSES, describe: "Where it stands: a draft, approved, queued for its time, posted, or waiting to be posted by hand." }),
    scheduledAt: fact.datetime({ label: "goes", column: socialPosts.scheduledAt, describe: "When it is to go, ISO with its offset." }),
    postedAt: fact.datetime({ label: "posted", column: socialPosts.postedAt, describe: "When it went." }),
    // Kept by the post's own doors (build-1031, the desk 10-30: keptByDoors): Claude reads them and never sets one.
    imageUrl: fact.text({ label: "picture", column: socialPosts.imageUrl, maxLength: WHOLE, describe: "Its picture: an address, or the picture itself, kept whole." }),
    imagePending: fact.boolean({ label: "picture being drawn", column: socialPosts.imagePending, describe: "True while its picture is being drawn." }),
    imageRating: fact.integer({ label: "picture rated", column: socialPosts.imageRating, unit: "stars", min: 1, max: 5, describe: "His stars for the picture, 1 to 5." }),
    imageFeedback: fact.words({ label: "note on the picture", column: socialPosts.imageFeedback, maxLength: WHOLE, notFor: [], describe: "His note on the picture." }),
    imageRatedAt: fact.datetime({ label: "picture rated at", column: socialPosts.imageRatedAt, describe: "When he rated the picture." }),
    failureReason: fact.words({ label: "why it did not go", column: socialPosts.failureReason, maxLength: WHOLE, notFor: [], describe: "Why the platform refused it; cleared when it goes." }),
    requestedBy: fact.text({ label: "asked for by", column: socialPosts.requestedBy, maxLength: 255, describe: "Who asked for it." }),
    draftId: fact.integer({ label: "made from the draft", column: socialPosts.draftId, unit: "count", min: 1, describe: "The draft it was made from, by its #id." }),
  },
  keptByDoors: Object.fromEntries(["imageUrl", "imagePending", "imageRating", "imageFeedback", "imageRatedAt", "failureReason", "requestedBy", "draftId"].map((k) => [k, "kept by the post's own doors (posts.ts), never passed"])),
  display: { wholeReadLeavesOut: { imageUrl: "the picture may be the picture itself, kept whole: read when asked for" } },
  create: { required: ["platform", "content"], forbidden: { postedAt: "stamped when it goes" } },
  update: { forbidden: { platform: "a post stays on the account it was written for; another account is another post" } },
  search: { exclude: { scheduledAt: "a post is found by its account and where it stands", postedAt: "a post is found by its account and where it stands" } },
});

export const SOCIAL_POST_STORE = entityStore(SOCIAL_POST);

/**
 * A REWRITE PUT BACK (edit_content, op "rewrite"): its words as they were, and the picture it replaced when it swapped one
 * (kept on its line, `$undo`), written as the line's undo.
 */
registerDomainUndo(SOCIAL_POST.changeKind, ["rewrite"], async (businessId, change) => {
  const p = await SOCIAL_POST_STORE.get(businessId, change.recordId);
  if (!p) return { said: "That post is not on file any more. Nothing was changed.", undone: false };
  const kept = change.before.$undo as { imageUrl?: string | null } | undefined;
  const facts = "content" in change.before ? { content: change.before.content } : {};
  const w = await SOCIAL_POST_STORE.update(businessId, change.recordId, facts, { op: "rewrite", clear: nullsStated(facts), ...(kept && "imageUrl" in kept ? { columns: { imageUrl: kept.imageUrl ?? null } } : {}) });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Put back. The ${p.facts.platform} post reads as it did before the last change.`, undone: true };
});
