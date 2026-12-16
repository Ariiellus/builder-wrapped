"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildRenderScenes,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FPS,
  renderSceneFrame,
} from "@/lib/renderer";
import { decodeShareHash } from "@/lib/export";
import { assertValidStoryScript } from "@/lib/validate";
import type { StoryScript, WrappedRequest } from "@/lib/types";
import { ExportBar } from "./ExportBar";
import ScriptEditorDrawer from "./ScriptEditorDrawer";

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
export function StoryPlayer({ script, request, warnings = [], onScriptChange, onBack }: StoryPlayerProps) {
  const [story, setStory] = useState(script);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scenes = useMemo(() => buildRenderScenes(story), [story]);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [error, setError] = useState("");
  const [seekVersion, setSeekVersion] = useState(0);
  const root = useRef<HTMLElement>(null);
  const position = useRef(0.68);
  const savedScript = useRef<StoryScript | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const en = story.language === "en";
  const titles = useMemo(() => scenes.map((scene) => scene.kind === "intro" ? (en ? "Your year" : "Tu año") : "title" in scene ? scene.title.join(" ") : scene.headline), [scenes, en]);

  useEffect(() => {
    if (script === savedScript.current) return;
    setStory(script);
    setChapterIndex(0);
    position.current = 0.68;
    setPlaying(false);
  }, [script]);
  useEffect(() => { document.documentElement.lang = story.language; }, [story.language]);
  useEffect(() => {
    window.scrollTo(0, 0);
    root.current?.focus({ preventScroll: true });
    const load = () => {
      try {
        const shared = decodeShareHash(window.location.hash);
        if (shared) { setStory(shared); setChapterIndex(0); position.current = 0.68; setPlaying(false); }
      } catch { setError("This story link is invalid. / Este enlace no es válido."); }
    };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  const go = useCallback((index: number) => {
    position.current = playing ? 0 : 0.68;
    setChapterIndex(Math.max(0, Math.min(scenes.length - 1, index)));
    setSeekVersion((version) => version + 1);
  }, [scenes.length, playing]);

  const toggle = () => {
    if (!playing && chapterIndex === scenes.length - 1 && position.current >= 1) { position.current = 0; setChapterIndex(0); }
    else if (!playing && position.current === 0.68) position.current = 0;
    setPlaying(!playing);
  };

  const saveEdits = (next: StoryScript) => {
    try {
      assertValidStoryScript(next);
      savedScript.current = next;
      position.current = 0.68;
      setStory(next);
      setSeekVersion((version) => version + 1);
      onScriptChange?.(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Invalid text.");
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let disposed = false;
    let raf = 0;
    let previous: number | undefined;
    let localFrame = position.current * (scenes[chapterIndex].frames - 1);
    const draw = () => {
      ctx.save();
      try {
        renderSceneFrame(ctx, story, scenes, chapterIndex, Math.round(localFrame));
      } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not render story."); setPlaying(false); }
      finally { ctx.restore(); }
    };
    const tick = (now: number) => {
      if (disposed) return;
      if (previous !== undefined && !document.hidden) localFrame += Math.min((now - previous) / 1000, 0.1) * FPS;
      previous = now;
      const max = scenes[chapterIndex].frames - 1;
      localFrame = Math.min(max, localFrame);
      position.current = localFrame / max;
      draw();
      if (localFrame >= max) {
        if (chapterIndex < scenes.length - 1) { position.current = 0; setChapterIndex(chapterIndex + 1); }
        else setPlaying(false);
      } else raf = requestAnimationFrame(tick);
    };
    void document.fonts.ready.then(() => { if (!disposed) { draw(); if (playing) raf = requestAnimationFrame(tick); } });
    return () => { disposed = true; cancelAnimationFrame(raf); };
  }, [story, scenes, chapterIndex, playing, seekVersion]);

  return (
    <section ref={root} tabIndex={0} aria-label={en ? "Your Builder Wrapped story player" : "Reproductor de tu Builder Wrapped"} onKeyDown={(event) => {
      if (editorOpen || event.altKey || event.ctrlKey || event.metaKey || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement).tagName)) return;
      if (event.key === "ArrowRight") { event.preventDefault(); go(chapterIndex + 1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); go(chapterIndex - 1); }
      if (event.code === "Space" && (event.target as HTMLElement).tagName !== "BUTTON") { event.preventDefault(); toggle(); }
    }} className="mx-auto min-h-screen max-w-6xl bg-[#171522] px-5 py-6 text-[#f6f5ef] outline-offset-[-4px] md:px-10">
      <header className="mb-7 flex items-center justify-between gap-4 border-b border-white/15 pb-5"><span className="font-display text-lg font-extrabold tracking-tight">builder<span className="text-[#d4fc51]">wrapped</span><span className="ml-2 text-xs font-normal text-white/45">{story.year}</span></span>{onBack && <button type="button" onClick={onBack} className="min-h-11 rounded-full border border-white/20 px-4 text-sm hover:bg-white/10">← {en ? "Start again" : "Crear otro"}</button>}</header>
      {!!warnings.length && <details open className="mb-5 rounded-xl border border-white/15 p-3 text-xs text-white/70"><summary className="cursor-pointer">{en ? "About these numbers" : "Sobre estas cifras"}</summary><ul className="mt-3 list-disc space-y-2 pl-4">{warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}
      <div className="grid items-center gap-8 lg:grid-cols-[1fr_340px] lg:gap-16">
        <div className="min-w-0">
          <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-2xl border border-white/15 bg-[#f6f5ef] shadow-[0_24px_90px_#0006]" style={{ touchAction: "pan-y" }} onTouchStart={(event) => { const touch = event.changedTouches[0]; swipe.current = { x: touch.clientX, y: touch.clientY }; }} onTouchEnd={(event) => { const start = swipe.current; swipe.current = null; if (!start) return; const touch = event.changedTouches[0]; const dx = touch.clientX - start.x; const dy = touch.clientY - start.y; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) go(chapterIndex + (dx < 0 ? 1 : -1)); }}>
            <canvas ref={canvasRef} width={CANVAS_WIDTH / 2} height={CANVAS_HEIGHT / 2} role="img" aria-label={`${chapterIndex + 1} / ${scenes.length} · ${titles[chapterIndex]}`} className="block aspect-[9/16] h-[min(64svh,640px)] max-w-full object-contain"/>
          </div>
          <div className="mx-auto mt-4 flex max-w-sm items-center justify-between gap-3"><button type="button" aria-label={en ? "Previous chapter" : "Capítulo anterior"} disabled={chapterIndex === 0} onClick={() => go(chapterIndex - 1)} className="h-11 w-11 rounded-full border border-white/25 text-xl disabled:opacity-25">←</button><button type="button" aria-pressed={playing} onClick={toggle} className="min-h-11 min-w-32 rounded-full bg-[#f6f5ef] px-5 text-sm font-bold text-[#171522]">{playing ? (en ? "Pause" : "Pausar") : (en ? "Play story" : "Reproducir")}</button><button type="button" aria-label={en ? "Next chapter" : "Capítulo siguiente"} disabled={chapterIndex === scenes.length - 1} onClick={() => go(chapterIndex + 1)} className="h-11 w-11 rounded-full border border-white/25 text-xl disabled:opacity-25">→</button></div>
          <nav aria-label={en ? "Story chapters" : "Capítulos de la historia"} className="mt-4 flex flex-wrap justify-center gap-2">{scenes.map((scene, index) => <button key={`${scene.kind}-${index}`} type="button" onClick={() => go(index)} aria-current={index === chapterIndex ? "step" : undefined} aria-label={`${index + 1}. ${titles[index]}`} title={titles[index]} className={`min-h-11 min-w-11 rounded-full px-3 text-xs font-bold ${index === chapterIndex ? "bg-[#d4fc51] text-[#171522]" : "bg-white/10 hover:bg-white/20"}`}>{String(index + 1).padStart(2, "0")}</button>)}</nav>
          <p aria-live="polite" className="mt-3 text-center text-xs text-white/50">{chapterIndex + 1} / {scenes.length} · {titles[chapterIndex]}</p>
        </div>
        <aside className="mx-auto w-full max-w-md space-y-6 lg:mx-0"><div><p className="text-xs font-bold uppercase tracking-[0.22em] text-[#cabaff]">{en ? "Your year, replayed" : "Tu año, en una historia"}</p><h1 className="font-display mt-3 text-4xl font-extrabold leading-[1.05] tracking-tight md:text-5xl">{en ? "You built it. Now own it." : "Lo construiste. Ahora cuéntalo."}</h1><p className="mt-4 text-sm leading-relaxed text-white/60">{story.creator} · {story.period}</p></div>
          <ExportBar script={story} chapterIndex={chapterIndex} onEdit={() => { setPlaying(false); setEditorOpen(true); }} onExportingChange={(exporting) => { if (exporting) setPlaying(false); }}/>
          <p className="text-xs text-white/40">{en ? "Use ← → keys or swipe to explore each chapter." : "Usa las teclas ← → o desliza para explorar."}</p>
          {request && <p className="text-xs text-white/35">{request.usernames.map((name) => `@${name}`).join(" + ")} · {request.year}</p>}
          {error && <p role="alert" className="rounded-xl border border-red-300/40 bg-red-300/10 p-3 text-sm text-red-200">{error}</p>}
        </aside>
      </div>
      <ScriptEditorDrawer script={story} open={editorOpen} onClose={() => setEditorOpen(false)} onSave={saveEdits}/>
    </section>
  );
}

export default StoryPlayer;
