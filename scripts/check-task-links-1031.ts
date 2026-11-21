/**
 * A TASK MADE WITH A RECORD IN HAND CARRIES ITS LINK (build-1031 Rule 1C, the desk's ruling 10-30, option a): horizontal tasks with no
 * record stay allowed, but code that makes a task while it holds a client search, deal, contact, tenancy or building passes that link.
 * For each task create site (TASK_STORE.create/createMany, createTask): the record ids its enclosing function holds (its parameters and
 * its own declarations named searchId, dealId, contactId, clientId, tenancyId, propertyId, or a search/deal/contact/tenancy/building
 * record), and whether the create's own input names the matching link. A site that holds one and passes none of them is listed, and
 * the count may not grow past scripts/checks-1031-baseline.json ("task-links.missing"). Reads our own source only (parse-only).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const LINK_OF: Record<string, string> = {
  searchId: "searchId", search: "searchId", dealId: "dealId", deal: "dealId", contactId: "contactId", clientId: "contactId", contact: "contactId", client: "contactId",
  tenancyId: "tenancyId", tenancy: "tenancyId", propertyId: "propertyId", building: "propertyId", property: "propertyId",
};
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!p.includes("node_modules")) walk(p); } else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk("server");
const isCreate = (n: ts.CallExpression) => { const t = n.expression.getText(); return t === "TASK_STORE.create" || t === "TASK_STORE.createMany" || t === "createTask" || t.endsWith(".createTask"); };
const missing: string[] = []; let sites = 0;
for (const f of files) {
  if (f.endsWith("server/taskStore.ts")) continue; // the store's own door: it passes what it is given
  const src = readFileSync(f, "utf8");
  if (!src.includes("TASK_STORE.create") && !src.includes("createTask(")) continue;
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && isCreate(n)) {
      sites++;
      let fn: ts.Node | undefined = n.parent;
      while (fn && !ts.isFunctionLike(fn)) fn = fn.parent;
      const held = new Set<string>();
      const take = (name: ts.BindingName) => { if (ts.isIdentifier(name)) { if (LINK_OF[name.text]) held.add(name.text); } else for (const e of name.elements) if (ts.isBindingElement(e)) take(e.name); };
      if (fn && ts.isFunctionLike(fn)) {
        for (const p of fn.parameters) take(p.name);
        const scan = (x: ts.Node) => { if (ts.isVariableDeclaration(x) && x.getStart() < n.getStart()) take(x.name); if (!ts.isFunctionLike(x) || x === fn) ts.forEachChild(x, scan); };
        scan(fn);
      }
      // The task-ties helpers set a link by name (taskTies.ts): dealValues the deal, forValues the contact, tieValues its tie's record.
      const input = n.arguments.map((a) => a.getText()).join(" ").split("dealValues(").join("dealId ").split("forValues(").join("contactId ").split("tieValues(").join("searchId dealId contactId tenancyId propertyId ");
      const want = Array.from(new Set(Array.from(held).map((h) => LINK_OF[h])));
      if (want.length && !want.some((k) => input.includes(k))) {
        const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
        missing.push(`${f}:${line + 1} holds ${Array.from(held).join(", ")}; passes none of ${want.join(", ")}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const B = JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>;
const base = B["task-links.missing"];
console.log(`task-links: ${sites} task create sites; ${missing.length} hold a record and pass no link${base != null ? ` (baseline ${base}; 0 before a release)` : " (no baseline yet)"}`);
for (const m of missing) console.log(`  ${m}`);
process.exit(base != null && missing.length > base ? 1 : 0);
