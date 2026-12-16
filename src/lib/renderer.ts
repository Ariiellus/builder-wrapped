import type {
  RenderScene,
  StoryScript,
  StoryTimeline,
} from "./types";

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;
export const FPS = 30;

export const PALETTE = {
  paper: "#f6f5ef",
  black: "#15151a",
  ink: "#1b182c",
  violet: "#5a2bde",
  lilac: "#cabaff",
  lime: "#d4fc51",
  mint: "#a9eed0",
} as const;

const GROUP_COLORS = [
  PALETTE.mint,
  PALETTE.lilac,
  PALETTE.lime,
  PALETTE.ink,
] as const;

const SCENE_DEFAULTS: Record<string, [number, string]> = {
  months: [4.1, PALETTE.lilac],
  rank: [4.2, PALETTE.ink],
  orbit: [4.1, PALETTE.paper],
  receipt: [4.3, PALETTE.lime],
  balance: [4.7, PALETTE.paper],
  burst: [4.1, PALETTE.lilac],
  summary: [4.4, PALETTE.paper],
};

export function buildRenderScenes(script: StoryScript): RenderScene[] {
  const projectScenes: RenderScene[] = script.groups.map((group, idx) => ({
    ...group,
    kind: "projects",
    bg: GROUP_COLORS[idx % GROUP_COLORS.length],
    frames: 195,
    offset: script.groups
      .slice(0, idx)
      .reduce((acc, prev) => acc + prev.projects.length, 0),
  }));

  const metricScenes: RenderScene[] = script.scenes.map((scene) => {
    const [seconds, bg] = SCENE_DEFAULTS[scene.kind] ?? [4.2, PALETTE.paper];
    return {
      ...scene,
      bg,
      frames: Math.round(FPS * seconds),
    };
  });

  return [
    { kind: "intro", bg: PALETTE.paper, frames: 102 },
    ...projectScenes,
    ...metricScenes,
  ];
}

export function buildTimeline(script: StoryScript): StoryTimeline {
  const scenes = buildRenderScenes(script);
  let cursor = 0;
  const chapters = scenes.map((scene, idx) => {
    const entry = {
      chapter: idx + 1,
      kind: scene.kind,
      fromFrame: cursor,
      frames: scene.frames,
      fromSeconds: +(cursor / FPS).toFixed(3),
    };
    cursor += scene.frames;
    return entry;
  });
  return { fps: FPS, totalFrames: cursor, chapters };
}

/**
 * Renders a single animation frame of a Builder Wrapped scene onto a 1080x1920 Canvas 2D context.
 *
 * Owned by: feat/canvas-renderer
 */
export function renderSceneFrame(
  ctx: CanvasRenderingContext2D,
  script: StoryScript,
  scenes: RenderScene[],
  sceneIdx: number,
  frameIdx: number,
): void {
  const scene = scenes[sceneIdx];
  if (!scene) return;
  ctx.save();
  ctx.fillStyle = scene.bg;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.fillStyle = scene.bg === PALETTE.ink ? PALETTE.paper : PALETTE.black;
  ctx.font = "800 96px 'Bricolage Grotesque', sans-serif";
  ctx.fillText("Builder Wrapped", 85, 420, 900);
  ctx.font = "500 44px 'DM Sans', sans-serif";
  ctx.fillText(`${script.creator} · ${script.year} · ${scene.kind} (${frameIdx})`, 85, 510, 900);
  ctx.restore();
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

export async function renderSummaryCardBlob(script: StoryScript): Promise<Blob> {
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
