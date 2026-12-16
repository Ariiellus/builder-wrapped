import { createKnotRasterizer, type KnotMode } from "./knot";
import type {
  RenderProjectsScene,
  RenderScene,
  StoryScene,
  StoryScript,
  StoryTimeline,
} from "./types";

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;
export const WIDTH = CANVAS_WIDTH;
export const HEIGHT = CANVAS_HEIGHT;
export const FPS = 30;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type SceneKind = RenderScene["kind"];

export interface Chapter {
  index: number;
  kind: SceneKind;
  title: string;
  fromFrame: number;
  frames: number;
  fromSeconds: number;
  durationSeconds: number;
}

const W = WIDTH,
  H = HEIGHT,
  F = FPS,
  PI = Math.PI,
  T = 2 * PI;
export const PALETTE = {
  paper: "#f6f5ef",
  black: "#15151a",
  ink: "#1b182c",
  violet: "#5a2bde",
  lilac: "#cabaff",
  lime: "#d4fc51",
  mint: "#a9eed0",
} as const;
const { paper, black, ink, violet, lilac, lime, mint } = PALETTE;
const projectColors = [mint, lilac, lime, ink];
const defaults = {
  months: [4.1, lilac],
  rank: [4.2, ink],
  orbit: [4.1, paper],
  receipt: [4.3, lime],
  balance: [4.7, paper],
  burst: [4.1, lilac],
  summary: [4.4, paper],
} as const satisfies Record<StoryScene["kind"], readonly [number, string]>;

const requiredText = {
  months: ["unit", "headline", "caption", "note"],
  rank: ["unit", "headline", "suffix"],
  orbit: ["unit", "headline", "caption"],
  receipt: ["headline", "value", "note"],
  balance: ["headline", "caption", "note"],
  burst: ["value", "unit", "caption", "note"],
  summary: ["note"],
} as const;

const str = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0;
const pair = (value: unknown) =>
  Array.isArray(value) && value.length === 2 && value.every(str);
function requireThat(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}

export function validateScript(d: StoryScript): void {
  requireThat(
    [d.creator, d.year, d.period, d.intro, d.intro2].every(str),
    "Missing creator, year, period or intro text",
  );
  requireThat(
    Array.isArray(d.groups) &&
      d.groups.length &&
      Array.isArray(d.scenes) &&
      d.scenes.at(-1)?.kind === "summary",
    "Provide groups and a final summary",
  );
  const names = new Set<string>();
  for (const g of d.groups) {
    requireThat(
      g &&
        pair(g.title) &&
        Array.isArray(g.projects) &&
        g.projects.length >= 1 &&
        g.projects.length <= 5 &&
        g.projects.every(pair),
      "Use 1–5 name/description pairs and a two-line group title",
    );
    for (const [name] of g.projects) {
      const key = name.trim().toLowerCase();
      requireThat(!names.has(key), "Duplicate project " + name);
      names.add(key);
    }
  }
  for (const s of d.scenes) {
    requireThat(
      s && Object.prototype.hasOwnProperty.call(defaults, s.kind),
      "Unexpected scene",
    );
    if (
      s.kind === "summary" ||
      s.kind === "receipt" ||
      s.kind === "balance" ||
      s.kind === "burst"
    ) {
      requireThat(pair(s.title), "Missing two-line title");
    }
    if (s.kind === "months") {
      requireThat(
        Array.isArray(s.series) &&
          s.series.length === 12 &&
          s.series.every((value) => Number.isInteger(value) && value >= 0) &&
          s.series.reduce((a, b) => a + b, 0) === s.value,
        "Monthly counts must add up to value",
      );
    }
    if (s.kind === "rank" || s.kind === "months" || s.kind === "orbit") {
      requireThat(
        Number.isFinite(s.value) && s.value >= 0,
        "Expected numeric value",
      );
    }
    if (s.kind === "rank") {
      requireThat(
        Array.isArray(s.rows) &&
          s.rows.length > 0 &&
          s.rows.length <= 5 &&
          s.rows.every(
            (row) =>
              Array.isArray(row) &&
              str(row[0]) &&
              Number.isFinite(row[1]) &&
              row[1] >= 0,
          ),
        "Use 1–5 rank rows",
      );
    }
    if (s.kind === "balance" || s.kind === "receipt" || s.kind === "summary") {
      requireThat(
        Array.isArray(s.rows) &&
          (s.kind === "balance" ? s.rows.length >= 2 && s.rows.length <= 5 : s.rows.length === (s.kind === "summary" ? 4 : 2)) &&
          s.rows.every(pair),
        "Invalid label/value pairs",
      );
    }
    for (const field of requiredText[s.kind]) {
      requireThat(
        str((s as unknown as Record<string, unknown>)[field]),
        "Missing " + s.kind + " " + field,
      );
    }
  }
}

