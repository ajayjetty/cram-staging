/** The trade's answers views whose rows are one kind (build-1031 Rule 1B; server/answers/kindViews.ts). Pure. */
import type { KindView } from "../../answers/kindViews";
import type { EntityContract } from "../../entities/defineEntity";
import { MARKET_LISTING, PROPERTY } from "./entities";
import { TENANCY } from "./entities/tenancy";

export const REAL_ESTATE_KIND_VIEWS: KindView[] = [
  { view: "v_suites", contract: () => MARKET_LISTING as unknown as EntityContract, idColumn: "suite_id" },
  { view: "v_properties", contract: () => PROPERTY as unknown as EntityContract, idColumn: "property_id" },
  { view: "v_tenancies", contract: () => TENANCY as unknown as EntityContract, idColumn: "tenancy_id" },
];
