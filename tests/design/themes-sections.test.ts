import { describe, expect, it } from "vitest";
import { LIBRARY_KINDS } from "../../server/entities/horizontal/pageSection";
import { renderThemedPage } from "../../server/design/render";
import { DRAWN_KINDS, drawSection, fillWords } from "../../server/design/sections";
import { TEMPLATES } from "../../server/design/templates";

const NEW = TEMPLATES.filter((t) => t.tokens).map((t) => t.key) as ("navy_serif" | "ivory_editorial" | "slate_modern" | "stone")[];

describe("2.12 slice 2a: themes and section library", () => {
  it("every library kind has a draw", () => {
    expect([...DRAWN_KINDS].sort()).toEqual([...LIBRARY_KINDS].sort());
  });

  it("each new template draws every kind, non-empty, with its own tokens", () => {
    for (const template of NEW) {
      const r = renderThemedPage({
        template, title: "T", siteName: "Biz",
        sections: LIBRARY_KINDS.map((kind) => ({ kind, heading: `H ${kind}`, words: "Some words.", items: [{ title: "A", label: "L", value: "V", q: "Q", a: "Ans", quote: "Good", url: "https://x.test/a.jpg", cells: ["1", "2"] }] })),
      });
      expect(r.template).toBe(template);
      expect(r.html).toContain(`data-template="${template}"`);
      expect(r.html).toContain(TEMPLATES.find((t) => t.key === template)!.tokens!.accent);
      for (const kind of LIBRARY_KINDS) expect(r.html).toContain(`oj-k-${kind}`);
      expect(r.html).not.toContain("—");
    }
  });

  it("refuses classic: classic stays on today's renderers", () => {
    expect(() => renderThemedPage({ template: "classic" as never, title: "x", sections: [] })).toThrow();
  });

  it("fills figure slots from records and names what is not on file", () => {
    const n: string[] = [];
    const html = fillWords("Rent is [[1]] and the other is [[2]]; a third [[3]].", [{ label: "Suite 100 rent", printed: "$1.55/SF/mo NNN" }, { label: "Suite 200 rent", printed: null }], n);
    expect(html).toContain("$1.55/SF/mo NNN");
    expect(html.match(/not on file/g)?.length).toBe(2);
    expect(n).toEqual(["Suite 200 rent", "figure 3"]);
  });

  it("escapes stored words and drops unsafe addresses", () => {
    const r = drawSection({ kind: "gallery", heading: "<script>", items: [{ url: "javascript:alert(1)" }, { url: "https://x.test/p.jpg", caption: "<b>" }] });
    expect(r.html).not.toContain("<script>");
    expect(r.html).not.toContain("javascript:");
    expect(r.html).toContain("https://x.test/p.jpg");
    expect(r.html).toContain("&lt;b&gt;");
  });

  it("a lead form with no action draws no send button", () => {
    expect(drawSection({ kind: "form", items: [{ label: "Name" }] }).html).not.toContain("<button");
  });
});