export function buildRenderScenes(script: StoryScript): RenderScene[] {
  let offset = 0;
  return [
    { kind: "intro", bg: paper, frames: 102 },
    ...script.groups.map((g, i): RenderScene => {
      const scene: RenderScene = {
        ...g,
        kind: "projects",
        bg: projectColors[i % 4],
        frames: 195,
        offset,
      };
      offset += g.projects.length;
      return scene;
    }),
    ...script.scenes.map((s) => ({
      ...s,
      bg: defaults[s.kind][1],
      frames: Math.round(F * defaults[s.kind][0]),
    })),
  ];
}

function timelineFromScenes(scenes: RenderScene[]): StoryTimeline {
  let cursor = 0;
  const chapters = scenes.map((scene, index) => {
    const fromFrame = cursor;
    cursor += scene.frames;
    return {
      chapter: index + 1,
      kind: scene.kind,
      fromFrame,
      frames: scene.frames,
      fromSeconds: Number((fromFrame / F).toFixed(3)),
    };
  });
  return { fps: F, totalFrames: cursor, chapters };
}

export function buildTimeline(script: StoryScript): StoryTimeline {
  return timelineFromScenes(buildRenderScenes(script));
}

function buildChapters(
  scenes: RenderScene[],
  timeline: StoryTimeline,
): Chapter[] {
  return timeline.chapters.map(({ chapter, ...entry }, index) => {
    const scene = scenes[index];
    return {
      ...entry,
      index: chapter - 1,
      title:
        scene.kind === "intro"
          ? "Builder Wrapped"
          : "title" in scene
            ? scene.title.join(" ")
            : scene.headline,
      durationSeconds: scene.frames / F,
    };
  });
}

export function getChapters(script: StoryScript): Chapter[] {
  const scenes = buildRenderScenes(script);
  return buildChapters(scenes, timelineFromScenes(scenes));
}

