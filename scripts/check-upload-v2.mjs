// THE UPLOAD PIPELINE HAS ONE ROUTE (the owner's additions, 10-22: no silent routing). Runs in front of every build, git-free
// (files read from disk, as codeGrep.mjs does). Fails the build when:
//  1. a file of the pipeline (server/verticals/realestate/uploadV2/) imports a function of the old upload path (the removal list
//     sent to the desk 10-22, items 1-27), or anything of a module only the old path uses;
//  2. a file of the pipeline holds a regular expression or a word match (no regex over model output: the hand-back is typed);
//  3. a file of the pipeline names the custom-field tables or their writers (the upload path writes nothing to them);
//  4. an old upload function has lost its guard (oldPathCalled), so a call from the upload job would no longer throw.
//   node scripts/check-upload-v2.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const RE = "server/verticals/realestate";
const DIR = join(ROOT, RE, "uploadV2");

/** The old upload path's functions, by file: each must call oldPathCalled("<name>") first (item 4), none imported (item 1). */
export const OLD = {
  "reportSpaces.ts": ["sheetInstruction", "readingOfSheet", "newBasesOf", "newWordsSaid", "figuresIn", "namedIn", "inFieldUnit", "sizeEndsOf", "rentPerSfMonth", "spacesOfRead"],
  "marketReportReader.ts": ["earlierReadOf", "storeNothingOf", "putBackEarlierRead", "readByClaude", "readingOfFiles", "readOfFiles", "saveRead", "buildingIdsOf", "listingsCounted", "countSaid", "runReportRead"],
  "listingRows.ts": ["customValueOf", "rowLinesOf", "separatorOf", "figureOf", "rangeOf", "townOf", "listingsOfFile"],
  "reportLayout.ts": ["settleReportRows"],
  "listingsTable.ts": ["fieldsForColumns", "onFileColumns", "writeReportRows", "writeReadingsBack"],
  "columnMaps.ts": ["readColumnMap", "byFactNames", "meaningOf", "meaningsOf", "meaningFor", "storeColumnMap"],
  "sameSpace.ts": ["sameSpacesOnFile"],
  "moveIn.ts": ["availableOn"],
  "requirement.ts": ["structureOf"],
  "places.ts": ["townForZip", "zipInAddress", "townInAddress"],
  "uploadAgainstReading.ts": ["uploadAgainstReading", "logUploadChecks"],
  "basisMeaning.ts": ["keepBases"],
  "resaveFromReading.ts": ["resaveFromReading"],
};
/** Modules only the old path uses (or whose every export is on the list): never imported by the pipeline. */
const OLD_MODULES = ["reportSpaces", "reportLayout", "columnMaps", "sameSpace", "moveIn", "requirement", "places", "uploadAgainstReading", "basisMeaning", "resaveFromReading", "rowCells", "listingForms", "columnMapsOf"];
/** What the pipeline may take from the modules it shares with the old path (the K items: the stores, the identity rule, the job's places). */
const ALLOWED = {
  listingRows: new Set(["identityOf"]),
  listingsTable: new Set(["inImportLine", "writeFileRows", "FileNotSaved", "READER", "buildingKeyOf", "handEditedFields"]),
  marketReportReader: new Set(["turnInPlace", "noteOnReadRow", "stillThere", "SKIPPED"]),
};
const CUSTOM = ["entityAttributeDefs", "entityAttributeValues", "defineCustomField", "writeValuesMany", "fieldsOf", "customFields", "custom:"];
const SITE = /\.match\(|\.matchAll\(|\.test\(|new RegExp|\.search\(|\.replace\(\/|\.split\(\/|(^|[=(,:\s])\/[^/*\s][^/]*\/[gimsuy]*[.,;)\s]/; // parse-only: the build check's own sight of a regex

const failed = [];
const files = readdirSync(DIR).filter((f) => f.endsWith(".ts")).map((f) => join(DIR, f));
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const rel = relative(ROOT, f);
  // 1. imports, static and dynamic, with the names taken.
  const imports = [...text.matchAll(/import\s*(type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)].map((m) => ({ type: !!m[1], names: m[2], from: m[3] })); // parse-only: import lines of our own code
  const dyn = [...text.matchAll(/\{([^}]*)\}\s*=\s*await import\("([^"]+)"\)/g)].map((m) => ({ type: false, names: m[1], from: m[2] })); // parse-only: dynamic imports of our own code
  const chained = [...text.matchAll(/import\("([^"]+)"\)\)\.(\w+)/g)].map((m) => ({ type: false, names: m[2], from: m[1] })); // parse-only: (await import(...)).name
  for (const imp of [...imports, ...dyn, ...chained]) {
    if (imp.type) continue;
    const mod = imp.from.split("/").pop();
    const names = imp.names.split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean); // parse-only: import names
    if (OLD_MODULES.includes(mod)) failed.push(`${rel}: imports ${names.join(", ")} from ${imp.from}, a module of the old upload path`);
    for (const n of names) {
      if (Object.values(OLD).some((l) => l.includes(n))) failed.push(`${rel}: imports ${n} from ${imp.from}, a function of the old upload path`);
      const allowed = ALLOWED[mod];
      if (allowed && !allowed.has(n) && !n.startsWith("type ")) failed.push(`${rel}: imports ${n} from ${imp.from}; the pipeline takes only ${Array.from(allowed).join(", ")} from it`);
    }
  }
  const lines = text.split("\n");
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, ""); // parse-only: comments left out of the build check's own reading
    // 2. no regex or word match.
    if (SITE.test(code)) failed.push(`${rel}:${i + 1}: a regex or word match in the pipeline: ${l.trim().slice(0, 120)}`);
    // 3. nothing of the custom-field tables.
    for (const c of CUSTOM) if (code.includes(c)) failed.push(`${rel}:${i + 1}: names ${c}; the upload path writes nothing to the custom-field tables`);
  });
}
// 4. every old function still guarded.
for (const [file, names] of Object.entries(OLD)) {
  const text = readFileSync(join(ROOT, RE, file), "utf8");
  for (const n of names) if (!text.includes(`oldPathCalled("${n}")`)) failed.push(`${RE}/${file}: ${n} has lost its guard oldPathCalled("${n}")`);
}

if (failed.length) {
  console.error(`check-upload-v2: ${failed.length} problem(s). The upload has one route (extract, validate, save):\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-upload-v2: ${files.length} pipeline files import nothing of the old upload path, hold no regex and write no custom field; ${Object.values(OLD).flat().length} old functions guarded`);
