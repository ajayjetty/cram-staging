/**
 * A domain package: everything about ONE industry, as data.
 *
 * The workers are the same in every trade. Maya writes the marketing piece whether it is a
 * brokerage or a bakery; Reed fills the form whether it is a lease, a work authorisation
 * or a pay application. What changes is the knowledge they draw on, and all of it lives
 * here rather than in their code.
 *
 * That is the whole extensibility story. Adding the second industry means writing one of
 * these. If it ever requires touching a worker, the split has gone wrong.
 *
 * There is deliberately ONE package per industry rather than a vocabulary pack here and a
 * document pack there. Two parallel registries drift, and the day they disagree about
 * which industry a business is in, the failure is silent.
 */
import type { VerticalKey } from "../verticals";
import type { ClauseRule } from "../../shared/capabilities";

/** A figure the trade computes, so a worker never has to know the formula itself. */
export type CalculatorSpec = {
  id: string;
  /** What a professional in this trade calls it. */
  label: string;
  /** One line, for a receipt or a tooltip. */
  describes: string;
};

/** A document this trade produces, and who signs it. */
export type DocumentSpec = {
  kind: string;
  label: string;
  /** Who it goes to, in the trade's own words. */
  goesTo: string;
};

export type DomainPackage = {
  key: VerticalKey | "generic";
  /** What a practitioner calls themselves. Used in copy, never in code branching. */
  practitioner: string;

  /**
   * Phrases that mean the same thing on a page, so a question finds a document that used
   * different words. A term must appear in at most ONE group: a term in two chains
   * unrelated meanings together and quietly widens every search that touches it.
   */
  vocabulary: string[][];

  /** Documents this trade produces. */
  documents: DocumentSpec[];

  /** Figures this trade computes. */
  calculators: CalculatorSpec[];

  /**
   * When an optional block belongs in a document. Evaluated in code over typed facts,
   * never by a model, because whether a rider applies has money attached.
   */
  clauseRules: ClauseRule[];
};

/**
 * What a business gets when we have no package for its trade.
 *
 * No vocabulary at all, which is correct: somebody else's synonyms are far worse than
 * none.
 */
export const GENERIC_PACKAGE: DomainPackage = {
  key: "generic",
  practitioner: "the owner",
  vocabulary: [],
  documents: [],
  calculators: [],
  clauseRules: [],
};
