/**
 * Posting a drafted social post: now, or at a time the owner said.
 *
 * The approve button on the old page and the sentence in chat are one act: the post
 * is queued for the connector (Zernio) when the platform is connected, and marked as
 * needing a person when it is not, with the platform's own reason kept on the row. The
 * scheduler publishes what is queued once its time has come (`scheduledAt`), so
 * "post it Friday at six" is the same queue with a time on it. Nothing here publishes
 * without the owner's word, which is the sentence that reached this file.
 */
import { notifyOwner } from "./_core/notification";
import { addTurnCard } from "./_core/turnPayload";
import { backgroundWriteFailed } from "./notRead";
import type { ListCard } from "../shared/cards";
import {
  getBusinessByUserId,
  getSocialConnection,
  getSocialPostsByBusiness,
  insertActivityLog,
  insertFeedItem,
} from "./db";
import { makePost, writePost } from "./posts";
import { notPostedHere, unavailableReason } from "./socialConnector";
import { formatInZone, HOW_TO_TYPE_A_DAY, resolveDueAt } from "./timezone";
import { forClaude, idOf, passed, whichOne } from "./whichOne";

type Biz = NonNullable<Awaited<ReturnType<typeof getBusinessByUserId>>>;

export type ApproveResult = { status: "queued" | "manual_required"; blockedReason: string | null; platform: string; scheduledAt: Date | null };

/**
 * Approve one post. Queued when the connector can publish to that platform for this
 * business; needing a person otherwise, with the reason on the row. `scheduledAt` holds
 * it in the queue until then.
 */
export async function approveSocialPost(
  biz: Biz, userId: number | null, postId: number, opts: { scheduledAt?: Date | null } = {},
): Promise<ApproveResult> {
  const posts = await getSocialPostsByBusiness(biz.id);
  const post = posts.find((p) => p.id === postId);
  if (!post) throw new Error("That post is gone.");
  // The connection decides queued or by hand: unread, nothing is written (it throws).
  const conn = await getSocialConnection(biz.id, post.platform);
  const blocked = post.platform === "google"
    ? null
    : unavailableReason(post.platform, (conn as { providerProfileKey?: string | null } | undefined)?.providerProfileKey ?? null);
  const canAutoPublish = post.platform === "google" || !blocked;
  const status = canAutoPublish ? "queued" : "manual_required";
  await writePost(biz.id, postId, {
    status,
    failureReason: canAutoPublish ? null : blocked,
    ...(opts.scheduledAt !== undefined ? { scheduledAt: opts.scheduledAt } : {}),
  }, { op: "approve" });
  const when = opts.scheduledAt ? ` for ${formatInZone(opts.scheduledAt, biz.timezone ?? undefined)}` : "";
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "social",
    content: canAutoPublish
      ? `✅ Post approved and queued to publish to ${post.platform}${when}.`
      : `✅ Post approved. ${blocked} We'll post it to ${post.platform} by hand.`,
    metadata: { platform: post.platform, postId, autoPublish: canAutoPublish },
  } as never).catch((e) => backgroundWriteFailed("the post approved note in the feed", e));
  if (!canAutoPublish) {
    notifyOwner({
      title: `Social Post Approved: ${biz.name}`,
      content: `${biz.name} approved a ${post.platform} post for manual publishing.\n\nContent:\n${post.content}`,
    }).catch((e) => backgroundWriteFailed("the manual post note to our team", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: userId ? "human" : "system", actorId: userId ?? undefined,
    action: "social_post_approved", details: `${post.platform} post #${postId} approved, status: ${status}${when}`,
  } as never).catch((e) => backgroundWriteFailed("the post approved activity log", e));
  return { status, blockedReason: blocked ?? null, platform: post.platform, scheduledAt: opts.scheduledAt ?? null };
}

export type PostSocialArgs = { postId?: number | string; post?: string; when?: string; platform?: string };

/** The drafts as candidates for Claude, newest first, each with its #id. */
const draftCandidates = (drafts: Array<{ id: number; platform: string; content: string }>) =>
  drafts.map((p) => ({ id: p.id, line: `${p.platform}: "${p.content.replace(/\s+/g, " ").slice(0, 60)}"` })); // parse-only: whitespace tidy

