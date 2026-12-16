"use client";

import { useEffect, useRef, useState } from "react";
import type { StoryScript } from "@/lib/types";
import { validateStoryScript } from "@/lib/validate";

export interface ScriptEditorDrawerProps {
  script: StoryScript;
  open: boolean;
  onClose: () => void;
  onSave: (script: StoryScript) => void;
}

type Path = (string | number)[];
type TextField = { path: Path; label: string; value: string };

function fieldsFor(script: StoryScript): TextField[] {
  const fields: TextField[] = [];
  const add = (path: Path, label: string, value: unknown) => {
    if (typeof value === "string") fields.push({ path, label, value });
  };
  for (const key of ["creator", "period", "intro", "intro2"] as const) {
    add([key], key, script[key]);
  }
  script.groups.forEach((group, index) => {
    group.title.forEach((line, i) => add(["groups", index, "title", i], `${index + 1} · title ${i + 1}`, line));
    group.projects.forEach((project, i) => {
      // Repository names stay intact; only the description is editorial copy.
      add(["groups", index, "projects", i, 1], project[0], project[1]);
    });
  });
  script.scenes.forEach((scene, index) => {
    for (const [key, value] of Object.entries(scene)) {
      if (["headline", "caption", "note", "unit"].includes(key)) {
        add(["scenes", index, key], `${scene.kind} · ${key}`, value);
      }
      if (key === "title" && Array.isArray(value)) {
        value.forEach((line, i) => add(["scenes", index, key, i], `${scene.kind} · title ${i + 1}`, line));
      }
    }
  });
  return fields;
}

function replaceText(value: unknown, path: Path, text: string): unknown {
  if (!path.length) return text;
  const [key, ...rest] = path;
  if (Array.isArray(value)) return value.map((item, i) => i === key ? replaceText(item, rest, text) : item);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, name === key ? replaceText(item, rest, text) : item]));
  }
  return value;
}

export default function ScriptEditorDrawer({ script, open, onClose, onSave }: ScriptEditorDrawerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(script);
  const [error, setError] = useState("");
  const en = script.language === "en";

  useEffect(() => {
    if (open) {
      setDraft(script);
      setError("");
      if (!dialog.current?.open) dialog.current?.showModal();
    } else {
      dialog.current?.close();
    }
  }, [open, script]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="script-editor-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-lg border-0 bg-[#f6f5ef] p-0 text-[#1b182c] shadow-2xl backdrop:bg-black/60"
    >
      <form className="flex h-full flex-col" onSubmit={(event) => {
        event.preventDefault();
        if (!validateStoryScript(draft).ok) {
          setError(en ? "Every field needs text. Your changes are still here; correct the empty text and save again." : "Todos los campos necesitan texto. Tus cambios siguen aquí; corrige el texto vacío y vuelve a guardar.");
          return;
        }
        onSave(draft);
        onClose();
      }}>
        <header className="flex items-start justify-between gap-4 border-b border-black/15 p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#5a2bde]">Make it yours</p>
            <h2 id="script-editor-title" className="mt-2 text-3xl font-bold">{en ? "Tweak the story" : "Dale tu voz"}</h2>
            <p className="mt-2 text-sm opacity-70">{en ? "Edit the words. Your GitHub numbers stay unchanged." : "Cambia las palabras. Tus cifras de GitHub no cambian."}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={en ? "Close editor" : "Cerrar editor"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-black/20 text-2xl">×</button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {fieldsFor(draft).map(({ path, label, value }) => (
            <label key={path.join(".")} className="block text-xs font-bold uppercase tracking-wider">
              {label}
              <textarea
                required
                maxLength={160}
                rows={2}
                value={value}
                onChange={(event) => { setError(""); setDraft((current) => replaceText(current, path, event.target.value) as StoryScript); }}
                className="mt-2 block w-full resize-y rounded-xl border border-black/20 bg-white p-3 text-base font-normal normal-case tracking-normal outline-offset-4 focus:outline-[#5a2bde]"
              />
            </label>
          ))}
        </div>
        {error && <p role="alert" className="px-6 pb-4 text-sm font-semibold text-red-700">{error}</p>}
        <footer className="flex gap-3 border-t border-black/15 p-6">
          <button type="button" onClick={onClose} className="rounded-full border border-black/25 px-5 py-3 font-semibold">{en ? "Cancel" : "Cancelar"}</button>
          <button type="submit" className="flex-1 rounded-full bg-[#5a2bde] px-5 py-3 font-semibold text-white">{en ? "Save changes" : "Guardar cambios"}</button>
        </footer>
      </form>
    </dialog>
  );
}
