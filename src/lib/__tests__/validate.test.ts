import { describe, expect, it } from "vitest";
import { EXAMPLE_SCRIPT } from "@/lib/example-script";
import { validateStoryScript } from "@/lib/validate";

describe("validateStoryScript", () => {
  it("accepts EXAMPLE_SCRIPT", () => {
    expect(validateStoryScript(EXAMPLE_SCRIPT)).toEqual({ ok: true });
  });

  it("rejects mismatched monthly commit totals", () => {
    const broken = {
      ...EXAMPLE_SCRIPT,
      scenes: EXAMPLE_SCRIPT.scenes.map((scene) =>
        scene.kind === "months" ? { ...scene, value: 999 } : scene,
      ),
    };
    const res = validateStoryScript(broken);
    expect(res.ok).toBe(false);
  });

  it("rejects duplicate project names across groups", () => {
    const broken = {
      ...EXAMPLE_SCRIPT,
      groups: [
        ...EXAMPLE_SCRIPT.groups,
        {
          title: ["Otro", "grupo"] as [string, string],
          projects: [["orilla", "Duplicado"] as [string, string]],
        },
      ],
    };
    const res = validateStoryScript(broken);
    expect(res.ok).toBe(false);
  });
});
