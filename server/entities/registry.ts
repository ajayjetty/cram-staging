/**
 * THE ENTITY REGISTRY, FED BY THE MODULES (entity contracts, 10-17; ENTITY-CONTRACT-DESIGN.md 2.7).
 *
 * No central schema file: horizontal contracts are listed here as they are written (server/), a trade's come from its
 * own module (VerticalModule.entities). The registry is the one place shared code asks for them, so a new vertical adds
 * entities without editing the core loop. A name declared twice is refused at start.
 *
 * A contract reaches the model through the generic doors (records/doors.ts) and the tools whose forms pick its fields;
 * every tool's JSON is made by toolSchema.ts (G3.15: the unused generated-tool maker, entityToolSpec, is deleted).
 */
import type { EntityContract } from "./defineEntity";
import { OUTREACH_PERSON, PRESS_OUTLET, SANDBOX_FILE, TASK } from "./horizontal/task";
import { REVIEW_ENTITIES } from "./horizontal/reviews";
import { CONTACT, CONTACT_TIE } from "./horizontal/contact";
import { APPOINTMENT } from "./horizontal/appointment";
import { CAMPAIGN, CAMPAIGN_RECIPIENT } from "./horizontal/campaign";
import { HELD_SEND, HELD_SEND_RECIPIENT } from "./horizontal/heldSend";
import { VOCABULARY_WORD } from "./horizontal/vocabularyWord";
import { LIVE_BLOCK_ENTITY, LIVE_PAGE, PAGE, PAGE_CHILD_ENTITIES } from "./horizontal/page";
import { OFFER } from "./horizontal/offer";
import { SEGMENT } from "./horizontal/segment";
import { SEQUENCE, SEQUENCE_ENROLMENT, SEQUENCE_STEP } from "./horizontal/sequence";
import { SOCIAL_POST } from "./horizontal/socialPost";
import { WEBSITE } from "./horizontal/website";
import { NOTE, NOTE_LINK, NOTE_PAGE } from "./horizontal/note";
import { VEHICLE } from "./horizontal/vehicle";
import { CALL_LOG } from "./horizontal/callLog";
import { AD_CREATIVE, AD_PLAN } from "./horizontal/adPlan";
import { JOINT_OFFER } from "./horizontal/jointOffer";
import { DESIGN, DESIGN_BLOCK } from "./horizontal/design";
import { PAGE_SECTION, PAGE_SECTION_ITEM, PAGE_SECTION_REF } from "./horizontal/pageSection";
import { GOAL_STEP, GOAL_STEP_BRIEF_LINE } from "./horizontal/goalStep";
import { MEDIA } from "./horizontal/media";
import { PARTNER } from "./horizontal/partner";
import { DOCUMENT, DOCUMENT_LEGAL_FLAG } from "./horizontal/document";
import { TEAM_MEMBER } from "./horizontal/teamMember";
import { PLAY } from "./horizontal/play";
import { BUSINESS, BUSINESS_HOURS, BUSINESS_LEARNING, GEO_QUERY, KEYWORD_PHRASE, RECALL_INTERVAL } from "./horizontal/business";
import { LOYALTY_CARD } from "./horizontal/loyaltyCard";
import { FEATURE_REQUEST } from "./horizontal/featureRequest";
import { EVENT } from "./horizontal/event";
import { GOAL, GOAL_OMITTED_TACTIC, GOAL_PLAN_MONTH, OPPORTUNITY, STRATEGY } from "./horizontal/gamePlanRecords";
import { CUSTOMER_CONVERSATION, CUSTOMER_MESSAGE, ENQUIRY } from "./horizontal/enquiries";
import { FEEDBACK, LOYALTY_PROGRAM, REFERRAL } from "./horizontal/loyaltyRecords";
import { INSPECTION, INSPECTION_ITEM, VEHICLE_SERVICE } from "./horizontal/shopCare";
import { CHANNEL_READING, GEO_AUDIT, GROWTH_READ, GROWTH_READ_IDEA, GROWTH_READ_NEWS } from "./horizontal/readings";
import { PARTNER_MESSAGE, REVIEW_ITEM, SAVED_BUSINESS, TASK_DOCUMENT } from "./horizontal/inbox";
import { DRAFT, DRAFT_CHILD_ENTITIES } from "./horizontal/draft";

