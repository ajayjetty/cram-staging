/**
 * THE NAMES A BROKERAGE'S FILES GO BY, for Claude to pick from when it names a file (the upload op name,
 * entities/uploadOps.ts; the owner, 10-05: the model reads the file, code only stores its name). The
 * vocabulary, each with what it means. Not a rule: nothing here reads a file.
 */
import type { FileKind } from "../../fileKind";

export const REAL_ESTATE_FILE_KINDS: Record<FileKind, string> = {
  // Said plainly as what it is (#3873, 10-19: a PDF market report was named "market_report" against "an export"): every
  // market report, PDF or spreadsheet, goes by this one name; the stored name stays market_export (the files on record carry it).
  market_export: "a market report or export of spaces for lease or sale (any market survey, availability report or listings export, a PDF or a spreadsheet)",
  rent_roll: "a rent roll: each unit or tenant with what they pay",
  operating_statement: "an operating statement: a property's income and expenses",
  lease: "a lease, or an amendment to one",
  brochure: "a property brochure or flyer",
  invoice: "an invoice or a bill",
  application: "a rental or tenant application",
  purchase_agreement: "a purchase agreement or offer to buy",
  // The open bugs #11/#17, 10-13: a signed listing agreement could only be named as something it is not.
  listing_agreement: "a listing agreement: an owner's agreement with a broker to market a property for lease or sale",
  disclosure: "a seller's or property disclosure",
  inspection_report: "an inspection or pest report",
  title_report: "a title report or preliminary title",
  management_agreement: "a property management agreement",
  signing_certificate: "an e-signature completion certificate",
  letter: "a letter or memo",
  lease_proposal: "a lease proposal or letter of intent",
  personal_financial_statement: "a personal financial statement",
  contact_list: "a list of contacts: people with their emails or phone numbers, such as an export from another CRM",
  unknown: "anything else",
};

/**
 * EACH KIND OF FILE IN A FEW WORDS, for the card that says a file was named (the owner's test, 10-19: "RetailReport3.pdf
 * saved as a market report", never the stored name). Keyed by the stored kind; nothing here reads a file.
 */
export const REAL_ESTATE_FILE_KIND_SAID: Record<FileKind, string> = {
  market_export: "a market report",
  rent_roll: "a rent roll",
  operating_statement: "an operating statement",
  lease: "a lease",
  brochure: "a property brochure",
  invoice: "an invoice",
  application: "a rental application",
  purchase_agreement: "a purchase agreement",
  listing_agreement: "a listing agreement",
  disclosure: "a disclosure",
  inspection_report: "an inspection report",
  title_report: "a title report",
  management_agreement: "a management agreement",
  signing_certificate: "a signing certificate",
  letter: "a letter",
  lease_proposal: "a lease proposal",
  personal_financial_statement: "a personal financial statement",
  contact_list: "a list of contacts",
  unknown: "",
};

/** EACH KIND OF FILE, SEVERAL (L70: "5 files saved as a market report, a market report, ..." on the upload card): its plural. */
export const REAL_ESTATE_FILE_KIND_PLURAL: Record<FileKind, string> = {
  market_export: "market reports", rent_roll: "rent rolls", operating_statement: "operating statements", lease: "leases", brochure: "property brochures",
  invoice: "invoices", application: "rental applications", purchase_agreement: "purchase agreements", listing_agreement: "listing agreements",
  disclosure: "disclosures", inspection_report: "inspection reports", title_report: "title reports", management_agreement: "management agreements",
  signing_certificate: "signing certificates", letter: "letters", lease_proposal: "lease proposals", personal_financial_statement: "personal financial statements",
  contact_list: "lists of contacts", unknown: "",
};
