/**
 * A REVIEW, A REPLY TO IT, AND AN ASK FOR ONE: ONE CONTRACT EACH (entity contracts, G3.9, 10-17). Horizontal: every business
 * has reviews, so these live in server/ and register in HORIZONTAL_ENTITIES.
 *
 *  - REVIEW (reviews): what a customer wrote and where, its stars and its day, and whether it is a SAMPLE made to show how
 *    the page works (typed: isSample). A review is kept as the reviewer wrote it: no fact of it is changed after it is on
 *    file. Every count, average, report and drafting path leaves samples out by that column.
 *  - REVIEW_REPLY (reviewResponses): a reply drafted for his yes. It starts as a draft; its state moves only through the
 *    one reply path (server/reviewReplies.ts: approved on his yes, posted only when Google says yes, skipped), each a domain
 *    write of the store. Nothing goes on Google without his yes (rule 6): a reply is never posted without the day of it.
 *  - REVIEW_REQUEST (reviewRequests): one email asking one customer for a review on one review site, and what the email
 *    service reported of it since. Kept as it went; its state moves forward only (resendWebhook.ts) or to answered on his
 *    word.
 *
 * Every fact mirrors today's column, typed. Pure: the stores are reviewStores.ts.
 */
import { reviewRequestPlatformEnum, reviewRequestStatusEnum, reviewRequests, reviewResponseStatusEnum, reviewResponses, reviews } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";

/** Where a review was left: the review sites the product reads or asks for. A stored value outside the list is named as not of its type. */
export const REVIEW_SOURCES = ["google", "yelp", "facebook", "tripadvisor", "healthgrades", "bbb", "avvo", "zillow"] as const;
/** A reply's state, as the database's own enum keeps it. */
export const REPLY_STATUSES = reviewResponseStatusEnum.enumValues;
/** A review site a request asks for, as the database's own enum keeps it. */
export const REQUEST_PLATFORMS = reviewRequestPlatformEnum.enumValues;
/** A request's state, as the database's own enum keeps it. */
export const REQUEST_STATUSES = reviewRequestStatusEnum.enumValues;

/** No cap on words a customer or the crew wrote (rule 1): the column takes any length; this is only the form's bound. */
const ANY_LENGTH = 1_000_000;

export const REVIEW = defineEntity({
  name: "review", label: "review", owner: "horizontal",
  table: reviews, idColumn: reviews.id, tenantColumn: reviews.businessId,
  changeKind: "review", labelField: "author", identity: ["author"],
  facts: {
    source: fact.enum({ label: "review site", column: reviews.platform, vocabulary: REVIEW_SOURCES, describe: "Where it was left: google, yelp, facebook, tripadvisor, healthgrades, bbb, avvo or zillow." }),
    rating: fact.integer({ label: "stars", column: reviews.rating, unit: "count", min: 1, max: 5, short: "stars", describe: "The stars it gave, a whole number from 1 to 5." }),
    author: fact.text({ label: "reviewer", column: reviews.reviewerName, maxLength: 255, describe: "The reviewer's name as the site shows it." }),
    text: fact.words({ label: "what they wrote", column: reviews.reviewText, maxLength: ANY_LENGTH, notFor: [], describe: "What the reviewer wrote, as they wrote it." }),
    postedAt: fact.datetime({ label: "left on", column: reviews.reviewedAt, describe: "When it was left, an ISO date and time." }),
    sample: fact.boolean({ label: "sample", column: reviews.isSample, describe: "True for a review made to show how the page works, never written by a customer." }),
    externalId: fact.text({ label: "Google review", column: reviews.externalId, maxLength: 255, describe: "Google's own id for the review." }),
    helpfulCount: fact.integer({ label: "found helpful", column: reviews.helpfulCount, unit: "count", min: 0, describe: "How many found it helpful." }),
  },
  keptByDoors: Object.fromEntries(["externalId", "helpfulCount"].map((k) => [k, "kept by the review sync, never passed"])),
  // No fact must be given: a review Google gave no stars is kept with none (rule 3, never a made-up figure).
  create: { required: [] },
  update: {
    forbidden: {
      source: "a review is kept as the reviewer left it", rating: "a review is kept as the reviewer left it", author: "a review is kept as the reviewer left it",
      text: "a review is kept as the reviewer left it", postedAt: "a review is kept as the reviewer left it", sample: "a review is a sample or not from when it is made",
    },
  },
});

