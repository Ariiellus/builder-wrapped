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
});
