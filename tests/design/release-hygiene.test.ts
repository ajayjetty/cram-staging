/**
 * RELEASE HYGIENE: NO TRACKED FILE POINTS AT A PLACE ON ONE PERSON'S MACHINE OR AT A PRIVATE STAGING REPOSITORY.
 *
 * The run instructions once read the paid key out of a folder in a home directory, and the evidence file named the private
 * staging repository. Every tracked text file is read, whatever its extension. The test names no folder or repository itself:
 * it looks for the shapes, an absolute home path and a repository named "*-staging".
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BINARY = /\.(png|jpe?g|gif|ico|webp|pdf|docx?|xlsx?|woff2?|ttf|zip|gz)$/i; // parse-only: file extensions of binary files
const files = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((f) => f && !BINARY.test(f));
const HOME_PATH = /(?:\$HOME|~|\/Users\/[A-Za-z0-9_.-]+|\/home\/[A-Za-z0-9_.-]+)\/[A-Z][A-Za-z0-9]+-(?:local|secrets)\b/; // parse-only: a private folder under a home directory
const STAGING_REPO = /\b[a-z0-9][a-z0-9-]*\/[a-z0-9-]+-staging\b/; // parse-only: a repository whose name ends in staging, after its owner

export function leaks(text: string): string[] {
  return [HOME_PATH.test(text) ? "a private folder in a home directory" : "", STAGING_REPO.test(text) ? "a staging repository" : ""].filter(Boolean);
}

describe("release hygiene", () => {
  it("finds the two shapes it guards against, and passes ordinary text", () => {
    // Built from parts, so this file does not hold the shapes it looks for.
    const dash = "-";
    expect(leaks(`read "$HOME/Example${dash}local/app.env"`)).toEqual(["a private folder in a home directory"]);
    expect(leaks(`see /Users/someone/Example${dash}secrets/key`)).toEqual(["a private folder in a home directory"]);
    expect(leaks(`CI runs in some-owner/app${dash}staging`)).toEqual(["a staging repository"]);
    expect(leaks("Run pnpm demo and open http://localhost:3000")).toEqual([]);
  });
  it("no tracked text file holds either", () => {
    const hits = files.flatMap((f) => leaks(readFileSync(f, "utf8")).map((w) => `${f}: ${w}`));
    expect(hits).toEqual([]);
  });
});
