import { describe, expect, it } from "vitest";
import { EXAMPLE_SCRIPT } from "../example-script";
import { exportFilename } from "../export";

describe("exportFilename", () => {
  const script = { ...EXAMPLE_SCRIPT, creator: "Ártur + Björk", year: "2025" };

  it.each([
    ["card", "card.png"],
    ["story", "story.html"],
    ["mp4", "video.mp4"],
    ["webm", "video.webm"],
  ] as const)("identifies the creator and year in the %s download", (kind, suffix) => {
    expect(exportFilename(script, kind)).toBe(`builder-wrapped-artur-bjork-2025-${suffix}`);
  });

  it("keeps edited creator text safe for file paths and bounds its length", () => {
    expect(exportFilename({ ...script, creator: `../${"A".repeat(200)}` }, "card")).toBe(
      `builder-wrapped-${"a".repeat(64)}-2025-card.png`,
    );
    expect(exportFilename({ ...script, creator: "✨" }, "story")).toBe("builder-wrapped-2025-story.html");
  });

  it.each([["山田 がく", "山田-がく"], ["Леонид", "леонид"]])("preserves the non-Latin creator %s", (creator, slug) => {
    expect(exportFilename({ ...script, creator }, "card")).toBe(`builder-wrapped-${slug}-2025-card.png`);
  });

  it("bounds Unicode filenames by complete characters within the byte limit", () => {
    expect(exportFilename({ ...script, creator: "𠮷".repeat(70) }, "card")).toBe(
      `builder-wrapped-${"𠮷".repeat(16)}-2025-card.png`,
    );
  });

  it.each(["❤️", "👩‍❤️‍👩", "\u0301"])("falls back when %s has no letters or numbers", (creator) => {
    expect(exportFilename({ ...script, creator }, "story")).toBe("builder-wrapped-2025-story.html");
  });

  it("strips emoji variation selectors from an otherwise valid name", () => {
    expect(exportFilename({ ...script, creator: "Ada ❤️" }, "card")).toBe("builder-wrapped-ada-2025-card.png");
  });
});
