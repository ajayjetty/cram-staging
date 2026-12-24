import { describe, expect, it } from "vitest";
import { statementsOf, WALL } from "../../scripts/setup/freshDatabase";

describe("freshDatabase statementsOf", () => {
  it("strips -- comments and matches WALL statements when SQL uses CRLF line endings", () => {
    const sql = [
      "-- comment before role",
      "DO $$ BEGIN",
      "  CREATE ROLE cram_app LOGIN;",
      "EXCEPTION WHEN duplicate_object THEN NULL; END $$;",
      "",
      "-- comment before grant",
      "GRANT USAGE ON SCHEMA public TO cram_app;",
    ].join("\r\n");

    const statements = statementsOf(sql);
    expect(statements).toHaveLength(2);
    expect(WALL.test(statements[0])).toBe(true);
    expect(WALL.test(statements[1])).toBe(true);
  });
});