export function getTotalFrames(script: StoryScript): number {
  return buildTimeline(script).totalFrames;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 4;
const sm = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bounce = (x: number) =>
  1 + 2.3 * (clamp(x) - 1) ** 3 + 1.3 * (clamp(x) - 1) ** 2;
const sin = Math.sin,
  cos = Math.cos,
  pad = (n: number) => String(n).padStart(2, "0");

function createModel(ctx: Ctx, side: number) {
  const canvas =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(side, side)
      : "ownerDocument" in ctx.canvas
        ? ctx.canvas.ownerDocument.createElement("canvas")
        : undefined;
  if (!canvas) throw new Error("A canvas for the knot surface is unavailable");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("A 2D context for the knot surface is unavailable");
  return {
    canvas,
    context,
    side,
    image: context.createImageData(side, side),
    rasterize: createKnotRasterizer(side),
    key: undefined as string | undefined,
    frames: new Map<string, Uint8ClampedArray>(),
  };
}

function buildRenderer(d: StoryScript, scenes: RenderScene[]) {
  const timeline = timelineFromScenes(scenes);
  const chapters = buildChapters(scenes, timeline);
  const { totalFrames } = timeline;
  const en = d.language === "en";
  const formatter = new Intl.NumberFormat(en ? "en-US" : "es-MX");
  const fmt = (n: number) => formatter.format(n);
  let c: Ctx, fg: string, alt: string, t: number, u: number, bg: string;
  let side = 936;
  let model: ReturnType<typeof createModel> | undefined;

  function object(
    k: KnotMode,
    x: number,
    y: number,
    size: number,
    phase: number,
    scale = 1,
  ) {
    if (!model || model.side !== side) model = createModel(c, side);
    const { canvas, context, image, rasterize } = model;
    const key = k + ":" + phase;
    if (model.key !== key) {
      const frames = model.frames;
      const cached = frames.get(key);
      if (cached) frames.delete(key);
      const pixels = cached ?? rasterize(k, phase).slice();
      frames.set(key, pixels);
      if (frames.size > 4) frames.delete(frames.keys().next().value!);
      image.data.set(pixels);
      context.putImageData(image, 0, 0);
      model.key = key;
    }
    group(x, y, 0.09 * sin(phase * 0.72), scale, () =>
      c.drawImage(canvas, -size / 2, -size / 2, size, size),
    );
  }

  function group(
    x: number,
    y: number,
    rot: number,
    scale: number,
    fn: () => void,
  ) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(scale, scale);
    try {
      fn();
    } finally {
      c.restore();
    }
  }
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    col: string,
    r = 0,
  ) {
    c.fillStyle = col;
    if (r) {
      c.beginPath();
      c.roundRect(x, y, w, h, r);
      c.fill();
    } else c.fillRect(x, y, w, h);
  }
  function oval(x: number, y: number, w: number, h: number, col: string) {
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, T);
    c.fillStyle = col;
    c.fill();
  }
  function star(x: number, y: number, r: number, col: string, a = 0, n = 4) {
    group(x, y, a, 1, () => {
      for (let i = 0; i < n; i++) {
        rect(-r, -r * 0.115, r * 2, r * 0.23, col, 1);
        c.rotate(PI / n);
      }
    });
  }
  function spark(x: number, y: number, r: number, col: string, a = 0) {
    group(x, y, a, r, () => {
      c.beginPath();
      c.moveTo(0, -1);
      c.quadraticCurveTo(0.055, -0.055, 1, 0);
      c.quadraticCurveTo(0.055, 0.055, 0, 1);
      c.quadraticCurveTo(-0.055, 0.055, -1, 0);
      c.quadraticCurveTo(-0.055, -0.055, 0, -1);
      c.fillStyle = col;
      c.fill();
    });
  }
  function txt(
    s: string,
    x: number,
    y: number,
    size: number,
    max = 875,
    col = fg,
    align: CanvasTextAlign = "left",
    body = false,
  ) {
    c.font =
      (body ? "500 " : "800 ") +
      size +
      "px " +
      (body ? '"DM Sans"' : '"Bricolage Grotesque"');
    const legibleWidth = (max * size) / 29;
    if (size >= 32 && c.measureText(s).width > legibleWidth) {
      const chars = Array.from(s);
      let low = 0,
        high = chars.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >>> 1;
        if (
          c.measureText(chars.slice(0, mid).join("") + "…").width <=
          legibleWidth
        )
          low = mid;
        else high = mid - 1;
      }
      s = chars.slice(0, low).join("").trimEnd() + "…";
    }
    c.fillStyle = col;
    c.textAlign = align;
    c.textBaseline = "alphabetic";
    c.fillText(s, x, y, max);
  }
  function rise(
    s: string,
    y: number,
    sz: number,
    delay = 0,
    width = 873,
    x = 85,
    col = fg,
  ) {
    const a = ease((t - delay) / 0.6);
    if (!a) return;
    c.save();
    c.beginPath();
    c.rect(0, y - sz * 1.05, W, sz * 1.29);
    c.clip();
    try {
      txt(s, x, y + (1 - a) * sz * 1.25, sz, width, col);
    } finally {
      c.restore();
    }
  }
  function headline(lines: readonly string[], size = 124) {
    lines.forEach((l, i) => rise(l, 395 + i * size * 0.95, size, 0.08 * i));
  }
  function badge(
    s: string,
    x: number,
    y: number,
    w: number,
    h: number,
    a: number,
    fill = lime,
    rot = -0.095,
  ) {
    if (a <= 0) return;
    group(x, y, rot + 0.02 * sin(t * 2.8), bounce(a), () => {
      rect(-w / 2, -h / 2, w, h, black, h * 0.5);
      rect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, fill, h * 0.5);
      txt(s, 0, h * 0.16, h * 0.46, w - 55, black, "center");
    });
  }
  function rib(y: number, col: string, phase = 0) {
    for (let i = -3; i < 27; i++) {
      const f = i / 24,
        p = phase + 2.4 * t + f * 6;
      group(f * W, y + 52 * sin(p), 0.65 * sin(p + 0.9), 1, () =>
        rect(-15, -106 - 35 * cos(p), 30, 212 + 70 * cos(p), col, 15),
      );
    }
  }
  function chrome(i: number) {
    star(115, 187, 31, fg, t * 0.48);
    txt(d.creator, 164, 203, 49, 555);
    txt(
      pad(i + 1) + " / " + pad(scenes.length),
      943,
      201,
      36,
      198,
      fg,
      "right",
      true,
    );
    const n = scenes.length,
      w = 850 / n;
    for (let k = 0; k < n; k++) {
      rect(86 + k * w, 1581, w - 6, 6, bg === ink ? "#534c6d" : "#14141436", 3);
      if (k <= i) rect(86 + k * w, 1581, (w - 6) * (k === i ? u : 1), 6, fg, 3);
    }
    txt(d.period, 86, 1640, 34, 554, fg, "left", true);
    txt("BW / " + d.year, 933, 1640, 34, 254, fg, "right");
  }
  function cover() {
    rise("Builder", 452, 174, -0.25, 576);
    rise("Wrapped", 623, 194, -0.18, 872);
    group(
      818,
      380,
      -0.18 + 0.035 * sin(4 * t),
      bounce((t + 0.01) / 0.58),
      () => {
        oval(0, 0, 141, 69, black);
        oval(0, 0, 137, 65, lime);
        txt(d.year, 0, 28, 83, 242, black, "center");
      },
    );
    const a = ease(t / 0.9);
    object(
      0,
      530,
      1021 + 115 * (1 - a),
      765 + 38 * sin(u * 3.4),
      0.7 + u * 4.2,
      0.67 + 0.33 * a,
    );
    spark(165, 826, 70 * (1 + 0.17 * sin(5 * t)), black, 0.15 * t);
    spark(100, 913, 31, violet);
    spark(878, 1265, 62, violet, -t * 0.25);
    rise(d.intro, 1455, 58, 0.32);
    const x = ease((t - 0.55) / 0.45);
    if (x)
      txt(d.intro2, 86 - 255 * (1 - x), 1520, 45, 845, black, "left", true);
  }
  function projectScene(s: RenderProjectsScene, i: number) {
    const dark = bg === ink;
    rise(s.title[0], 395, 113, 0, 709);
    rise(s.title[1], 502, 113, 0.08, 858);
    star(878, 359, 59, alt, t * 0.9, 4);
    const dist = s.projects.length === 5 ? 188 : 216;
    const top = 595;
    s.projects.forEach(([name, desc], j) => {
      const a = ease((t - 0.06 - j * 0.098) / 0.43),
        y = top + j * dist;
      if (!a) return;
      const focus =
        sm((t - 0.82 - j * 1.02) / 0.15) - sm((t - 1.72 - j * 1.02) / 0.23);
      group(-1100 * (1 - a), y, 0, 1, () => {
        rect(85, 0, 855, 2, fg);
        const col = dark ? lime : violet;
        if (focus > 0)
          rect(85, 4, 855 * focus, dist - 8, dark ? "#342b58" : "#ffffff62");
        group(134, dist * 0.48, 0.07 * sin(t * 3 + j), 1, () => {
          oval(0, 0, 43 + 3 * focus, 43 + 3 * focus, focus > 0.2 ? col : fg);
          txt(
            pad(s.offset + j + 1),
            0,
            13,
            39,
            61,
            focus > 0.2 ? (dark ? ink : paper) : bg,
            "center",
          );
        });
        txt(name, 206, dist * 0.45, 66 + focus * 3, 725, fg);
        txt(desc, 207, dist * 0.45 + 59, 41, 724, fg, "left", true);
      });
    });
    rect(
      85,
      top + s.projects.length * dist,
      855 * ease((t - 0.46) / 0.45),
      2,
      fg,
    );
    rib(1860, dark ? lime : violet, i);
  }
  function count(s: Extract<StoryScene, { value: number }>) {
    const val = fmt(Math.round(s.value * ease((t + 0.04) / 1.12)));
    txt(val, 72, 600, 291, 875, alt);
    rise(s.unit, 707, 85, 0.12);
  }
  function months(s: Extract<StoryScene, { kind: "months" }>) {
    count(s);
    rise(s.headline, 814, 59, 0.26);
    const high = Math.max(1, ...s.series);
    const months = (
      en ? "J F M A M J J A S O N D" : "E F M A M J J A S O N D"
    ).split(" ");
    s.series.forEach((v, j) => {
      const x = 91 + 71 * j,
        h = ((345 * v) / high) * ease((t - 0.24 - 0.065 * j) / 0.75);
      rect(x, 1242 - h, 59, Math.max(h, 4), v === high ? black : violet, 7);
      txt(months[j], x + 29, 1298, 34, 64, black, "center");
      if (v === high)
        star(x + 30, 1192 - h, 32 * ease((t - 1.2) / 0.4), black, t * 0.8);
    });
    rise(s.caption, 1425, 56, 1.12);
    badge(s.note, 393, 1502, 619, 86, (t - 1.48) / 0.47, lime, -0.03);
  }
  function rank(s: Extract<StoryScene, { kind: "rank" }>) {
    count(s);
    rise(s.headline, 858, 56, 0.34);
    const high = Math.max(1, ...s.rows.map((r) => r[1]));
    s.rows.forEach(([name, value], j) => {
      const v = ease((t - 0.54 - 0.14 * j) / 0.85),
        y = 986 + 120 * j;
      txt(name, 85, y, 47, 578, paper, "left", true);
      txt(
        fmt(Math.round(value * v * 10) / 10) + (value === 1 && s.suffix === " commits" ? " commit" : s.suffix),
        939,
        y,
        48,
        238,
        paper,
        "right",
      );
      rect(87, y + 23, 850, 22, "#38324c", 11);
      if (value * v > 0)
        rect(
          87,
          y + 23,
          (850 * v * value) / high,
          22,
          j === 0 ? lime : lilac,
          11,
        );
    });
    star(875, 340, 70, lime, t);
  }
  function orbit(s: Extract<StoryScene, { kind: "orbit" }>) {
    count(s);
    txt(s.headline, 85, 800, 49, 855, fg, "left", true);
    object(1, 517, 1144, 780, 2 + u * 5.1, 0.6 + 0.4 * ease(t / 0.75));
    spark(146, 965, 63, ink, t * 0.4);
    spark(906, 1180, 51, alt, t);
    badge(s.caption, 515, 1465, 836, 115, (t - 0.85) / 0.44, lime, -0.062);
  }
  function receipt(s: Extract<StoryScene, { kind: "receipt" }>) {
    headline(s.title);
    rib(1380, violet, 1.5);
    group(
      515,
      1040 + 900 * (1 - ease(t / 0.68)),
      0.045 + 0.038 * sin(t * 1.6),
      1,
      () => {
        rect(-408, -400, 816, 792, paper);
        for (let i = 0; i < 24; i++) {
          oval(-391 + i * 34, 392, 11, 12, lime);
          oval(-391 + i * 34, -400, 10, 11, lime);
        }
        txt(s.note, -344, -301, 41, 688, black, "left", true);
        for (let i = 0; i < 22; i++) {
          rect(-345 + i * 32, -254, 21, 3, black);
          rect(-345 + i * 32, 5, 21, 3, black);
        }
        s.rows.forEach(([label, value], i) => {
          const y = -151 + 105 * i;
          txt(label, -345, y, 48, 287, black, "left", true);
          txt(value, 341, y, 62, 383, black, "right");
        });
        txt(s.headline, -345, 97, 45, 681, black, "left", true);
        txt(s.value, -352, 224, 115, 691, violet);
        for (let x = 0, j = 0; x < 676; j++) {
          let w = 3 + ((j * 7) % 14);
          rect(-345 + x, 274, w, 57, black);
          x += w + 5 + sin(j) * 2;
        }
      },
    );
  }
  function balance(s: Extract<StoryScene, { kind: "balance" }>) {
    headline(s.title, 134);
    badge(s.headline, 417, 700, 650, 130, (t - 0.2) / 0.47, lime, -0.07);
    rise(s.caption, 868, 64, 0.43);
    const compact = s.rows.length > 2;
    const step = compact ? Math.floor(500 / s.rows.length) : 234;
    s.rows.forEach(([label, value], i) => {
      const y = 950 + i * step,
        progress = ease((t - 0.58 - i * 0.35) / 0.69);
      group(-1055 * (1 - progress), y, 0, 1, () => {
        rect(80, 0, 868, compact ? step - 12 : 214, i % 2 ? mint : lilac, 22);
        if (compact) {
          txt(label, 121, (step - 12) / 2 + 16, 48, 520, black, "left", true);
          txt(value, 904, (step - 12) / 2 + 23, 64, 235, black, "right");
        } else {
          txt(label, 121, 71, 44, 738, black, "left", true);
          txt(value, 112, 166, 91, 776, black);
        }
      });
    });
    rise(s.note, 1518, 48, 1.34);
    star(867, 687, 68, alt, t * 1.3);
  }
  function burst(s: Extract<StoryScene, { kind: "burst" }>) {
    headline(s.title, 114);
    for (let i = 0; i < 24; i++) {
      const a = (i * T) / 24 + t * 0.21;
      group(520, 960, a, 1, () =>
        rect(
          259 + sin(i * 1.57 + t * 3) * 16,
          -21,
          (127 + 23 * cos(i * 2.3 + t * 4)) * bounce((t - i * 0.018) / 0.57),
          42,
          lime,
          22,
        ),
      );
    }
    group(519, 962, -0.075, bounce((t - 0.07) / 0.57), () => {
      txt(s.value, 0, 26, 246, 670, black, "center");
      txt(s.unit, 0, 115, 63, 785, black, "center");
    });
    rise(s.caption, 1463, 50, 0.5);
    txt(s.note, 87, 1523, 45, 840, black, "left", true);
  }
  function summary(s: Extract<StoryScene, { kind: "summary" }>) {
    headline(s.title, 126);
    object(2, 522, 811, 630, 0.5 + u * 4);
    spark(165, 759, 60, ink, t * 0.3);
    spark(867, 931, 65, violet, t * 0.5);
    s.rows.forEach(([label, value], i) => {
      const y = 1117 + 87 * i,
        p = ease((t - 0.12 - i * 0.1) / 0.42);
      group(-1070 * (1 - p), y, 0, 1, () => {
        rect(85, -10, 851, 2, black);
        txt(label, 85, 52, 43, 578, black, "left", true);
        txt(value, 937, 54, 62, 234, black, "right");
      });
    });
    badge(s.note, 511, 1497, 759, 94, (t - 0.76) / 0.48, lime, -0.035);
  }
  function render(i: number, idx: number, width: number, height: number) {
    const s = scenes[i];
    t = idx / F;
    u = idx / (s.frames - 1);
    bg = s.bg;
    fg = bg === ink ? paper : black;
    alt = bg === ink ? lime : violet;
    c.save();
    try {
      c.setTransform(width / W, 0, 0, height / H, 0, 0);
      rect(0, 0, W, H, bg);
      c.save();
      let p = ease(t / 0.54);
      if (i > 0) {
        c.translate(W / 2, H / 2);
        c.scale(1 + 0.07 * (1 - p), 1 + 0.07 * (1 - p));
        c.translate(-W / 2, -H / 2);
      }
      try {
        switch (s.kind) {
          case "intro":
            cover();
            break;
          case "projects":
            projectScene(s, i);
            break;
          case "months":
            months(s);
            break;
          case "rank":
            rank(s);
            break;
          case "orbit":
            orbit(s);
            break;
          case "receipt":
            receipt(s);
            break;
          case "balance":
            balance(s);
            break;
          case "burst":
            burst(s);
            break;
          case "summary":
            summary(s);
            break;
        }
      } finally {
        c.restore();
      }
      chrome(i);
      // A stepped shutter closes across the cut, then reveals the incoming type.
      const from = idx / 11,
        to = (s.frames - 1 - idx) / 11;
      if ((i && from < 1) || (i < scenes.length - 1 && to < 1)) {
        const close = to < 1,
          k = close ? i : i - 1,
          pr = close ? 1 - to : from;
        const colors = [violet, black, lime, lilac];
        if (k % 3 === 0) {
          for (let j = 0; j < 8; j++) {
            const v = sm(pr * 1.4 - j * 0.055);
            const x = close ? W * (1 - v) : -W * v;
            rect(x, j * 240, W + 1, 242, colors[k % 4]);
          }
        } else if (k % 3 === 1) {
          group(540, 960, (close ? pr : 1 + pr) * 1.46, 1, () => {
            const w = 1450 * sm(close ? pr : 1 - pr);
            if (w) {
              star(0, 0, w, colors[k % 4], 0, 7);
              oval(0, 0, w * 0.84, w * 0.84, colors[k % 4]);
            }
          });
        } else {
          const amount = sm(close ? pr : 1 - pr);
          for (let j = 0; j < 10; j++) {
            let len = H * amount;
            rect(108 * j, j % 2 ? 0 : H - len, 110, len + 1, colors[k % 4]);
          }
        }
      }
    } finally {
      c.restore();
    }
  }

  function paint(
    ctx: Ctx,
    chapterIndex: number,
    localFrame: number,
    width: number,
    height: number,
  ) {
    if (!(width > 0 && height > 0)) return;
    c = ctx;
    side = Math.max(
      1,
      Math.min(936, Math.ceil(936 * Math.max(width / W, height / H))),
    );
    render(chapterIndex, localFrame, width, height);
  }

  function drawFrame(
    ctx: Ctx,
    chapterIndex: number,
    progress: number,
    width = ctx.canvas.width,
    height = ctx.canvas.height,
  ) {
    const chapter = chapters[chapterIndex];
    if (!chapter || !Number.isFinite(progress)) return;
    paint(
      ctx,
      chapterIndex,
      Math.round(clamp(progress) * (chapter.frames - 1)),
      width,
      height,
    );
  }

  function drawFrameAt(
    ctx: Ctx,
    globalFrame: number,
    width = ctx.canvas.width,
    height = ctx.canvas.height,
  ) {
    if (!Number.isFinite(globalFrame)) return;
    const frame = Math.max(
      0,
      Math.min(totalFrames - 1, Math.round(globalFrame)),
    );
    let lo = 0,
      hi = chapters.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (chapters[mid].fromFrame <= frame) lo = mid;
      else hi = mid - 1;
    }
    paint(ctx, lo, frame - chapters[lo].fromFrame, width, height);
  }

  function drawCard(
    ctx: Ctx,
    width = ctx.canvas.width,
    height = ctx.canvas.height,
  ) {
    const last = chapters[chapters.length - 1];
    paint(ctx, last.index, Math.round(last.frames * 0.72), width, height);
  }

  function dispose() {
    model = undefined;
  }

  function drawLocalFrame(ctx: Ctx, chapterIndex: number, frame: number) {
    const scene = scenes[chapterIndex];
    if (!scene || !Number.isFinite(frame)) return;
    paint(
      ctx,
      chapterIndex,
      Math.max(0, Math.min(scene.frames - 1, Math.round(frame))),
      ctx.canvas.width,
      ctx.canvas.height,
    );
  }

  return {
    chapters,
    totalFrames,
    drawFrame,
    drawFrameAt,
    drawCard,
    dispose,
    drawLocalFrame,
  };
}

