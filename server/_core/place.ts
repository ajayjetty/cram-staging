/**
 * WHERE THIS SERVER RUNS, FOR THE WORK IT LEAVES ON THE SHARED DATABASE (fix 1, the owner's go 10-21). A job, a caught turn, a
 * waiting message and the timers' lease each carry the place of the server that made them, and a server takes over only work of
 * its own place. The laptop app runs under `railway run`, which hands it production's environment name: its jobs were stamped
 * "production", and when it stopped, production took them and ran them again on its own code, paid (jobs 3194, 3198, 3199 and
 * his turn 3201, 10-21). So the environment's name alone no longer says where a server runs:
 *  - JOB_PLACE, this server's own setting, when it is set;
 *  - else, only inside a Railway deployment (a deployment's own variables, RAILWAY_DEPLOYMENT_ID or RAILWAY_GIT_COMMIT_SHA,
 *    which `railway run` on a laptop does not have), the environment's name: production stays "production";
 *  - else local-<NODE_ENV>: a laptop, whatever environment its variables came from.
 * Pure: the environment is passed in.
 */
export function placeOf(env: Record<string, string | undefined>): { place: string; from: string } {
  const own = (env.JOB_PLACE ?? "").trim();
  if (own) return { place: own, from: "JOB_PLACE" };
  const deployed = !!(env.RAILWAY_DEPLOYMENT_ID ?? "").trim() || !!(env.RAILWAY_GIT_COMMIT_SHA ?? "").trim();
  const railway = (env.RAILWAY_ENVIRONMENT_NAME ?? "").trim();
  if (deployed && railway) return { place: railway, from: "a Railway deployment's environment" };
  return { place: `local-${env.NODE_ENV ?? "dev"}`, from: railway ? "not a deployment (its Railway environment's name is not its place)" : "no Railway environment" };
}

const here = placeOf(process.env);
/** This server's place, stamped on the work it leaves and the only place whose work it takes over. */
export const PLACE = here.place;
console.log(`[place] this server's place: ${PLACE} (${here.from})`);
