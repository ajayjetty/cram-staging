/**
 * THE SERVER RUNS ON UTC, WHEREVER IT RUNS (Bug 88).
 *
 * Twenty-nine columns in the database are `timestamp without time zone` while the schema
 * declares a zone, so a stored time comes back as a bare wall-clock string and is read in the
 * process's own time zone. Railway runs on UTC, so production reads it right; a server on a
 * laptop in California read every round seven hours late, and "how long have we been waiting"
 * answered "since 11:49pm" for 4:49pm. Imported first, before anything reads a date, so every
 * server runs the way production does. Changing those columns is a separate decision.
 */
process.env.TZ = "UTC";
export {};
