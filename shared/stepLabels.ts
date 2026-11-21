/**
 * What the crew is doing, in plain words, while a turn works (Improvement 19).
 *
 * Shown under the owner's message on the web and on the phone, one line per step, with the
 * seconds counting up. The words are the owner's, not ours: "Writing your website", never
 * "build_website".
 *
 * WHAT IS BEING DONE FOR HIM, NEVER HOW (the owner, 10-08 and again 10-09, angry: "it says reading tables, I don't
 * want that"; nobody should be able to work out how the app works from its screen). Never in a line: tables, rows,
 * database, code, files being opened, tools, queries, a model, a reader, pages, checks of counts, or a tool's own
 * name. EVERY TOOL HAS A LINE HERE. Before 10-09 a tool with none got one made from its name, and 173 of 247 had
 * none: "Querying listings", "Naming files", "Signaturesing". A tool with no line now shows "Working on it", and
 * stepLabels.test.ts fails until it is given one.
 */

/** The steps the owner is most likely to watch, in their words. */
export const STEP_LABELS: Record<string, string> = {
  update_knowledge_base: "Saving what I learned",
  // Every other tool, each in his words (10-09). Grouped as the tools are; a tool's name is never shown.
  read_file: "Reading your file",
  open_files: "Looking at your files",
  recall: "Checking what you told me",
  resolve: "Finding who you mean",
  remember: "Saving that for you",
  // A note kept on a deal or a client search too, and a client's company (stepLinesPlain.test, 10-13: both fell to the line for a tool with no words).
  read_document: "Reading your document",
  extract_text: "Reading your document",
  index_content: "Reading your document",
  compute_figures: "Working out the numbers",
  enrich_address: "Looking up the address",
  file_note: "Saving the note",
  update_record: "Updating your records",
  draft_partner_pitch: "Writing your partner pitch",
  publish_live_page: "Putting your page live",
  schedule_send: "Scheduling the send",
  operator_handoff: "Handing it to our team",
  client_feedback: "Noting the client's feedback",
  read_application: "Reading the application",
  draft_document: "Drafting the document",
  fill_contract: "Filling your form",
  flag_confidential: "Marking it confidential",
  flag_compliance: "Checking it for compliance",
  compliance_check: "Checking it for compliance",
  compose_survey: "Making the survey",
};

/**
 * A CAPABILITY'S LINE IS ITS DECLARATION'S LABEL (server/capabilities/define.ts), put here by its name when it is declared:
 * no hand line for it above.
 */
export function registerStepLabel(tool: string, label: string): void {
  STEP_LABELS[tool] = label;
}

/** What a step with no line of its own shows: never the tool's name. */
export const WORKING_ON_IT = "Working on it";

/**
 * EACH KIND OF RECORD, AS HE SAYS IT WHEN THERE ARE MANY (the owner's screen, 10-10: "Looking through your
 * customer"). A record tool is told which kind by the kind's stored name, one of ours and singular; the line shows
 * its plural from here. A kind with no words here shows "records", never its stored name. stepLinesPlain.test.ts
 * fails when a kind the app has is missing from this table.
 */
export const KIND_PLURALS: Record<string, string> = {
  customer: "customers", appointment: "appointments", campaign: "campaigns", task: "tasks", note: "notes",
  partner: "partners", media: "photos and videos", document: "documents",
  deal: "deals", client_search: "client searches", party: "people on your deals", repair: "repair requests", terms_round: "rounds of terms", nnn_charge: "NNN charges",
  listing: "listings",
};
/** The kind as given (its stored name, or already its plural), in his words; "" for anything else. */
const kindWords = (v: unknown): string => {
  const said = String(v ?? "").trim().toLowerCase();
  const plain = said.replace(/_/g, " "); // parse-only: our own enum key shown as words
  return KIND_PLURALS[said] ?? Object.values(KIND_PLURALS).find((p) => p.toLowerCase() === plain) ?? "";
};

/** The line for one step: from the table, or from the kind of record a record tool touches. */
export function stepLabel(tool: string, args?: Record<string, unknown> | null): string {
  const known = STEP_LABELS[tool];
  if (known) return known;
  const kind = kindWords(args?.kind);
  if (tool === "query_records" && args?.aggregate) return kind ? `Counting your ${kind}` : "Counting your records";
  if (tool === "query_records") return kind ? `Looking through your ${kind}` : "Looking through your records";
  if (tool === "change_record") return kind ? `Updating your ${kind}` : "Updating your records";
  // No line is made from a tool's name (see the head of this file).
  return WORKING_ON_IT;
}

