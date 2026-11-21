/**
 * THE VALUES A RECORD READS THROUGH ITS SOURCE BY ID (RC1, the owner 10-23: no copies; every fact lives in one record): the SQL each
 * contract's `follows` names (defineEntity.ts). A copy written then (a booking's email, a task's deal title) stays as it was written,
 * and is the value only where its source holds none or none is tied. Pure: SQL only.
 */
import { sql, type SQL } from "drizzle-orm";
import { customers, deals, listings, properties, tenancies } from "../../drizzle/schema";
import type { Col } from "./facts";

/** A contact's name, email or number as the contact holds it now, by the id the record keeps; the copy where it holds none. */
export function contactNow(ref: Col, tenant: Col, part: "name" | "email" | "phone", copy: Col): SQL {
  const col = part === "name" ? customers.name : part === "email" ? customers.email : customers.phone;
  return sql`coalesce((select ${col} from ${customers} where ${customers.id} = ${ref} and ${customers.businessId} = ${tenant}), ${copy})`;
}

/** A deal's title as the deal holds it now, by the id the record keeps; the copy where none is tied. */
export function dealTitleNow(ref: Col, tenant: Col, copy: Col): SQL {
  return sql`coalesce((select ${deals.title} from ${deals} where ${deals.id} = ${ref} and ${deals.businessId} = ${tenant}), ${copy})`;
}

/** The address of a deal's building as the building holds it now, by the deal's #id; the copy where the deal has no building. */
export function dealPlaceNow(dealRef: Col, tenant: Col, copy: Col): SQL {
  return sql`coalesce((select ${properties.address} from ${deals} join ${properties} on ${properties.id} = ${deals.propertyId} and ${properties.businessId} = ${deals.businessId} where ${deals.id} = ${dealRef} and ${deals.businessId} = ${tenant}), ${copy})`;
}

/** A building's address as the building holds it now, by its #id; the copy where none is tied. */
export function buildingAddressNow(ref: Col, tenant: Col, copy: Col): SQL {
  return sql`coalesce((select ${properties.address} from ${properties} where ${properties.id} = ${ref} and ${properties.businessId} = ${tenant}), ${copy})`;
}

/** A tenancy's tenant as named now, by the tenancy's #id: their contact's name, else the tenancy's own; the copy where none is tied. */
export function tenancyTenantNow(ref: Col, tenant: Col, copy: Col): SQL {
  return sql`coalesce((select coalesce(${customers.name}, ${tenancies.tenantName}) from ${tenancies} left join ${customers} on ${customers.id} = ${tenancies.customerId} and ${customers.businessId} = ${tenancies.businessId} where ${tenancies.id} = ${ref} and ${tenancies.businessId} = ${tenant}), ${copy})`;
}

/** A deal's space size: its own, said for it, else the one size of the listing on the market it is on (a range is no one size). */
export function dealSizeNow(own: Col, listingRef: Col, tenant: Col): SQL {
  return sql`coalesce(${own}, (select ${listings.sfMin} from ${listings} where ${listings.id} = ${listingRef} and ${listings.businessId} = ${tenant} and (${listings.sfMax} is null or ${listings.sfMax} = ${listings.sfMin})))`;
}

/**
 * A RECIPIENT'S NAME, EMAIL OR NUMBER WHILE ITS MESSAGE HAS NOT GONE: as their contact holds it now, by its #id; once it went, as it went
 * (a sent message is what was sent). `open`: the SQL that is true while the message waits (held, or a draft not done).
 */
export function recipientNow(ref: Col, tenant: Col, part: "name" | "email" | "phone", copy: Col, open: SQL): SQL {
  return sql`case when ${open} then ${contactNow(ref, tenant, part, copy)} else ${copy} end`;
}

/**
 * A LISTING'S WORDS AS PRINTED, WHILE THEY SAY ITS VALUE NOW (L96 the rent, L97 the size and the day it is free): the words a file
 * printed (or he said) stand while a reading prints them beside the listing's value now, or while no value he stated in chat is
 * the value now; once a value he stated in chat is the listing's value and no reading prints its words beside it (a file's words
 * from before he said it, or a newer file whose value his word keeps over), the value now is said from the listing's typed columns.
 * His own words said in chat at or after that value stand (the day it is free is words he may state). Typed comparisons only, no
 * word read. The words stay on the listing and on each reading (rule 5). One text per column, written once with the listing named
 * by `q`: "listings" here (the contract's follows), l in answers.v_suites (0145), so query_records and query_sql read one value.
 */
