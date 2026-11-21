/**
 * IS THIS PRODUCTION? Asked before our team is told anything.
 *
 * Telling is for PRODUCTION only: a laptop pointed at the production database never pushes,
 * and neither does another Railway environment (Testing runs with NODE_ENV=production too, on
 * the same database: its alarm would page us as production's, and its "told" record would
 * silence production's own). Off Railway, NODE_ENV alone decides. A test key that reads low
 * used to say "every account is down" and hold production's own warning for six hours
 * (found by review, 10-01).
 */
export const tellsLive = (): boolean => {
  const where = (process.env.RAILWAY_ENVIRONMENT_NAME ?? "").trim().toLowerCase();
  return process.env.NODE_ENV === "production" && (!where || where === "production");
};
