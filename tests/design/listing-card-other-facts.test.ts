import { describe, expect, it } from "vitest";
import { displayOf } from "../../server/entities/display";
import { MARKET_LISTING } from "../../server/verticals/realestate/entities";

const fact = (value: unknown, unit: string | null = null, raw = "") => ({ value, unit, basis: null, raw, page: null });
const noExtras = () => ({ facts: { extras: {} }, custom: {}, asWritten: [] }) as never;

describe("listing record shows other facts from extras (#25)", () => {
  it("shows chat-added and imported extras in the stated fields with their labels and values", () => {
    const shown = displayOf(
      MARKET_LISTING,
      {
        facts: {
          extras: {
            hoodInstalled: fact(true, null, "yes"),
            greaseTrapInstalled: fact(true, null, "yes"),
            frontage_ft: fact(42, "ft", "42 ft"),
          },
        },
        custom: {},
        asWritten: [],
      } as never,
      "America/Los_Angeles",
    );
    expect(shown.stated).toEqual(
      expect.arrayContaining([
        { label: "grease trap installed", value: "yes" },
        { label: "hood installed", value: "yes" },
        { label: "frontage ft", value: "42 ft" },
      ]),
    );
  });

  it("shows nothing extra in the stated fields when a listing has no added facts", () => {
    const baseline = displayOf(MARKET_LISTING, noExtras(), "America/Los_Angeles");
    const empty = displayOf(
      MARKET_LISTING,
      { facts: { extras: { greaseTrapInstalled: fact(null, null, "Not stated") } }, custom: {}, asWritten: [] } as never,
      "America/Los_Angeles",
    );
    expect(empty.stated).toEqual(baseline.stated);
    expect(JSON.stringify(empty.stated)).not.toMatch(/grease|hood/);
  });

  it("leaves the card the same with and without other facts", () => {
    const base = { town: "San Carlos", space: "Suite A" };
    const without = displayOf(MARKET_LISTING, { facts: { ...base, extras: {} }, custom: {}, asWritten: [] } as never, "America/Los_Angeles");
    const withFacts = displayOf(
      MARKET_LISTING,
      { facts: { ...base, extras: { greaseTrapInstalled: fact(true, null, "yes"), frontage_ft: fact(42, "ft", "42 ft") } }, custom: {}, asWritten: [] } as never,
      "America/Los_Angeles",
    );
    expect(withFacts.card?.length).toBeGreaterThan(0);
    expect(withFacts.card).toEqual(without.card);
    expect(JSON.stringify(withFacts.card)).not.toMatch(/grease|frontage/);
  });
});
