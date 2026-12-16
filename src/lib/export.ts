import type { StoryScript } from "@/lib/types";
import { buildRenderScenes, CANVAS_HEIGHT as HEIGHT, CANVAS_WIDTH as WIDTH, FPS, getTotalFrames, renderSceneFrame } from "@/lib/renderer";
import { assertValidStoryScript as validateScript } from "@/lib/validate";

function createRenderer(script: StoryScript) {
  validateScript(script);
  const scenes = buildRenderScenes(script);
  let cursor = 0;
  const chapters = scenes.map((scene, index) => {
    const title = scene.kind === "intro" ? `${script.creator} · ${script.year}`
      : "title" in scene ? scene.title.join(" ")
      : scene.headline;
    const chapter = { index, title, frames: scene.frames, fromFrame: cursor, durationSeconds: scene.frames / FPS };
    cursor += scene.frames;
    return chapter;
  });
  return {
    chapters,
    totalFrames: cursor,
    drawFrame(ctx: CanvasRenderingContext2D, index: number, progress: number) {
      renderSceneFrame(ctx, script, scenes, index, Math.round(progress * (scenes[index].frames - 1)));
    },
    drawFrameAt(ctx: CanvasRenderingContext2D, frame: number) {
      const chapter = chapters.find((chapter) => frame < chapter.fromFrame + chapter.frames) ?? chapters[chapters.length - 1];
      renderSceneFrame(ctx, script, scenes, chapter.index, frame - chapter.fromFrame);
    },
    drawCard(ctx: CanvasRenderingContext2D) {
      const index = scenes.length - 1;
      renderSceneFrame(ctx, script, scenes, index, Math.round(scenes[index].frames * 0.72));
    },
    dispose() {},
  };
}

const MAX_SHARE_BYTES = 150_000;

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** A self-contained URL: the script stays in the fragment, never an API query. */
export async function createShareUrl(script: StoryScript, base = window.location.href): Promise<string> {
  validateScript(script);
  if (script.containsPrivateActivity) {
    throw new Error(script.language === "en" ? "Private stories can’t be shared by link." : "Las historias privadas no se pueden compartir por enlace.");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(script));
  if (bytes.length > MAX_SHARE_BYTES) throw new Error("This story link is too large.");
  let encoded = encodeBase64Url(bytes);
  if (typeof CompressionStream !== "undefined") {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    const compressed = `gz.${encodeBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()))}`;
    if (compressed.length < encoded.length) encoded = compressed;
  }
  const url = new URL(base);
  url.hash = `story=${encoded}`;
  return url.href;
}

export async function decodeShareHash(hash: string): Promise<StoryScript | null> {
  const encoded = new URLSearchParams(hash.replace(/^#/, "")).get("story");
  if (!encoded) return null;
  if (encoded.length > MAX_SHARE_BYTES * 4 / 3) throw new Error("This story link is too large.");
  const compressed = encoded.startsWith("gz.");
  const payload = compressed ? encoded.slice(3) : encoded;
  const binary = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let json = "";
  if (compressed) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot open compressed story links.");
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_SHARE_BYTES) throw new Error("This story link is too large.");
        json += decoder.decode(value, { stream: true });
      }
      json += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
  } else {
    json = decoder.decode(bytes);
  }
  const script: StoryScript = JSON.parse(json);
  validateScript(script);
  if (script.containsPrivateActivity) return null;
  return script;
}

export function exportFilename(script: StoryScript, kind: "card" | "story" | "mp4" | "webm"): string {
  const encoder = new TextEncoder();
  const slug = (value: string, limit: number) => {
    const normalized = value.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").toLowerCase().normalize("NFC")
      .replace(/\p{Variation_Selector}/gu, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, "-").replace(/^-+/, "");
    let result = "";
    let size = 0;
    for (const character of normalized) {
      size += encoder.encode(character).length;
      if (size > limit) break;
      result += character;
    }
    return /[\p{L}\p{N}]/u.test(result) ? result.replace(/-+$/, "") : "";
  };
  const creator = slug(script.creator, 64);
  const year = slug(script.year, 16);
  const suffix = { card: "card.png", story: "story.html", mp4: "video.mp4", webm: "video.webm" }[kind];
  return ["builder-wrapped", creator, year, suffix].filter(Boolean).join("-");
}

