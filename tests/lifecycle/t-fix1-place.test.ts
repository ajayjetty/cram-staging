/**
 * FIX 1, A LAPTOP'S WORK IS NEVER TAKEN BY PRODUCTION (the owner's go, 10-21: jobs 3194, 3198, 3199 and his turn 3201, made by the
 * laptop app under `railway run`, were stamped "production" and production ran them again, paid, on its own code). Expected:
 *  - the laptop app's environment as `railway run` gives it (RAILWAY_ENVIRONMENT_NAME production, no deployment variable): its place
 *    is local-development; JOB_PLACE, when set, is its place; a Railway deployment (RAILWAY_GIT_COMMIT_SHA or RAILWAY_DEPLOYMENT_ID)
 *    keeps its environment's name, production;
 *  - a job left running by a server of another place, gone quiet, is not taken over here; one of this server's own place is.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows } from "./helpers";

describe("fix 1: work is taken over only in its own place", () => {
  it("places a laptop apart from production, and takes over only its own place's cut jobs", async () => {
    const { placeOf, PLACE } = await import("../../server/_core/place");
    const laptop = { NODE_ENV: "development", RAILWAY_ENVIRONMENT_NAME: "production", RAILWAY_ENVIRONMENT: "production", RAILWAY_SERVICE_NAME: "CramV2" };
    expect(placeOf(laptop).place).toBe("local-development");
    expect(placeOf({ ...laptop, JOB_PLACE: "dev-laptop" }).place).toBe("dev-laptop");
    expect(placeOf({ NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "production", RAILWAY_GIT_COMMIT_SHA: "469e1b6aa" }).place).toBe("production");
    expect(placeOf({ NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "Testing", RAILWAY_DEPLOYMENT_ID: "d-1" }).place).toBe("Testing");
    expect(placeOf({ NODE_ENV: "production" }).place).toBe("local-production");

    const { bizId } = await newBusiness("fix1");
    const quiet = () => Math.floor(Date.now() / 1000) - 600;
    const job = async (place: string) => (await one<{ id: number }>(`insert into jobs ("businessId", kind, label, status, result, "startedAt")
      values ($1, 'document', 'a read', 'running', $2::text::jsonb, now() - interval '10 minutes') returning id`, [bizId, JSON.stringify({ boot: "a-gone-process", place, beat: quiet(), resume: { name: "no_such_work", args: {} } })])).id;
    const theirs = await job("local-development");
    const mine = await job(PLACE);
    const { recoverCutJobs } = await import("../../server/jobs");
    const { withBusinessScope } = await import("../../server/tenant");
    // In the account's scope: the test database keeps the account wall on, and a read outside every scope sees no row there.
    await withBusinessScope(bizId, () => recoverCutJobs());
    const status = async (id: number) => (await one<{ status: string }>(`select status from jobs where id = $1`, [id])).status;
    expect(PLACE).not.toBe("local-development");
    expect(await status(theirs)).toBe("running");
    expect(await status(mine)).not.toBe("running");
    console.log(`fix 1: this server's place ${PLACE}; a cut job of local-development left running, one of ${PLACE} ended (${await status(mine)})`);
    expect((await rows(`select id from jobs where id = $1 and result->>'boot' = 'a-gone-process'`, [theirs])).length).toBe(1);
  });
});
