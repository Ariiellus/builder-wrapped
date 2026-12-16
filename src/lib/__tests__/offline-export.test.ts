import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SCRIPT } from "../example-script";
import { exportStoryHtml } from "../export";
import { buildRenderScenes, renderSceneFrame } from "../renderer";

vi.mock("../renderer", { spy: true });

describe("offline story navigation", () => {
  it("keeps playback progress at the first and last chapter boundaries", async () => {
    const canvas = {
      getContext: () => ({}),
      toDataURL: () => "data:image/jpeg;base64,",
    };
    const element = () => ({
      disabled: false,
      value: 0,
      textContent: "",
      onclick: () => {},
      append: vi.fn(),
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      addEventListener: vi.fn(),
    });
    const elements = new Map<string, ReturnType<typeof element>>();
    const getElementById = (id: string) => {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id)!;
    };
    const document = {
      fonts: { ready: Promise.resolve() },
      createElement: (tag: string) => tag === "canvas" ? canvas : element(),
      getElementById,
      querySelector: element,
      addEventListener: vi.fn(),
    };
    vi.mocked(renderSceneFrame).mockImplementation(() => {});
    vi.stubGlobal("document", document);
    let html: string;
    try {
      html = await (await exportStoryHtml(EXAMPLE_SCRIPT)).text();
    } finally {
      vi.unstubAllGlobals();
    }

    const requestAnimationFrame = vi.fn();
    runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], { document, requestAnimationFrame });
    const keyDown = document.addEventListener.mock.calls[0][1];
    const press = (key: string) => keyDown({ key, preventDefault: vi.fn() });
    const prev = getElementById("prev");
    const next = getElementById("next");
    const progress = getElementById("progress");
    const status = getElementById("status");

    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    progress.value = 0.5;
    press("ArrowLeft");
    expect(progress.value).toBe(0.5);
    next.onclick();
    expect(status.textContent).toMatch(/^2 \/ /);
    expect(progress.value).toBe(0);
    expect(prev.disabled).toBe(false);

    const total = buildRenderScenes(EXAMPLE_SCRIPT).length;
    for (let i = 2; i < total; i++) press("ArrowRight");
    expect(next.disabled).toBe(true);
    expect(status.textContent).toContain(`${total} / ${total}`);
    progress.value = 0.7;
    press("ArrowRight");
    expect(progress.value).toBe(0.7);
  });
});
