/**
 * EVERY BUSINESS'S ANSWERS VIEW WHOSE ROWS ARE ONE KIND (build-1031 Rule 1B; kindViews.ts): its contacts. A trade lists its own beside
 * its sheets (the real estate trade: verticals/realestate/kindViewSpecs.ts); the generator and the check read both. Pure.
 */
import type { KindView } from "./kindViews";
import { CONTACT } from "../entities/horizontal/contact";
import type { EntityContract } from "../entities/defineEntity";

export const SHARED_KIND_VIEWS: KindView[] = [{ view: "v_contacts", contract: () => CONTACT as unknown as EntityContract, idColumn: "contact_id" }];
