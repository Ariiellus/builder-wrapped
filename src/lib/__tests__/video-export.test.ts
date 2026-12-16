import { describe, expect, it } from "vitest";
import { EXAMPLE_SCRIPT } from "../example-script";
import { videoDurationLabel } from "../export";

describe("videoDurationLabel", () => {
  it("formats the duration of a short story", () => {
    expect(videoDurationLabel(EXAMPLE_SCRIPT)).toBe("0:23");
  });

  it("includes every chapter in the duration estimate before export", () => {
    const script = { ...EXAMPLE_SCRIPT, groups: Array.from({ length: 20 }, () => EXAMPLE_SCRIPT.groups[0]) };
    expect(videoDurationLabel(script)).toBe("2:26");
  });
});