/**
 * "Post it." "Post it Friday at six." The draft Claude names by its #id (postId), and no
 * other: the newest draft, or one whose words held the words passed, is never taken (the
 * audit, 10-05). With no id nothing is posted and the drafts are listed for Claude. A time
 * in their words, read in their zone, or none; then approve.
 */
export async function execPostSocial(biz: Biz, userId: number, args: PostSocialArgs = {}): Promise<string> {
  const drafts = (await getSocialPostsByBusiness(biz.id)).filter((p) => p.status === "draft").sort((a, b) => b.id - a.id);
  if (!drafts.length) return `There is no drafted post waiting. Nothing was posted.\n\n${forClaude("create_social_post drafts one; post_social with its postId posts it.")}`;
  const wantId = idOf(args.postId);
  const picked = wantId != null ? drafts.find((p) => p.id === wantId) : undefined;
  if (!picked) {
    return whichOne({
      tool: "post_social", arg: "postId", what: "drafted post", done: "posted or queued",
      unknown: passed(args.postId) ? `There is no drafted post #${String(args.postId).replace(/^#/, "").trim()}.` : undefined, // parse-only: the # in front of an id
      candidates: draftCandidates(drafts),
    });
  }
  // "Post this to Instagram and Facebook": one door, each platform in turn. A platform
  // with no draft of its own gets a copy of the draft Claude named, then the same queue.
  // parse-only: the platforms Claude typed, split at the commas and "and" of its own list
  const named = (args.platform ?? "").toLowerCase().split(/[,&/]|\band\b|\bplus\b/).map((s) => s.trim()).filter(Boolean);
  if (named.length > 1) {
    const out: string[] = [];
    for (const plat of named) {
      const notHere = notPostedHere(plat);
      if (notHere) { out.push(`${plat}: nothing was posted. ${forClaude(notHere)}`); continue; }
      if (plat === picked.platform) { out.push(await execPostSocial(biz, userId, { ...args, platform: undefined, postId: picked.id })); continue; }
      let copy: unknown;
      try { copy = await makePost(biz.id, { platform: plat as never, content: picked.content, imageUrl: picked.imageUrl, imagePending: false, status: "draft", requestedBy: "AI Orchestrator" }, { op: "copy" }); }
      catch (e) { out.push(`${plat}: could not make a copy for it, so nothing was posted there. The error: ${(e as Error)?.message ?? String(e)}`); continue; }
      if (!copy) { out.push(`${plat}: could not make a copy for it.`); continue; }
      out.push(await execPostSocial(biz, userId, { ...args, platform: undefined, postId: (copy as { id: number }).id }));
    }
    return out.join("\n\n");
  }
  const wantPlatform = (args.platform ?? "").trim().toLowerCase();
  const notHere = notPostedHere(wantPlatform);
  if (notHere) return `Nothing was posted. ${forClaude(notHere)}`;
  if (wantPlatform && picked.platform !== wantPlatform) {
    return `Nothing was posted: draft #${picked.id} is a ${picked.platform} post, not ${wantPlatform}.\n\n${forClaude(`pass platform only when it is the draft's own, or name a ${wantPlatform} draft by its #id.`)}`;
  }
  const post = picked;

  let scheduledAt: Date | null = null;
  if (args.when?.trim()) {
    scheduledAt = resolveDueAt(args.when, biz.timezone);
    if (!scheduledAt) return `Nothing was queued: the day and time to post it could not be understood.\n\n${forClaude(`when came as "${args.when.slice(0, 80)}". Pass the day and time in his zone like 2026-10-09T18:00 (${HOW_TO_TYPE_A_DAY}), or leave when out to post now; when what he said is not one day and time, ask him. Then call post_social again now with the same arguments and that when.`)}`;
    if (scheduledAt.getTime() < Date.now() - 60_000) return `"${args.when}" reads as ${formatInZone(scheduledAt, biz.timezone ?? undefined)}, which has passed. Nothing was queued.\n\n${forClaude("post_social takes when as a day and time still to come, ISO in his zone, or no when to post now.")}`;
  }

  const r = await approveSocialPost(biz, userId, post.id, { scheduledAt });
  const whenWord = scheduledAt ? formatInZone(scheduledAt, biz.timezone ?? undefined) : null;
  const firstLine = post.content.split("\n").find((l) => l.trim()) ?? "";
  const card: ListCard = {
    kind: "list",
    title: r.status === "queued"
      ? (whenWord ? `Queued for ${whenWord}` : `Queued to post now`)
      : `Saved, not posted: ${post.platform} is not connected`,
    rows: [{
      name: `${post.platform} · ${firstLine}`,
      // rule4-ok: a publish result's own reason words, not a goal step's fact; never stored
      meta: r.status === "queued" ? (whenWord ? `Goes out ${whenWord}` : "Goes out in the next run") : `${r.blockedReason ?? "Needs a connected account"}${whenWord ? ` Time kept: ${whenWord}.` : ""}`,
      right: r.status === "queued" ? "queued" : "needs you",
      tone: r.status === "queued" ? undefined : ("gap" as const),
    }],
    total: 1,
    rightLabel: "state",
    links: r.status === "queued"
      ? [{ label: "See the queue", link: "/app/library/posts", primary: true }]
      : [{ label: `Connect ${post.platform}`, link: "/social-media", primary: true }, { label: "See the post", link: "/app/library/posts" }],
    note: r.status === "queued"
      ? "It shows under Library, Posts as queued, and can be pulled back before it goes."
      : `Connect ${post.platform} on the Social page (Connect accounts), or post it by hand from Library, Posts.`,
    agent: "social",
  };
  addTurnCard(card);
  return r.status === "queued"
    ? `**${whenWord ? `Queued for ${whenWord}` : "Queued to post now"}** on ${post.platform}: "${firstLine}". ${card.note}\n\n${forClaude("hold_social pulls it back to a draft before it goes.")}`
    // A TIME HE GAVE IS KEPT, AND SAID TO BE KEPT (the bridge, 10-06): "post it Friday at 6" with the
    // platform not connected said only "saved", as if it would go Friday. It cannot go until connected.
    // One full stop after the reason (the test lane's night #15, 10-12: "isn't set up yet..").
    // rule4-ok: a publish result's own reason words, not a goal step's fact; never stored
    : `**Saved, not posted: ${post.platform} is not connected**: ${(r.blockedReason ?? "no account is linked").replace(/\.+$/, "")}. ${whenWord // parse-only: trailing punctuation
      ? `The time given, ${whenWord}, is kept on the post, but it cannot post then or at any time until ${post.platform} is connected.`
      : `It cannot post until ${post.platform} is connected.`} ${card.note}`;
}