export function clearShareUrl(base: string): string {
  const url = new URL(base);
  const hash = new URLSearchParams(url.hash.slice(1));
  if (!hash.has("story")) return base;
  hash.delete("story");
  url.hash = hash.toString();
  return url.href;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // A delay is needed for Firefox/Safari to start reading the object URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function exportCanvas(): Promise<HTMLCanvasElement> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported in this browser.");
  return ctx;
}

export async function exportCard(script: StoryScript): Promise<Blob> {
  const canvas = await exportCanvas();
  const renderer = createRenderer(script);
  try {
    renderer.drawCard(context(canvas));
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the PNG.")), "image/png"));
  } finally {
    renderer.dispose();
  }
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** Rasterized chapters preserve the exact typography without any network fonts. */
export async function exportStoryHtml(script: StoryScript): Promise<Blob> {
  const canvas = await exportCanvas();
  const renderer = createRenderer(script);
  const en = script.language === "en";
  try {
    const chapters = renderer.chapters.map((chapter) => {
      renderer.drawFrame(context(canvas), chapter.index, 0.68);
      return { title: chapter.title, duration: chapter.durationSeconds, image: canvas.toDataURL("image/jpeg", 0.9) };
    });
    // Escape '<' even in JSON: user text must never terminate the script element.
    const data = JSON.stringify(chapters).replaceAll("<", "\\u003c");
    const title = escapeHtml(`${script.creator} · Builder Wrapped ${script.year}`);
    const html = `<!doctype html>
<html lang="${en ? "en" : "es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>*{box-sizing:border-box}body{margin:0;background:#171522;color:#f6f5ef;font:15px system-ui;display:flex;flex-direction:column;align-items:center;min-height:100vh;min-height:100dvh;padding:16px;gap:12px}h1{font-size:15px;margin:0;text-align:center}main{position:relative;flex:1;min-height:0;width:min(100%,calc((100dvh - 190px)*9/16));aspect-ratio:9/16;touch-action:pan-y}img{display:block;width:100%;height:100%;object-fit:contain;border-radius:16px;background:#f6f5ef}nav{display:flex;gap:6px;flex-wrap:wrap;justify-content:center}button{font:inherit;cursor:pointer;border:1px solid #ffffff50;background:transparent;color:inherit;padding:10px 16px;border-radius:24px;min-height:44px}button[aria-current],button:enabled:hover{background:#d4fc51;color:#171522}button:disabled{cursor:default;opacity:.35}button:focus-visible{outline:3px solid #cabaff;outline-offset:3px}progress{width:min(100%,360px);accent-color:#d4fc51}#status{margin:0;min-height:20px}</style></head>
<body><h1>${title}</h1><main aria-label="Builder Wrapped" tabindex="0"><img id="frame" alt=""></main><progress id="progress" max="1" value="0" aria-label="${en ? "Chapter progress" : "Progreso del capítulo"}"></progress><nav aria-label="${en ? "Playback" : "Reproducción"}"><button id="prev" aria-label="${en ? "Previous chapter" : "Capítulo anterior"}">←</button><button id="play">${en ? "Play" : "Reproducir"}</button><button id="next" aria-label="${en ? "Next chapter" : "Capítulo siguiente"}">→</button></nav><nav id="chapters" aria-label="${en ? "Chapters" : "Capítulos"}"></nav><p id="status" aria-live="polite"></p>
<script>"use strict";const chapters=${data},frame=document.getElementById('frame'),bar=document.getElementById('progress'),play=document.getElementById('play'),prev=document.getElementById('prev'),next=document.getElementById('next'),nav=document.getElementById('chapters'),main=document.querySelector('main');let n=0,elapsed=0,playing=false,last=0,startX=0;const buttons=chapters.map((c,i)=>{const b=document.createElement('button');b.textContent=String(i+1).padStart(2,'0');b.title=c.title;b.setAttribute('aria-label',c.title);b.onclick=()=>go(i);nav.append(b);return b});function sync(){prev.disabled=n===0;next.disabled=n===chapters.length-1;frame.src=chapters[n].image;frame.alt=chapters[n].title;buttons.forEach((b,i)=>i===n?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current'));document.getElementById('status').textContent=(n+1)+' / '+chapters.length+' · '+chapters[n].title;play.textContent=playing?'${en ? "Pause" : "Pausar"}':'${en ? "Play" : "Reproducir"}';play.setAttribute('aria-pressed',String(playing))}function go(i){if(i<0||i>=chapters.length)return;n=i;elapsed=0;bar.value=0;sync()}function toggle(){if(!playing&&n===chapters.length-1&&elapsed>=chapters[n].duration)go(0);playing=!playing;sync()}prev.onclick=()=>go(n-1);next.onclick=()=>go(n+1);play.onclick=toggle;document.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey)return;if(e.key==='ArrowRight'){e.preventDefault();go(n+1)}if(e.key==='ArrowLeft'){e.preventDefault();go(n-1)}if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();toggle()}});main.addEventListener('touchstart',e=>{startX=e.changedTouches[0].clientX},{passive:true});main.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>45)go(n+(dx<0?1:-1))},{passive:true});function tick(now){if(playing&&!document.hidden){elapsed+=Math.min((now-last)/1000,.1);if(elapsed>=chapters[n].duration){if(n<chapters.length-1)go(n+1);else{elapsed=chapters[n].duration;playing=false;sync()}}bar.value=elapsed/chapters[n].duration}last=now;requestAnimationFrame(tick)}sync();requestAnimationFrame(tick);</script></body></html>`;
    return new Blob([html], { type: "text/html;charset=utf-8" });
  } finally {
    renderer.dispose();
  }
}

export function videoExportSupported(): boolean {
  return typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function";
}

export function videoDurationLabel(script: StoryScript): string {
  const seconds = Math.round(getTotalFrames(script) / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export interface VideoExportOptions {
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

/** Records the deterministic canvas in real time; no server/FFmpeg required. */
export async function exportVideo(script: StoryScript, { signal, onProgress }: VideoExportOptions = {}): Promise<{ blob: Blob; filename: string }> {
  if (!videoExportSupported()) throw new Error("Video export is unavailable in this browser. Try Chrome or download the offline story.");
  const canvas = await exportCanvas();
  signal?.throwIfAborted();
  const renderer = createRenderer(script);
  const ctx = context(canvas);
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let animation = 0;
  let abort: (() => void) | undefined;
  try {
    const mimeType = ["video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("No supported video encoder was found. Download the offline story instead.");
    renderer.drawFrameAt(ctx, 0);
    stream = canvas.captureStream(FPS);
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    const activeRecorder = recorder;
    const chunks: Blob[] = [];
    const blob = await new Promise<Blob>((resolve, reject) => {
      let started: number | undefined;
      let settled = false;
      const fail = (error: unknown) => { settled = true; reject(error); if (activeRecorder.state !== "inactive") activeRecorder.stop(); };
      abort = () => fail(new DOMException("Video export cancelled", "AbortError"));
      signal?.addEventListener("abort", abort, { once: true });
      activeRecorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      activeRecorder.onerror = () => fail(new Error("The video encoder failed. Try the offline story download."));
      activeRecorder.onstop = () => {
        if (settled) return;
        settled = true;
        if (!chunks.length) { reject(new Error("The browser produced an empty recording.")); return; }
        onProgress?.(1);
        resolve(new Blob(chunks, { type: mimeType }));
      };
      const tick = (now: number) => {
        if (settled || activeRecorder.state !== "recording") return;
        started ??= now;
        const frame = Math.min(renderer.totalFrames - 1, Math.floor((now - started) / 1000 * FPS));
        try {
          renderer.drawFrameAt(ctx, frame);
          onProgress?.(frame / renderer.totalFrames);
          if (frame >= renderer.totalFrames - 1) activeRecorder.stop();
          else animation = requestAnimationFrame(tick);
        } catch (error) { fail(error); }
      };
      activeRecorder.start(1000);
      animation = requestAnimationFrame(tick);
    });
    return { blob, filename: exportFilename(script, mimeType.startsWith("video/mp4") ? "mp4" : "webm") };
  } finally {
    cancelAnimationFrame(animation);
    if (abort) signal?.removeEventListener("abort", abort);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    renderer.dispose();
  }
}
