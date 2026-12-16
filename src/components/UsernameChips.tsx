"use client";

import { forwardRef, useId, useState } from "react";

type UsernameChipsProps = {
  usernames: string[];
  onChange: (usernames: string[]) => void;
  language: "es" | "en";
  disabled?: boolean;
  error?: string;
};

export const MAX_USERNAMES = 5;
const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export function readUsernameChips(value: string): string[] {
  const seen = new Set<string>();
  let validCount = 0;
  return value.split(/[\s,;]+/).filter(Boolean).map((name) => name.replace(/^@(?=.)/, "")).filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    if (!USERNAME.test(name)) return true;
    if (validCount >= MAX_USERNAMES) return false;
    validCount += 1;
    return true;
  });
}

export const UsernameChips = forwardRef<HTMLInputElement, UsernameChipsProps>(function UsernameChips(
  { usernames, onChange, language, disabled, error }, ref,
) {
  const [draft, setDraft] = useState("");
  const [validation, setValidation] = useState("");
  const id = useId();
  const es = language === "es";

  function add(value: string) {
    const tokens = value.split(/[\s,;]+/).filter(Boolean).map((name) => name.replace(/^@/, ""));
    if (!tokens.length) return;
    const invalid = tokens.find((name) => !USERNAME.test(name));
    if (invalid) {
      setValidation(es ? `“${invalid}” no es un username válido. Usa letras, números o guiones.` : `“${invalid}” isn't a valid username. Use letters, numbers, or hyphens.`);
      return;
    }
    const unique = [...usernames];
    for (const name of tokens) {
      if (!unique.some((existing) => existing.toLowerCase() === name.toLowerCase())) unique.push(name);
    }
    if (unique.length > MAX_USERNAMES) {
      setValidation(es ? "Puedes añadir hasta 5 usernames." : "You can add up to 5 usernames.");
      return;
    }
    onChange(unique);
    setDraft("");
    setValidation("");
  }

  const message = validation || error;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-2.5 flex items-center justify-between text-sm font-bold">
        <span>{es ? "Tu GitHub username" : "Your GitHub username"}</span>
        <span className="text-xs font-normal text-[#625f6a]">{usernames.filter((name) => USERNAME.test(name)).length}/{MAX_USERNAMES}</span>
      </label>
      <div className={`flex min-h-16 w-full min-w-0 flex-wrap items-center gap-2 rounded-xl border bg-white p-2.5 transition focus-within:ring-4 focus-within:ring-[#cabaff]/50 ${message ? "border-[#b72b45]" : "border-[#d6d4d9] focus-within:border-[#5a2bde]"}`}>
        {usernames.map((username) => (
          <span key={username.toLowerCase()} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-[#eee8ff] py-1.5 pl-2.5 pr-1 text-sm font-semibold text-[#4820b0]">
            <span className="min-w-0 truncate" title={`@${username}`}>@{username}</span>
            <button type="button" disabled={disabled} onClick={() => { onChange(usernames.filter((name) => name !== username)); setValidation(""); }} aria-label={`${es ? "Quitar" : "Remove"} ${username}`} className="flex size-7 shrink-0 items-center justify-center rounded-md text-lg leading-none hover:bg-[#cabaff] focus-visible:outline-2 focus-visible:outline-[#5a2bde] disabled:opacity-40">×</button>
          </span>
        ))}
        <span aria-hidden="true" className="ml-1 text-xl text-[#817d8a]">@</span>
        <input
          ref={ref} id={id} name="username" value={draft} disabled={disabled}
          autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
          placeholder={usernames.length ? (es ? "Añade otro…" : "Add another…") : "octocat"}
          aria-invalid={Boolean(message)} aria-describedby={`${id}-hint${message ? ` ${id}-error` : ""}`}
          className="min-w-24 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-[#95919e] disabled:opacity-50"
          onChange={(event) => { setDraft(event.target.value); setValidation(""); }}
          onBlur={() => add(draft)}
          onPaste={(event) => {
            const value = event.clipboardData.getData("text");
            if (/[\s,;]/.test(value)) {
              event.preventDefault();
              const input = event.currentTarget;
              const candidate = draft.slice(0, input.selectionStart ?? draft.length) + value + draft.slice(input.selectionEnd ?? draft.length);
              setDraft(candidate);
              add(candidate);
            }
          }}
          onKeyDown={(event) => {
            if (["Enter", ",", ";", " "].includes(event.key) && draft.trim()) { event.preventDefault(); add(draft); }
            if (event.key === "Backspace" && !draft && usernames.length) { onChange(usernames.slice(0, -1)); setValidation(""); }
          }}
        />
      </div>
      <p id={`${id}-hint`} className="mt-2.5 text-xs leading-relaxed text-[#716c7b]">{es ? "Enter o coma para añadir. Hasta 5 personas, una historia." : "Enter or comma to add. Up to 5 people, one story."}</p>
      {message && <p id={`${id}-error`} role="alert" className="mt-2 break-words text-sm text-[#a71f39] [overflow-wrap:anywhere]">{message}</p>}
    </div>
  );
});