/**
 * "Hold that post": a queued post back to draft, before the scheduler takes it. The post Claude names by its #id
 * (postId); the newest queued one, or one whose words held the words passed, is never taken (the owner's rule 14).
 * With no id nothing is held and the queued posts are listed for Claude.
 */
export async function execHoldSocial(biz: Biz, _userId: number, args: { post?: string; postId?: number | string } = {}): Promise<string> {
  const queued = (await getSocialPostsByBusiness(biz.id)).filter((p) => p.status === "queued").sort((a, b) => b.id - a.id);
  if (!queued.length) return "Nothing is queued to post.";
  const wantId = idOf(args.postId);
  const hit = wantId != null ? queued.find((p) => p.id === wantId) : undefined;
  if (!hit) {
    return whichOne({
      tool: "hold_social", arg: "postId", what: "queued post", done: "held",
      unknown: passed(args.postId) ? `There is no queued post #${String(args.postId).replace(/^#/, "").trim()}.` : undefined, // parse-only: the # in front of an id
      candidates: draftCandidates(queued),
    });
  }
  await writePost(biz.id, hit.id, { status: "draft", scheduledAt: null }, { op: "hold" });
  return `Held. The ${hit.platform} post "${hit.content.split("\n").find((l) => l.trim()) ?? ""}" is back to a draft and will not go out.`;
}