/** The line shown while a turn works: the step running now, or what comes after the last one. */
export function currentStep(steps: Array<{ label: string; status: string }>): string {
  if (!steps.length) return "Reading your message";
  const last = steps[steps.length - 1];
  if (last.status === "running") return last.label;
  // A step shown earlier that runs again (the model's next round keeps its one line, turnLive.ts) is what runs now.
  for (let i = steps.length - 2; i >= 0; i--) if (steps[i].status === "running") return steps[i].label;
  return WRITING_ANSWER;
}

/**
 * THE STEPS ABOVE THE LINE THAT IS RUNNING, EACH LINE ONCE (the owner's screen, 10-10: "Working on your answer"
 * stood twice, once above a finished step and once as the line running). A line that is the one running now, or
 * that is said again further down, is not shown a second time above; a step that failed always shows. Pure.
 */
export function earlierSteps<T extends { label: string; status: string }>(steps: readonly T[]): T[] {
  const now = currentStep([...steps]);
  const earlier = steps.filter((s, i) => !(i === steps.length - 1 && s.status === "running"));
  return earlier.filter((s, i) => s.status === "failed" || (s.label !== now && !earlier.slice(i + 1).some((x) => x.label === s.label && x.status !== "failed")));
}

/** After the last step, while the answer itself is written. */
export const WRITING_ANSWER = "Writing your answer";

/** The model's own work in a turn, as one step line (chatRouter.ts, each model call). */
export const THINKING_STEP = "Working on your answer";

/**
 * THE LINE WHILE CLAUDE RUNS CODE (the test lane on live, 10-09: a run of code with no file of his in the turn said
 * "Working through your files"). It speaks of his files only when the turn has one of them in hand; with none it is
 * the same line as any other thinking. Pure.
 */
export function codeRunLine(filesInHand: number): string {
  return filesInHand > 0 ? "Working through your files" : THINKING_STEP;
}

/**
 * The kinds of files sent, by their extension, most first: "6 PDF", "4 PDF, 2 XLSX". Parse-only:
 * the letters after the last dot of each name, nothing read from the words. Pure.
 */
export function fileKinds(names: string[]): string {
  const by = new Map<string, number>();
  for (const n of names) {
    const dot = n.lastIndexOf(".");
    const ext = dot > 0 && dot < n.length - 1 ? n.slice(dot + 1).toUpperCase().slice(0, 8) : "other";
    by.set(ext, (by.get(ext) ?? 0) + 1);
  }
  return Array.from(by.entries()).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${k}`).join(", ");
}

/** His files as he would say them: one by its own name, several by how many. Their kinds are not his concern. */
const filesSaid = (names: string[]) =>
  names.length === 1 ? names[0] : `${names.length} files`;

/**
 * What a turn received, as its first step line, from the request itself: his words, the files and
 * the pictures by count and kind. Pure.
 */
export function receivedLine(r: { words: boolean; files: string[]; pictures: number }): string {
  const parts = [
    ...(r.files.length ? [filesSaid(r.files)] : []),
    ...(r.pictures ? [r.pictures === 1 ? "your picture" : `${r.pictures} pictures`] : []),
  ];
  if (!parts.length) return "Got your message";
  return `Got ${r.words ? "your message and " : ""}${parts.join(" and ")}`;
}

/**
 * The line while the files he sent are being kept, before his message goes: what he sent and how
 * many are kept so far. Pure.
 */
export function keepingLine(names: string[], kept: number): string {
  if (names.length === 1) return `Receiving ${names[0]}`;
  return `Receiving your ${names.length} files: ${kept} of ${names.length}`;
}

/**
 * WHAT A STEP IS WORKING ON, FROM ITS OWN ARGUMENTS (Improvement 132): the file it reads, the
 * address it looks up, the client it is for, as Claude passed them. Nothing is guessed; a step
 * with none of these shows its line alone. Pure.
 */
// Never a step's search words or query (the owner, 10-09): those say how it looks, and can be code.
const OBJECT_ARGS = ["name", "fileName", "file", "address", "client", "property", "title"] as const;
export function stepObject(args?: Record<string, unknown> | null): string {
  for (const k of OBJECT_ARGS) {
    const v = args?.[k];
    const s = Array.isArray(v) ? v.filter((x) => typeof x === "string").join(", ") : typeof v === "string" ? v : "";
    const t = s.replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
    if (t) return t.length > 60 ? `${t.slice(0, 57)}...` : t;
  }
  return "";
}

/** A step's line with what it works on: "Reading file: Flex-472.xlsx". Pure. */
export function stepLine(tool: string, args?: Record<string, unknown> | null): string {
  const what = stepObject(args);
  const label = stepLabel(tool, args);
  return what ? `${label}: ${what}` : label;
}