export const REVIEW_REPLY = defineEntity({
  name: "reviewReply", label: "review reply", plural: "review replies", owner: "horizontal",
  table: reviewResponses, idColumn: reviewResponses.id, tenantColumn: reviewResponses.businessId,
  changeKind: "review_reply", labelField: "text", identity: [],
  parent: { fact: "reviewId", to: () => REVIEW as unknown as EntityContract, read: "whole" },
  facts: {
    reviewId: fact.ref({ label: "review", column: reviewResponses.reviewId, to: "review", describe: "The review's #id." }),
    text: fact.words({ label: "reply", column: reviewResponses.draftContent, maxLength: ANY_LENGTH, notFor: [], describe: "The reply, as it would go on the review site." }),
    status: fact.enum({ label: "state", column: reviewResponses.status, vocabulary: REPLY_STATUSES, describe: "draft, approved, rejected or posted." }),
    approvedAt: fact.datetime({ label: "approved on", column: reviewResponses.approvedAt, describe: "When he said yes to it, an ISO date and time." }),
    postedAt: fact.datetime({ label: "on Google since", column: reviewResponses.postedAt, describe: "When Google took it, an ISO date and time." }),
  },
  create: {
    required: ["reviewId", "text"],
    forbidden: { status: "a reply starts as a draft, held for his yes", approvedAt: "a reply is approved by his yes, after it is drafted", postedAt: "a reply goes on Google only after his yes" },
  },
  update: {
    forbidden: {
      reviewId: "a reply stays on its review", status: "a reply is approved, posted or skipped by the reply path (reviewReplies.ts)",
      approvedAt: "a reply is approved by the reply path", postedAt: "a reply is posted by the reply path",
    },
  },
  rules: [
    // Only a reply still waiting for his yes is reworded: one he approved or that went is kept as it was.
    (f, { op, touched }) => (op === "update" && touched("text") && f.status !== "draft" ? "only a reply still waiting for your yes can be reworded." : null),
    // NOTHING GOES OUT WITHOUT HIS YES (rule 6): a reply is posted only with the day of his yes on file.
    (f, { touched }) => (touched("status", "postedAt") && (f.status === "posted" || f.postedAt != null) && !f.approvedAt ? "a reply goes on Google only after your yes." : null),
    (f, { touched }) => (touched("status", "approvedAt") && f.status === "approved" && !f.approvedAt ? "an approved reply needs the day of your yes." : null),
  ],
});

export const REVIEW_REQUEST = defineEntity({
  name: "reviewRequest", label: "review request", owner: "horizontal",
  table: reviewRequests, idColumn: reviewRequests.id, tenantColumn: reviewRequests.businessId,
  changeKind: "review_request", labelField: "name", identity: ["name"],
  facts: {
    contactId: fact.ref({ label: "contact", column: reviewRequests.customerId, to: "customer", describe: "The contact asked, by #id." }),
    name: fact.text({ label: "who", column: reviewRequests.customerName, maxLength: 255, describe: "The name it was sent to." }),
    email: fact.text({ label: "email", column: reviewRequests.customerEmail, maxLength: 320, sensitive: true, describe: "The email address it went to." }),
    platform: fact.enum({ label: "review site", column: reviewRequests.platform, vocabulary: REQUEST_PLATFORMS, describe: "The site it asks for a review on." }),
    reviewUrl: fact.text({ label: "review link", column: reviewRequests.reviewUrl, maxLength: 512, describe: "The site's own review link, kept for reference." }),
    status: fact.enum({ label: "state", column: reviewRequests.status, vocabulary: REQUEST_STATUSES, describe: "sent, opened, clicked, completed or failed." }),
    sentAt: fact.datetime({ label: "asked on", column: reviewRequests.sentAt, describe: "When it went, an ISO date and time." }),
    sendgridMessageId: fact.text({ label: "mail id", column: reviewRequests.sendgridMessageId, maxLength: 255, describe: "The mail service's own id for the request sent." }),
  },
  keptByDoors: Object.fromEntries(["sendgridMessageId"].map((k) => [k, "kept by the send, never passed"])),
  create: { required: ["email"] },
  update: {
    forbidden: {
      contactId: "a request is kept as it went", name: "a request is kept as it went", email: "a request is kept as it went",
      platform: "a request is kept as it went", reviewUrl: "a request is kept as it went", sentAt: "a request is kept as it went",
      status: "a request's state moves with what the email service reports, or when he says they left one",
    },
  },
});

export const REVIEW_ENTITIES = [REVIEW, REVIEW_REPLY, REVIEW_REQUEST];