export function listingWordsSql(q: string): { rentRaw: string; sfRaw: string; availability: string; availablePrecision: string } {
  const c = (n: string) => `${q}."${n}"`;
  const H = `"listingHistory"`;
  const mine = `h."businessId" = ${c("businessId")} and h."listingId" = ${c("id")}`;
  // His statements in chat on this listing, not taken off; found by the readings' (businessId, propertyKey) index first.
  const his = `${H} h where h."businessId" = ${c("businessId")} and h."propertyKey" = ${c("propertyKey")} and h."listingId" = ${c("id")} and h."source" = 'chat' and h."removedAt" is null`;
  const stands = (words: string, values: string[]) => [
    `${c(words)} is null or not (${values.map((v) => `${c(v)} is not null`).join(" or ")})`,
    `or not exists (select 1 from ${his})`,
    `or exists (select 1 from ${H} h where ${mine} and h."${words}" = ${c(words)} and ${values.map((v) => `h."${v}" is not distinct from ${c(v)}`).join(" and ")})`,
    `or not exists (select 1 from ${his} and (${values.map((v) => `h."${v}" is not null`).join(" or ")}) and ${values.map((v) => `(h."${v}" is null or h."${v}" = ${c(v)})`).join(" and ")}`,
    `  and not exists (select 1 from ${H} h2 where h2."businessId" = ${c("businessId")} and h2."listingId" = ${c("id")} and h2."source" = 'chat' and h2."removedAt" is null and h2."${words}" = ${c(words)} and h2."observedAt" >= h."observedAt"))`,
  ].join("\n      ");
  const cents = (n: string) => `to_char(round(${c(n)}::numeric, 2), 'FM999999990.00')`;
  const sf = (e: string) => `to_char(${e}, 'FM999,999,999,990')`;
  const lo = `coalesce(${c("sfMin")}, ${c("sfMax")})`, hi = `coalesce(${c("sfMax")}, ${c("sfMin")})`;
  return {
    rentRaw: `CASE
    WHEN ${c("rentMonthMin")} is null or ${stands("rentRaw", ["rentMin", "rentMax", "rentMonthMin", "rentMonthMax"])}
    THEN ${c("rentRaw")}
    ELSE ${cents("rentMonthMin")}
      || CASE WHEN ${c("rentMonthMax")} is not null and ${c("rentMonthMax")} <> ${c("rentMonthMin")} THEN ' to ' || ${cents("rentMonthMax")} ELSE '' END
      || '/SF/month' || coalesce(', ' || ${c("leaseBasis")}, '') || ' (the asking now; the file printed another asking)'
  END`,
    sfRaw: `CASE
    WHEN ${stands("sfRaw", ["sfMin", "sfMax"])}
    THEN ${c("sfRaw")}
    ELSE ${sf(lo)} || CASE WHEN ${hi} <> ${lo} THEN ' to ' || ${sf(hi)} ELSE '' END || ' SF (the size now; the file printed another size)'
  END`,
    // The day it is free is words a client page, a survey and a tour print: the day he stated is said as a day, unmarked.
    availability: `CASE
    WHEN ${stands("availability", ["availableBy"])}
    THEN ${c("availability")}
    ELSE to_char(${c("availableBy")}, 'FMMon FMDD, YYYY')
  END`,
    // How exact the day is belongs to the day it was read with: a day he stated in chat has none on file (the chat form takes a day).
    // Typed as its column (varchar(8)), so the view keeps its column's type.
    availablePrecision: `(CASE
    WHEN ${c("availablePrecision")} is null or ${c("availableBy")} is null
      or not exists (select 1 from ${his})
      or exists (select 1 from ${H} h where ${mine} and h."availableBy" = ${c("availableBy")} and h."availablePrecision" = ${c("availablePrecision")})
      or not exists (select 1 from ${his} and h."availableBy" = ${c("availableBy")})
    THEN ${c("availablePrecision")}
  END)::varchar(8)`,
  };
}

/** The listing's words that follow its value now (listingWordsSql), as the market listing contract's follows read them. */
export function listingWordsNow(): { rentRaw: SQL; sfRaw: SQL; availability: SQL; availablePrecision: SQL } {
  const t = listingWordsSql(`"listings"`);
  return { rentRaw: sql.raw(t.rentRaw), sfRaw: sql.raw(t.sfRaw), availability: sql.raw(t.availability), availablePrecision: sql.raw(t.availablePrecision) };
}