export function createRenderer(script: StoryScript) {
  validateScript(script);
  const { chapters, totalFrames, drawFrame, drawFrameAt, drawCard, dispose } =
    buildRenderer(script, buildRenderScenes(script));
  return { chapters, totalFrames, drawFrame, drawFrameAt, drawCard, dispose };
}

const frameRenderers = new WeakMap<
  RenderScene[],
  WeakMap<StoryScript, ReturnType<typeof buildRenderer>>
>();

export function renderSceneFrame(
  ctx: CanvasRenderingContext2D,
  script: StoryScript,
  scenes: RenderScene[],
  sceneIdx: number,
  frameIdx: number,
): void {
  let byScript = frameRenderers.get(scenes);
  if (!byScript) {
    byScript = new WeakMap();
    frameRenderers.set(scenes, byScript);
  }
  let renderer = byScript.get(script);
  if (!renderer) {
    renderer = buildRenderer(script, scenes);
    byScript.set(script, renderer);
  }
  renderer.drawLocalFrame(ctx, sceneIdx, frameIdx);
}

const renderers = new WeakMap<StoryScript, ReturnType<typeof createRenderer>>();
function rendererFor(script: StoryScript) {
  let renderer = renderers.get(script);
  if (!renderer) {
    renderer = createRenderer(script);
    renderers.set(script, renderer);
  }
  return renderer;
}

