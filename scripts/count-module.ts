/** The real estate module's own counts, for the README's claim (quality/CLAIMS.md, claim 15). */
const { allModules } = await import("../server/verticals/registry");
const m = allModules()[0];
console.log(JSON.stringify({ id: m.id, entities: (m.entities ?? []).length, capabilities: (m.capabilities ?? []).length }));
process.exit(0);