/** Horizontal contracts, each owned in server/entities/horizontal/ (G3.5 the task, G3.4 the contact, G3.6 the appointment, G3.9 reviews, replies and requests, G3.7 campaigns and held messages, G3.8 the page and the Live Page, G3.14c offers, saved audiences, sequences, their touches and enrolments, social posts and the website, G3.15 notes, photos and videos, partners and documents). */
export const HORIZONTAL_ENTITIES: EntityContract[] = [TASK as unknown as EntityContract, CONTACT as unknown as EntityContract, APPOINTMENT as unknown as EntityContract, ...REVIEW_ENTITIES, CAMPAIGN as unknown as EntityContract, HELD_SEND as unknown as EntityContract, PAGE as unknown as EntityContract, LIVE_PAGE as unknown as EntityContract,
  OFFER as unknown as EntityContract, SEGMENT as unknown as EntityContract, SEQUENCE as unknown as EntityContract, SEQUENCE_STEP as unknown as EntityContract, SEQUENCE_ENROLMENT as unknown as EntityContract,
  SOCIAL_POST as unknown as EntityContract, WEBSITE as unknown as EntityContract,
  // G3.15: his notes, photos and videos, partners and the documents he hands a client; every record kind is a contract's.
  NOTE as unknown as EntityContract, MEDIA as unknown as EntityContract, PARTNER as unknown as EntityContract, DOCUMENT as unknown as EntityContract,
  // The horizontal record kinds rebuilt on the descriptions (10-18): his Game Plan, his business profile, his team (a record
  // kind for every business, records/horizontal.ts its door; a trade's own entry may stand over it), loyalty cards, what he
  // asked for, his events.
  PLAY as unknown as EntityContract, BUSINESS as unknown as EntityContract, TEAM_MEMBER as unknown as EntityContract, LOYALTY_CARD as unknown as EntityContract,
  FEATURE_REQUEST as unknown as EntityContract, EVENT as unknown as EntityContract,
  // Record kinds of their own since round 2 (10-20; they were store-only): the call history, his ad plans and joint offers,
  // every business's. Each is found by query_records and corrected (held for his yes) or taken off by change_record through
  // its own store, beside the screens and tools that already wrote them through it. A customer's vehicles stay store-only:
  // they are a shop's, and a door here would be every business's.
  CALL_LOG as unknown as EntityContract, AD_PLAN as unknown as EntityContract, JOINT_OFFER as unknown as EntityContract,
  // The words his open lists took on (item 10, 10-21): found by query_records, and what one means said by change_record.
  VOCABULARY_WORD as unknown as EntityContract,
  // The drafts Claude writes (0102, the owner's spec 10-22): read by query_records; written only by the draft tool, never changed in place.
  DRAFT as unknown as EntityContract];

/**
 * THE CONTRACTS WRITTEN THROUGH THEIR STORES THAT ARE NO RECORD KIND OF THE DOORS (G3.15): every write of these goes through
 * its store (one transaction, its change line, marks never deletes), but query_records and change_record do not offer them
 * (their own screens and tools do): a customer's vehicles, the call history, his uploads, ad plans, joint offers, designs,
 * a goal's steps and the pages the crew keeps in the notes table. Offering one as a door is a decision, made here (his team is
 * one since 10-18: HORIZONTAL_ENTITIES).
 */
// His uploads are a record kind of the trade that names its files (10-18: realestate registers UPLOAD; entities/uploadDoor.ts).
// 0045: a Live Page's blocks and a service's recall interval, each its own row now, written through its store.
export const STORE_ONLY_ENTITIES: EntityContract[] = [VEHICLE, DESIGN, PAGE_SECTION, GOAL_STEP, NOTE_PAGE, LIVE_BLOCK_ENTITY, RECALL_INTERVAL,
  // Step 6 (10-19): a contact's ties, rows of their own written through their store by the contact door's op tie and a merge.
  CONTACT_TIE,
  // A draft's rows (0102): written only by the draft door (drafts.ts) and its action (draftAct.ts).
  ...DRAFT_CHILD_ENTITIES] as unknown as EntityContract[];

