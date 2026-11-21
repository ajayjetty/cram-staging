/**
 * A PERSON ON HIS TEAM, ONE CONTRACT, ONE LIST (G3.15b, 10-18). Horizontal: every business has a team.
 *
 * Their name, what they do, how to reach them (a phone and an email, each its own column), and their login on the account
 * when they sign in. There were two lists: the profile's (businesses.team, Settings and the old profile tool) and the
 * brokerage's team page (a notes row of JSON, the team tool). Both are these rows now, read and written through
 * TEAM_MEMBER_STORE (server/team.ts is its door); scripts/copy-g3-15b-1018.ts copied both, merging entries by id.
 *
 * Nothing is deleted (rule 5): a person taken off is marked removed and every read leaves them out; what they held stays in
 * each piece of work's history.
 */
import { teamMembers } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const TEAM_MEMBER = defineEntity({
  name: "team_member",
  label: "person on the team",
  plural: "people on the team",
  owner: "horizontal",
  table: teamMembers,
  // Kept on file and read by nothing (BUILD-1031 rule 1B, declared): profileKeptId, teamFileKeptId.
  unread: [teamMembers.profileKeptId, teamMembers.teamFileKeptId],
  idColumn: teamMembers.id,
  tenantColumn: teamMembers.businessId,
  changeKind: "team_member_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: teamMembers.name, maxLength: 120, describe: "Their name as he gives it." }),
    role: fact.text({ label: "role", column: teamMembers.role, maxLength: 80, describe: "What they do, as he says it (a brokerage's team tool keeps leasing, admin, maintenance or owner)." }),
    phone: fact.text({ label: "phone", column: teamMembers.phone, maxLength: 32, describe: "Their phone number as he gives it." }),
    email: fact.text({ label: "email", column: teamMembers.email, maxLength: 320, describe: "Their email as he gives it." }),
    userId: fact.ref({ label: "login", column: teamMembers.userId, to: "user", describe: "Their login on the account, by #id, when they sign in." }),
  },
  create: { required: ["name"] },
  update: {},
  search: { exclude: { userId: "a login is matched by its own id, never searched" } },
  removable: { column: teamMembers.removedAt, why: "a person taken off the team leaves every list; what they held stays in its history (rule 5)" },
});

export const TEAM_MEMBER_STORE = entityStore(TEAM_MEMBER);