export function drawFrame(
  ctx: Ctx,
  script: StoryScript,
  chapterIndex: number,
  progress: number,
  width?: number,
  height?: number,
): void {
  rendererFor(script).drawFrame(ctx, chapterIndex, progress, width, height);
}

export function drawFrameAt(
  ctx: Ctx,
  script: StoryScript,
  globalFrame: number,
  width?: number,
  height?: number,
): void {
  rendererFor(script).drawFrameAt(ctx, globalFrame, width, height);
}

export function drawCard(
  ctx: Ctx,
  script: StoryScript,
  width?: number,
  height?: number,
): void {
  rendererFor(script).drawCard(ctx, width, height);
}

export function renderStillDataUrl(
  script: StoryScript,
  sceneIdx: number,
  progress = 0.68,
  mimeType: "image/jpeg" | "image/png" = "image/jpeg",
  quality = 0.94,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  const scenes = buildRenderScenes(script);
  const scene = scenes[sceneIdx];
  const frameIdx = Math.floor((scene?.frames ?? 1) * progress);
  renderSceneFrame(ctx, script, scenes, sceneIdx, frameIdx);
  return canvas.toDataURL(mimeType, quality);
}

export async function renderSummaryCardBlob(
  script: StoryScript,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  const scenes = buildRenderScenes(script);
  const lastIdx = scenes.length - 1;
  renderSceneFrame(
    ctx,
    script,
    scenes,
    lastIdx,
    Math.round(scenes[lastIdx].frames * 0.72),
  );
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode card PNG"));
    }, "image/png");
  });
}
