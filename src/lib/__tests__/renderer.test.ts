import { afterEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SCRIPT } from "../example-script";
import { createKnotRasterizer, renderKnot } from "../knot";
import * as knot from "../knot";
import {
  buildRenderScenes,
  buildTimeline,
  createRenderer,
  getChapters,
  getTotalFrames,
  PALETTE,
  renderSceneFrame,
  validateScript,
} from "../renderer";
import type { StoryScript } from "../types";

function exampleWithAllScenes(): StoryScript {
  const script = structuredClone(EXAMPLE_SCRIPT);
  script.scenes.splice(
    -1,
    0,
    {
      kind: "orbit",
      value: 3,
      unit: "proyectos",
      headline: "Creados en público",
      caption: "Tres ideas",
    },
    {
      kind: "receipt",
      title: ["Mi año", "en cifras"],
      headline: "Total",
      value: "$140",
      rows: [
        ["Orilla", "$74"],
        ["Lumbre", "$41"],
      ],
      note: "Recibo 2025",
    },
    {
      kind: "balance",
      title: ["Así repartí", "mi tiempo"],
      headline: "En equilibrio",
      caption: "Mis proyectos",
      rows: [
        ["Orilla", "74 h"],
        ["Lumbre", "41 h"],
      ],
      note: "Tiempo estimado",
    },
    {
      kind: "burst",
      title: ["Fue un", "gran año"],
      value: "120",
      unit: "commits",
      caption: "Tres proyectos",
      note: "Builder Wrapped 2025",
    },
  );
  return script;
}

