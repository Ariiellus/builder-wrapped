"use client";

import { useEffect, useRef, useState } from "react";
import {
  buildRenderScenes,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  renderSceneFrame,
} from "@/lib/renderer";
import type { StoryScript, WrappedRequest } from "@/lib/types";

export interface StoryPlayerProps {
  script: StoryScript;
  request?: WrappedRequest;
  warnings?: string[];
  onScriptChange?: (next: StoryScript) => void;
  onBack?: () => void;
}

/**
 * Interactive 9:16 vertical story player, editor, and export bar.
 *
 * Owned by: feat/story-player-export
 */
export function StoryPlayer({ script, onBack }: StoryPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scenes = buildRenderScenes(script);
  const [chapterIndex, setChapterIndex] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scene = scenes[chapterIndex];
    if (!scene) return;
    renderSceneFrame(ctx, script, scenes, chapterIndex, Math.floor(scene.frames * 0.68));
  }, [script, scenes, chapterIndex]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="rounded-full bg-white/10 px-4 py-1.5 text-sm text-white hover:bg-white/20"
        >
          ← Volver
        </button>
      )}
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="max-h-[82vh] w-auto rounded-2xl shadow-2xl"
      />
      <div className="flex gap-2">
        {scenes.map((scene, idx) => (
          <button
            key={`${scene.kind}-${idx}`}
            type="button"
            onClick={() => setChapterIndex(idx)}
            className={`rounded-xl px-3 py-1 text-sm font-bold ${
              idx === chapterIndex
                ? "bg-[#d4fc51] text-[#15151a]"
                : "bg-white/10 text-white"
            }`}
          >
            {String(idx + 1).padStart(2, "0")}
          </button>
        ))}
      </div>
    </div>
  );
}