/**
 * THE CONTRACTS DESCRIBED AND NOT YET ANY DOOR (every table has a definition, 10-19; spec 4.6): every horizontal table that
 * holds a business's records and had no contract has one here, so the description exists, is checked and loads at start
 * (tableCheck.ts). Nothing reads or writes through them yet: their screens and tools keep their own code until step 4 moves
 * them onto the descriptions, and offering one to query_records or change_record is that step's decision. Kept out of
 * allEntities() for that reason (it feeds the doors and the task merge's search). A trade's own are its module's `described`.
 */
export const DESCRIBED_ENTITIES: EntityContract[] = [STRATEGY, GOAL, OPPORTUNITY, ENQUIRY, CUSTOMER_CONVERSATION, CUSTOMER_MESSAGE,
  LOYALTY_PROGRAM, REFERRAL, FEEDBACK, VEHICLE_SERVICE, INSPECTION, INSPECTION_ITEM, GEO_AUDIT, GROWTH_READ, CHANNEL_READING,
  REVIEW_ITEM, TASK_DOCUMENT, SAVED_BUSINESS, PARTNER_MESSAGE,
  // 0045: the business row's child rows written by their own modules (the hours by hoursSave.ts, the keyword map's phrases,
  // the frozen visibility questions, the weekly learnings), each described here.
  BUSINESS_HOURS, KEYWORD_PHRASE, GEO_QUERY, BUSINESS_LEARNING,
  // Step 6 (10-19): the lists JSON held, each a child table of its own record, written by that record's own code.
  OUTREACH_PERSON, PRESS_OUTLET, SANDBOX_FILE, GOAL_PLAN_MONTH, GOAL_OMITTED_TACTIC, GOAL_STEP_BRIEF_LINE, GROWTH_READ_NEWS, GROWTH_READ_IDEA,
  // Step 6 (10-19): the child rows that were JSON lists on their parent's row, each described; written by the parent's door.
  ...PAGE_CHILD_ENTITIES, DESIGN_BLOCK, PAGE_SECTION_ITEM, PAGE_SECTION_REF, NOTE_LINK, CAMPAIGN_RECIPIENT, AD_CREATIVE, HELD_SEND_RECIPIENT,
  // Step 6 (10-19): a document's legal flags, the gate's rows (deliverables/publish.ts writes them).
  DOCUMENT_LEGAL_FLAG] as unknown as EntityContract[];

/**
 * EVERY CONTRACT THERE IS (spec 4.6): the doors' (horizontal and each module's), the store-only ones and the described ones,
 * horizontal and each module's. What the startup check holds every table against. A name twice is refused. Pure.
 */
export function everyContract(modules: Array<{ id: string; entities?: EntityContract[]; described?: EntityContract[] }>): EntityContract[] {
  const out = new Map<string, EntityContract>();
  for (const c of [...HORIZONTAL_ENTITIES, ...STORE_ONLY_ENTITIES, ...DESCRIBED_ENTITIES, ...modules.flatMap((m) => [...(m.entities ?? []), ...(m.described ?? [])])]) {
    if (out.has(c.name)) throw new Error(`entity ${c.name} is registered twice (${out.get(c.name)!.owner} and ${c.owner})`);
    out.set(c.name, c);
  }
  return Array.from(out.values());
}

/** Every contract, horizontal first, then each module's own; a name twice is refused. Pure. */
export function entityRegistry(modules: Array<{ id: string; entities?: EntityContract[] }>, horizontal: EntityContract[] = HORIZONTAL_ENTITIES): Map<string, EntityContract> {
  const out = new Map<string, EntityContract>();
  for (const c of [...horizontal, ...modules.flatMap((m) => m.entities ?? [])]) {
    if (out.has(c.name)) throw new Error(`entity ${c.name} is registered twice (${out.get(c.name)!.owner} and ${c.owner})`);
    out.set(c.name, c);
  }
  return out;
}

/** The registry for the product as it runs: every module the registry of verticals has. */
export async function allEntities(): Promise<Map<string, EntityContract>> {
  const { allModules } = await import("../verticals/registry");
  return entityRegistry(allModules());
}

/** Every contract there is, for the product as it runs: every module the registry of verticals has. */
export async function allContracts(): Promise<EntityContract[]> {
  const { allModules } = await import("../verticals/registry");
  return everyContract(allModules());
}
