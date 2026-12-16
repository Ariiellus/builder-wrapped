"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { StoryScript } from "@/lib/types";
import { createShareUrl, downloadBlob, exportCard, exportFilename, exportStoryHtml, exportVideo, videoDurationLabel, videoExportSupported } from "@/lib/export";

export interface ExportBarProps {
  script: StoryScript;
  chapterIndex?: number;
  onEdit?: () => void;
  onExportingChange?: (exporting: boolean) => void;
}

export function ExportBar({ script, onEdit, onExportingChange }: ExportBarProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [canRecord, setCanRecord] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const en = script.language === "en";
  const privateStory = Boolean(script.containsPrivateActivity);
  const duration = useMemo(() => videoDurationLabel(script), [script]);
  useEffect(() => { setCanRecord(videoExportSupported()); return () => abort.current?.abort(); }, []);
  useEffect(() => { setMessage(""); setShareUrl(""); }, [script]);

  async function run(kind: "card" | "html" | "video" | "share") {
    if (busy || (kind === "share" && privateStory)) return;
    setBusy(kind); setMessage(""); setShareUrl(""); setProgress(0);
    if (kind === "video") onExportingChange?.(true);
    try {
      if (kind === "card") downloadBlob(await exportCard(script), exportFilename(script, "card"));
      if (kind === "html") downloadBlob(await exportStoryHtml(script), exportFilename(script, "story"));
      if (kind === "video") {
        abort.current = new AbortController();
        const result = await exportVideo(script, { signal: abort.current.signal, onProgress: setProgress });
        downloadBlob(result.blob, result.filename);
      }
      if (kind === "share") {
        const url = createShareUrl(script);
        try {
          if (!navigator.clipboard) throw new Error("Clipboard unavailable");
          if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
            await navigator.clipboard.write([new ClipboardItem({ "text/plain": url.then((text) => new Blob([text], { type: "text/plain" })) })]);
          } else {
            await navigator.clipboard.writeText(await url);
          }
        } catch {
          setShareUrl(await url);
          setMessage(en ? "Copy the link below to share your story." : "Copia el enlace de abajo para compartir tu historia.");
          return;
        }
      }
      setMessage(kind === "share" ? (en ? "Story link copied." : "Enlace copiado.") : (en ? "Your download is ready." : "Tu descarga está lista."));
    } catch (error) {
      setMessage(error instanceof DOMException && error.name === "AbortError" ? (en ? "Video export cancelled." : "Exportación cancelada.") : error instanceof Error ? error.message : "Export failed.");
    } finally {
      setBusy(null); abort.current = null;
      if (kind === "video") onExportingChange?.(false);
    }
  }

  const labels = {
    card: en ? "Download card" : "Descargar tarjeta",
    html: en ? "Offline story" : "Historia sin conexión",
    video: en ? "Export video" : "Exportar video",
    share: en ? "Copy story link" : "Copiar enlace",
  };
  return (
    <div className="space-y-3 text-[#f6f5ef]" aria-label={en ? "Export your story" : "Exporta tu historia"}>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {(["card", "html", "video", "share"] as const).map((kind) => <button key={kind} type="button" disabled={!!busy || (kind === "video" && !canRecord) || (kind === "share" && privateStory)} onClick={() => void run(kind)} className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border px-5 py-3 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d4fc51] disabled:opacity-45 ${kind === "share" ? "border-[#d4fc51] bg-[#d4fc51] text-[#171522]" : "border-white/20 hover:border-[#d4fc51] hover:bg-white/5"}`}><span>{busy === kind ? kind === "video" ? `${en ? "Recording" : "Grabando"} ${Math.round(progress * 100)}%` : (en ? "Preparing…" : "Preparando…") : labels[kind]}</span><span className="text-xs font-normal opacity-55">{({ card: "PNG ↗", html: "HTML ↗", video: `9:16 · ${duration} ↗`, share: "↗" })[kind]}</span></button>)}
      </div>
      {!canRecord && <p className="text-xs text-white/55">{en ? "For video export, use Chrome or a browser with canvas recording." : "Para exportar video, usa Chrome u otro navegador con grabación de canvas."}</p>}
      {canRecord && busy !== "video" && <p className="text-xs text-white/60">{en ? `Video export takes about ${duration}. Keep this tab visible while it records.` : `Exportar el video tarda unos ${duration}. Mantén esta pestaña visible durante la grabación.`}</p>}
      {busy === "video" && <div className="space-y-2 rounded-xl bg-white/5 p-3"><progress value={progress} max={1} className="w-full accent-[#d4fc51]" aria-label={en ? "Video export progress" : "Progreso de exportación"}/><p className="text-xs text-white/70">{en ? "Keep this tab visible. Video records in real time, without audio." : "Mantén esta pestaña visible. El video se graba en tiempo real, sin audio."}</p><button type="button" onClick={() => abort.current?.abort()} className="min-h-11 text-sm underline">{en ? "Cancel export" : "Cancelar exportación"}</button></div>}
      {onEdit && <button type="button" disabled={!!busy} onClick={onEdit} className="min-h-11 w-full rounded-xl text-sm text-[#cabaff] underline underline-offset-4 disabled:opacity-45">{en ? "Tweak the words" : "Editar los textos"}</button>}
      <p role="status" className="min-h-5 text-sm text-[#d4fc51]">{message}</p>
      {!privateStory && shareUrl && <textarea readOnly rows={3} value={shareUrl} aria-label={en ? "Story share link" : "Enlace para compartir"} onFocus={(event) => event.currentTarget.select()} className="w-full rounded-xl border border-white/30 bg-white/10 p-3 text-xs"/>}
      <p className="text-xs leading-relaxed text-white/60">{privateStory
        ? (en ? "This story includes private GitHub data. Downloads keep that data. To share a link, disconnect GitHub and generate a public story." : "Esta historia incluye datos privados de GitHub. Las descargas conservan esos datos. Para compartir un enlace, desconecta GitHub y genera una historia pública.")
        : (en ? "Downloads are created on your device. The share link includes this story’s text and stats." : "Las descargas se crean en tu dispositivo. El enlace incluye los textos y las cifras de esta historia.")}</p>
    </div>
  );
}

export default ExportBar;
