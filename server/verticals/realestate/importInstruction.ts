/**
 * WHAT THE IMPORT OF A FILE ADDED WITHOUT A MESSAGE IS ASKED, FOR A BROKERAGE (the module's importFileInstruction hook,
 * server/fileImport.ts, 10-19). A file sent with a message is named by that message's own turn (attachedTurn.ts); a file
 * added from the Library, Knowledge or Settings has no turn, so this one unattended turn, with the file whole in it, names it
 * (upload op name, typed fields), which starts its import at once (a market report's or export's read, whatever the file's
 * type), and puts the deal and lease facts it holds onto his records, every one
 * of those held for his yes (New feature 96). Its kinds of file are this trade's own words, on the op's own form.
 */
/** What the import turn is asked: this file, its id, nothing else. Pure. */
export function importInstruction(fileId: number, fileName: string): string {
  return `The owner added "${fileName}" (file #${fileId}) to his files without a message; its whole text is above. Nobody is watching this turn and nothing you write here reaches him. `
    + `First name it: change_record {"kind":"upload","targetId":${fileId},"op":"name","patch":{...}} with its kind and, as the op's form describes, a brochure's or an application's facts. That starts its import at once (a market report's or export's listings read). `
    + `Then put what belongs in his book from it onto the right records with change_record and his trade's own tools: a deal's parties, price, dates and deadlines, a lease's terms, a client's needs, an inspection's findings, a title report's exceptions, a management agreement's fees. `
    + `Use only the file's own words and figures; skip what is not in the file. Every one of those is held for his yes, so do each fully. Send nothing to anyone.`;
}