function context(width = 1080, height = 1920, measure = (_text: string) => 50) {
  const operations = new Map<string, ReturnType<typeof vi.fn>>();
  const ctx = new Proxy(
    { canvas: { width, height } },
    {
      get(target, key) {
        if (Reflect.has(target, key)) return Reflect.get(target, key);
        const name = String(key);
        if (!operations.has(name))
          operations.set(
            name,
            vi.fn((value: string) =>
              name === "measureText" ? { width: measure(value) } : undefined,
            ),
          );
        return operations.get(name);
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    calls: (name: string) => operations.get(name)?.mock.calls ?? [],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Builder Wrapped renderer", () => {
  it("builds all nine chapters with original timings, colors and a one-based export timeline", () => {
    const script = exampleWithAllScenes();
    const scenes = buildRenderScenes(script);
    const timeline = buildTimeline(script);
    expect(scenes.map((s) => [s.kind, s.frames, s.bg])).toEqual([
      ["intro", 102, PALETTE.paper],
      ["projects", 195, PALETTE.mint],
      ["months", 123, PALETTE.lilac],
      ["rank", 126, PALETTE.ink],
      ["orbit", 123, PALETTE.paper],
      ["receipt", 129, PALETTE.lime],
      ["balance", 141, PALETTE.paper],
      ["burst", 123, PALETTE.lilac],
      ["summary", 132, PALETTE.paper],
    ]);
    expect(
      timeline.chapters.map((entry) => [entry.chapter, entry.fromFrame]),
    ).toEqual([
      [1, 0],
      [2, 102],
      [3, 297],
      [4, 420],
      [5, 546],
      [6, 669],
      [7, 798],
      [8, 939],
      [9, 1062],
    ]);
    expect(getTotalFrames(script)).toBe(1194);
    expect(getChapters(script)[1]).toEqual({
      index: 1,
      kind: "projects",
      title: "Mis tres proyectos",
      fromFrame: 102,
      frames: 195,
      fromSeconds: 3.4,
      durationSeconds: 6.5,
    });
  });

  it("uses cumulative project offsets and cycles the original four colors", () => {
    const script = structuredClone(EXAMPLE_SCRIPT);
    for (let i = 0; i < 4; i++)
      script.groups.push({
        title: ["More", "Projects"],
        projects: [[`Repo ${i}`, "Description"]],
      });
    const groups = buildRenderScenes(script).filter(
      (s) => s.kind === "projects",
    );
    expect(groups.map((g) => [g.offset, g.bg])).toEqual([
      [0, PALETTE.mint],
      [3, PALETTE.lilac],
      [4, PALETTE.lime],
      [5, PALETTE.ink],
      [6, PALETTE.mint],
    ]);
  });

  it("applies the original validation rules", () => {
    const script = exampleWithAllScenes();
    expect(() => validateScript(script)).not.toThrow();
    const duplicate = structuredClone(script);
    duplicate.groups[0].projects.push([" ORILLA ", "Duplicate"]);
    expect(() => validateScript(duplicate)).toThrow("Duplicate project");
    const badTotal = structuredClone(script);
    const months = badTotal.scenes.find((s) => s.kind === "months")!;
    months.value++;
    expect(() => validateScript(badTotal)).toThrow(
      "Monthly counts must add up to value",
    );
    script.scenes.pop();
    expect(() => validateScript(script)).toThrow(
      "Provide groups and a final summary",
    );
  });

  it("draws the same shutter frame for normalized, local and global frame APIs", () => {
    const script = exampleWithAllScenes();
    const scenes = buildRenderScenes(script);
    const renderer = createRenderer(script);
    const local = context(540, 960),
      global = context(540, 960),
      normalized = context(540, 960);
    const chapter = renderer.chapters[3];
    renderSceneFrame(local.ctx, script, scenes, chapter.index, 4);
    renderer.drawFrameAt(global.ctx, chapter.fromFrame + 4);
    renderer.drawFrame(normalized.ctx, chapter.index, 4 / (chapter.frames - 1));
    expect(local.calls("setTransform")).toEqual([[0.5, 0, 0, 0.5, 0, 0]]);
    expect(local.calls("fillText")).toEqual(global.calls("fillText"));
    expect(local.calls("fillText")).toEqual(normalized.calls("fillText"));
    expect(local.calls("fillText").map((call) => call[0])).toContain("04 / 09");
    expect(local.calls("fillRect").slice(-10)).toEqual(
      global.calls("fillRect").slice(-10),
    );
    expect(local.calls("fillRect").slice(-10)).toEqual(
      normalized.calls("fillRect").slice(-10),
    );
    expect(local.calls("fillRect").at(-1)?.slice(0, 3)).toEqual([972, 0, 110]);
  });

  it("reuses the knot surface for the same frame and only caches four recent rasters", () => {
    let surfaces = 0;
    const putImageData = vi.fn();
    const createRasterizer = createKnotRasterizer;
    const rasterize = vi.fn((mode: knot.KnotMode, phase: number) =>
      createRasterizer(47)(mode, phase),
    );
    vi.spyOn(knot, "createKnotRasterizer").mockReturnValue(rasterize);
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor() {
          surfaces++;
        }
        getContext() {
          return {
            createImageData: (width: number, height: number) => ({
              data: new Uint8ClampedArray(width * height * 4),
            }),
            putImageData,
          };
        }
      },
    );
    const script = exampleWithAllScenes();
    const scenes = buildRenderScenes(script);
    const { ctx, calls } = context(54, 96);
    const paint = (frame: number) =>
      renderSceneFrame(ctx, script, scenes, 0, frame);
    paint(20);
    paint(20);
    paint(21);
    paint(20);
    expect(surfaces).toBe(1);
    expect(putImageData).toHaveBeenCalledTimes(3);
    expect(calls("drawImage")).toHaveLength(4);
    expect(rasterize).toHaveBeenCalledTimes(2);
    for (const frame of [22, 23, 24, 25, 20]) paint(frame);
    expect(surfaces).toBe(1);
    expect(putImageData).toHaveBeenCalledTimes(8);
    expect(rasterize).toHaveBeenCalledTimes(7);
  });

  it("ellipsizes joined GitHub display names that would otherwise be illegible", () => {
    const script = structuredClone(EXAMPLE_SCRIPT);
    script.creator = [
      "Alex Demo",
      "Jordan Example",
      "Sam Example",
      "Andrea Demo",
      "Nico Example",
    ].join(" + ");
    const { ctx, calls } = context(
      1080,
      1920,
      (text) => Array.from(text).length * 20,
    );
    renderSceneFrame(ctx, script, buildRenderScenes(script), 1, 120);
    const text = calls("fillText").find(
      (call) => call[1] === 164 && call[2] === 203,
    )?.[0];
    expect(text).toBe(script.creator.slice(0, 45) + "…");
  });
});

it("rasterizes transparent, deterministic and distinct knots in all three modes", () => {
  const rasterize = createKnotRasterizer(48);
  for (const mode of [0, 1, 2] as const) {
    const first = renderKnot(mode, 48, 1.5);
    expect(first).toEqual(rasterize(mode, 1.5));
    expect(first[3]).toBe(0);
    expect(first.some((value, idx) => idx % 4 === 3 && value === 255)).toBe(
      true,
    );
    expect(first).not.toEqual(rasterize(mode, 2.5));
  }
});
