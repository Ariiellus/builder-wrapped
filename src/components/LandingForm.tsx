"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { StoryScript, WrappedApiResponse, WrappedRequest } from "@/lib/types";
import { validateStoryScript } from "@/lib/validate";
import { LoadingExperience } from "./LoadingExperience";
import { MAX_USERNAMES, readUsernameChips, UsernameChips } from "./UsernameChips";

type Language = "es" | "en";
type LandingFormProps = {
  hasShareError?: boolean;
  onComplete?: (response: WrappedApiResponse, request: WrappedRequest) => void;
  onDemo?: (language: Language) => void;
  onImport?: (script: StoryScript) => void;
  authSlot?: ReactNode | ((language: Language) => ReactNode);
};
type Failure = { kind: "error" | "rate-limit"; message: string; retryAt?: number };
const CURRENT_YEAR = new Date().getFullYear();
const VALID_USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

function GitHubMark({ className = "size-5" }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M12 .8a11.3 11.3 0 0 0-3.57 22c.56.1.77-.24.77-.54v-2.1c-3.14.68-3.8-1.33-3.8-1.33-.52-1.3-1.26-1.65-1.26-1.65-1.03-.7.08-.69.08-.69 1.14.08 1.74 1.17 1.74 1.17 1.01 1.73 2.65 1.23 3.3.94.1-.73.4-1.23.71-1.51-2.5-.29-5.14-1.26-5.14-5.59 0-1.24.44-2.25 1.17-3.04-.12-.29-.51-1.44.11-3 0 0 .95-.31 3.1 1.16a10.8 10.8 0 0 1 5.64 0c2.15-1.47 3.1-1.16 3.1-1.16.62 1.56.23 2.71.11 3 .73.79 1.17 1.8 1.17 3.04 0 4.34-2.64 5.3-5.16 5.58.4.35.76 1.04.76 2.1v3.08c0 .3.2.65.78.54A11.3 11.3 0 0 0 12 .8Z" /></svg>;
}

function Arrow({ className = "size-5" }: { className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 12h15M13 5l7 7-7 7" /></svg>;
}

function PreviewCard({ es, year = CURRENT_YEAR }: { es: boolean; year?: number }) {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[440px] px-7 pb-10 pt-6 sm:px-8 lg:py-12">
      <div className="absolute right-2 top-1 size-24 rounded-full border border-[#15151a]/20 lg:right-0 lg:top-3" />
      <span className="absolute right-3 top-8 text-5xl text-[#5a2bde] lg:right-1 lg:top-10">✳</span>
      <div className="absolute inset-x-10 bottom-14 top-9 rotate-[7deg] rounded-[22px] bg-[#cabaff]" />
      <div className="relative -rotate-[4deg] overflow-hidden rounded-[22px] border border-[#15151a] bg-[#d4fc51] p-7 shadow-[8px_10px_0_0_#15151a] sm:p-8">
        <div className="flex items-start justify-between gap-4"><span className="text-[11px] font-bold uppercase leading-tight tracking-[0.12em]">Builder<br />Wrapped</span><span className="rounded-full border border-[#15151a]/50 px-2 py-1 text-[10px] font-semibold">{es ? "VISTA PREVIA · DEMO" : "PREVIEW · DEMO"}</span></div>
        <p className="mt-9 text-[clamp(4.5rem,10vw,6.8rem)] font-black leading-[0.85] tracking-[-0.09em]">{year}<span className="text-[#5a2bde]">.</span></p>
        <p className="mt-5 max-w-56 text-3xl font-extrabold leading-[1.04] tracking-tight">{es ? "Menos ideas. Más realidad." : "Less someday. More shipped."}</p>
        <div className="my-7 flex h-24 items-end gap-2">
          {[23, 40, 30, 62, 47, 69, 42, 79, 60, 92, 74, 100].map((height, index) => <div key={index} className={`flex-1 rounded-t-sm ${index === 11 ? "bg-[#5a2bde]" : "bg-[#15151a]"}`} style={{ height: `${height}%` }} />)}
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-[#15151a]/30 pt-5"><div><p className="text-4xl font-extrabold tracking-tight">12</p><p className="mt-1 text-xs">{es ? "proyectos, mil aprendizajes" : "projects, a thousand lessons"}</p></div><div><p className="text-4xl font-extrabold tracking-tight">365</p><p className="mt-1 text-xs">{es ? "días para intentarlo" : "days to give it a go"}</p></div></div>
        <div className="mt-6 flex items-center gap-2 text-xs font-medium"><GitHubMark className="size-4" /> @builder</div>
      </div>
      <div className="absolute -left-1 bottom-5 rotate-[-9deg] rounded-lg border border-[#15151a] bg-[#f6f5ef] px-4 py-3 text-xs font-bold shadow-[3px_3px_0_0_#15151a] sm:-left-2">{es ? "No fue solo código." : "It wasn’t just code."} <span className="ml-2 text-[#5a2bde]">↗</span></div>
    </div>
  );
}

function Detail({ number, title, children }: { number: string; title: string; children: ReactNode }) {
  return <div className="flex gap-4"><span className="pt-0.5 text-xs font-semibold text-[#827d8b]">{number}</span><div><h3 className="text-sm font-bold">{title}</h3><p className="mt-1.5 max-w-64 text-xs leading-relaxed text-[#716c7b]">{children}</p></div></div>;
}

export function LandingForm({ hasShareError, onComplete, onDemo, onImport, authSlot }: LandingFormProps) {
  const [usernames, setUsernames] = useState<string[]>([]);
  const [year, setYear] = useState<number | undefined>(CURRENT_YEAR);
  const [language, setLanguage] = useState<Language>("es");
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [inputError, setInputError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [importError, setImportError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLSelectElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const es = language === "es";
  const yearError = es ? `Elige un año entre 2008 y ${CURRENT_YEAR}.` : `Choose a year between 2008 and ${CURRENT_YEAR}.`;
  const isTeam = usernames.length > 1;

  useEffect(() => {
    function readQuery() {
      const query = new URLSearchParams(window.location.search);
      const names = readUsernameChips(query.get("users") || "");
      const selectedLanguage = query.get("lang") === "en" ? "en" : "es";
      setUsernames(names);
      const selectedYear = query.get("year")?.trim();
      const parsedYear = selectedYear === undefined ? CURRENT_YEAR : /^\d{4}$/.test(selectedYear) ? Number(selectedYear) : NaN;
      setInputError(names.some((name) => !VALID_USERNAME.test(name))
        ? (selectedLanguage === "es" ? "Revisa cada usuario de GitHub antes de continuar." : "Check each GitHub username before continuing.")
        : "");
      setYear(parsedYear >= 2008 && parsedYear <= CURRENT_YEAR ? parsedYear : undefined);
      setLanguage(selectedLanguage);
      setReady(true);
    }
    readQuery();
    window.addEventListener("popstate", readQuery);
    return () => { window.removeEventListener("popstate", readQuery); controllerRef.current?.abort(); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = language;
    const url = new URL(window.location.href);
    if (usernames.length) url.searchParams.set("users", usernames.join(","));
    else url.searchParams.delete("users");
    if (year !== undefined) url.searchParams.set("year", String(year));
    url.searchParams.set("lang", language);
    window.history.replaceState(window.history.state, "", url);
  }, [usernames, year, language, ready]);

  useEffect(() => {
    if (!failure?.retryAt) { setRemaining(0); return; }
    const retryAt = failure.retryAt;
    const update = () => setRemaining(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [failure]);

  useEffect(() => { if (failure) errorRef.current?.focus(); }, [failure]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controllerRef.current || (failure?.retryAt ?? 0) > Date.now()) return;
    const draft = inputRef.current?.value.trim() || "";
    const names = [...usernames];
    for (const token of draft.split(/[\s,;]+/).filter(Boolean).map((name) => name.replace(/^@/, ""))) {
      if (!VALID_USERNAME.test(token)) { setInputError(es ? "Revisa el username antes de continuar." : "Check the username before continuing."); inputRef.current?.focus(); return; }
      if (!names.some((name) => name.toLowerCase() === token.toLowerCase())) names.push(token);
    }
    if (names.some((name) => !VALID_USERNAME.test(name))) { setInputError(es ? "Quita los usuarios no válidos y vuelve a intentarlo." : "Remove invalid usernames and try again."); inputRef.current?.focus(); return; }
    if (!names.length || names.length > MAX_USERNAMES) { setInputError(es ? "Añade entre 1 y 5 usernames de GitHub." : "Add between 1 and 5 GitHub usernames."); inputRef.current?.focus(); return; }
    if (year === undefined) { yearRef.current?.focus(); return; }
    setUsernames(names);
    setInputError("");
    setFailure(null);
    setPending(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
    const request: WrappedRequest = { usernames: names, year, language };
    try {
      const response = await fetch("/api/wrapped", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal: controller.signal });
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok && body?.code === "UPSTREAM_ERROR" && typeof body.error === "string") {
        setFailure({ kind: "error", message: body.error });
        return;
      }
      if (!response.ok) {
        if (response.status === 422 && body?.code === "ORGANIZATION" && typeof body.error === "string") {
          setFailure({ kind: "error", message: body.error });
          return;
        }
        if (response.status === 429) {
          const retry = response.headers.get("Retry-After");
          const seconds = retry ? Number(retry) : NaN;
          const parsedDate = retry ? Date.parse(retry) : NaN;
          const retryAt = Number.isFinite(seconds) ? Date.now() + Math.max(1, seconds) * 1000 : Number.isFinite(parsedDate) ? Math.max(Date.now() + 1000, parsedDate) : Date.now() + 60000;
          setFailure({ kind: "rate-limit", message: es ? "GitHub necesita una pausa. Conservamos tus usernames para que no empieces de nuevo." : "GitHub needs a breather. Your usernames are safe, so you won’t need to start over.", retryAt });
        } else if (response.status === 400 && body?.code === "INVALID_REQUEST" && typeof body.error === "string") {
          setFailure({ kind: "error", message: body.error });
        } else {
          setFailure({ kind: "error", message: response.status === 401 ? (es ? "La conexión con GitHub ya no es válida. Desconecta y vuelve a conectar GitHub, o continúa con datos públicos." : "Your GitHub connection is no longer valid. Disconnect and reconnect GitHub, or continue with public data.") : response.status === 404 ? (es ? "No encontramos uno de esos perfiles. Revisa los usernames y vuelve a intentarlo." : "We couldn’t find one of those profiles. Check the usernames and try again.") : response.status === 422 ? (es ? "No hay suficiente actividad pública para este año. Prueba otro año o username." : "There isn’t enough public activity for this year. Try another year or username.") : (es ? "No pudimos completar tu Wrapped. Revisa tu conexión y vuelve a intentarlo." : "We couldn’t finish your Wrapped. Check your connection and try again.") });
        }
        return;
      }
      if (!body || !body.script || !body.evidence || !Array.isArray(body.warnings)) throw new Error("Invalid response");
      const wrapped = body as WrappedApiResponse;
      onComplete?.(wrapped, { ...request, usernames: wrapped.evidence.users.map((user) => user.login) });
    } catch {
      if (controller.signal.aborted && !timedOut) return;
      setFailure({ kind: "error", message: timedOut ? (es ? "Está tardando más de lo esperado. Tus datos siguen aquí; inténtalo de nuevo." : "This is taking longer than expected. Your inputs are safe; please try again.") : (es ? "No pudimos conectar. Revisa tu conexión y vuelve a intentarlo." : "We couldn’t connect. Check your connection and try again.") });
    } finally {
      clearTimeout(timeout);
      if (controllerRef.current === controller) { controllerRef.current = null; setPending(false); }
    }
  }

  function cancel() { controllerRef.current?.abort(); controllerRef.current = null; setPending(false); }

  async function importScript(file: File | undefined) {
    if (!file) return;
    setImportError("");
    if (file.size > 1024 * 1024) { setImportError(es ? "El guion debe pesar menos de 1 MB." : "The script must be smaller than 1 MB."); return; }
    try {
      const script: unknown = JSON.parse(await file.text());
      const validation = validateStoryScript(script);
      if (!validation.ok) { setImportError(es ? "Este JSON no es un guion válido de Builder Wrapped. Revisa la estructura con la skill." : "This JSON isn’t a valid Builder Wrapped script. Check its structure with the skill."); return; }
      onImport?.(script as StoryScript);
    } catch { setImportError(es ? "No pudimos leer el JSON. Elige un guion.json válido." : "We couldn’t read that JSON. Choose a valid guion.json file."); }
  }

  return (
    <div className="min-h-screen bg-[#f6f5ef] text-[#15151a] selection:bg-[#d4fc51]">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-6 sm:px-10 sm:py-8">
        <a href="/" aria-label="Builder Wrapped" className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5a2bde]"><span className="flex size-9 items-center justify-center rounded-[10px] bg-[#15151a] text-2xl leading-none text-[#d4fc51]">✳</span><span className="text-lg font-extrabold tracking-tight">builder<span className="font-medium">wrapped</span><span className="text-[#5a2bde]">.</span></span></a>
        <a href="https://github.com/ArturVargas/BuilderWrapped" target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-md text-xs font-medium text-[#625f6a] hover:text-[#5a2bde] focus-visible:outline-2 focus-visible:outline-[#5a2bde]"><GitHubMark className="size-4" /><span className="hidden sm:inline">{es ? "Inspirado en Builder Wrapped" : "Inspired by Builder Wrapped"}</span><span aria-hidden="true">↗</span><span className="sr-only">GitHub</span></a>
      </header>

      <main id="main" className="mx-auto max-w-[1160px] px-5 pb-12 pt-8 sm:px-10 sm:pt-14 lg:pt-12">
        {hasShareError && <p role="alert" className="mb-6 rounded-xl border border-[#e6b9c1] bg-[#fbebee] p-4 text-sm">{es ? "No pudimos abrir este enlace. Comprueba que esté completo e inténtalo con un navegador actualizado." : "We couldn’t open this story link. Check that the link is complete and try an up-to-date browser."}</p>}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
          <section aria-labelledby="landing-title" className="min-w-0">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#d9d6df] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em]"><span className="size-1.5 rounded-full bg-[#5a2bde]" />{es ? "HECHO POR TI. CONTADO POR TUS REPOS." : "BUILT BY YOU. TOLD BY YOUR REPOS."}</div>
            <h1 id="landing-title" className="text-[clamp(3.2rem,7vw,5.6rem)] font-extrabold leading-[0.97] tracking-[-0.065em]">{es ? "Tu año." : "Your year."}<br /><span className="text-[#5a2bde]">{es ? "Hecho código." : "In code."}</span></h1>
            <p className="mb-8 mt-6 max-w-[420px] text-base leading-relaxed text-[#716c7b]">{es ? "Las ideas que lanzaste. Lo que aprendiste. Todo lo que construiste, en una historia que merece compartirse." : "The ideas you shipped. The things you learned. Everything you built, in a story worth sharing."}</p>

            {pending ? <LoadingExperience language={language} usernames={usernames} onCancel={cancel} /> : (
              <form onSubmit={submit} noValidate aria-label={es ? "Crea tu Wrapped" : "Create your Wrapped"}>
                <UsernameChips ref={inputRef} usernames={usernames} onChange={(names) => { setUsernames(names); setInputError(""); if (failure?.kind !== "rate-limit") setFailure(null); }} language={language} error={inputError} />
                {authSlot && <div className="mt-4 rounded-xl border border-[#dedbe5] bg-white/40 px-4 py-3">
                  <p className="mb-3 text-xs leading-relaxed text-[#716c7b]">{es ? "El Wrapped público no ve tu trabajo en repos privados. Conecta GitHub y añade tu username para incluir tus commits privados. Los demás usernames siguen usando solo datos públicos." : "Public Wrapped misses your work in private repos. Connect GitHub and add your username to include your private commits. Other usernames still use public data only."}</p>
                  {typeof authSlot === "function" ? authSlot(language) : authSlot}
                </div>}
                {onImport && <details className="mt-4 rounded-xl border border-[#dedbe5] bg-white/40 px-4 py-3">
                  <summary className="cursor-pointer rounded-sm text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[#5a2bde]">{es ? "¿Ya usaste la skill? Importa tu guion.json" : "Used the skill already? Import your guion.json"}</summary>
                  <div className="mt-4"><label htmlFor="wrapped-import" className="sr-only">{es ? "Archivo guion.json" : "guion.json file"}</label><p className="mb-3 text-xs leading-relaxed text-[#716c7b]">{es ? "Abre la historia creada en Claude Code o Codex. El archivo se procesa en este navegador, sin subirlo." : "Open the story you made in Claude Code or Codex. The file stays in this browser and isn’t uploaded."}</p><input id="wrapped-import" type="file" accept=".json,application/json" onChange={(event) => { void importScript(event.target.files?.[0]); event.target.value = ""; }} className="block w-full min-w-0 text-xs text-[#716c7b] file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[#eee8ff] file:px-3 file:py-2.5 file:text-xs file:font-bold file:text-[#4820b0] focus-visible:outline-2 focus-visible:outline-[#5a2bde]" />{importError && <p role="alert" className="mt-2 text-xs text-[#a71f39]">{importError}</p>}</div>
                </details>}
                <div className="mt-5 flex flex-wrap items-end gap-4">
                  <div className="flex-1"><label className="block text-xs font-bold" htmlFor="wrapped-year">{es ? "El año" : "The year"}</label><select ref={yearRef} id="wrapped-year" value={year ?? ""} aria-invalid={year === undefined} aria-describedby={year === undefined ? "wrapped-year-error" : undefined} onChange={(event) => setYear(Number(event.target.value))} className="mt-2 block h-11 w-full min-w-28 rounded-lg border border-[#d6d4d9] bg-transparent px-3 text-sm font-medium outline-none focus:border-[#5a2bde] focus:ring-4 focus:ring-[#cabaff]/50">{year === undefined && <option value="" disabled>{es ? "Elige un año" : "Choose a year"}</option>}{Array.from({ length: CURRENT_YEAR - 2007 }, (_, index) => CURRENT_YEAR - index).map((value) => <option key={value} value={value}>{value}</option>)}</select>{year === undefined && <p id="wrapped-year-error" role="alert" className="mt-2 text-xs text-[#a71f39]">{yearError}</p>}</div>
                  <fieldset className="flex-1"><legend className="mb-2 text-xs font-bold">{es ? "Tu historia en" : "Your story in"}</legend><div className="flex h-11 rounded-lg border border-[#d6d4d9] p-1">{(["es", "en"] as const).map((value) => <button key={value} type="button" onClick={() => { setLanguage(value); setInputError(""); }} aria-pressed={language === value} className={`flex-1 rounded-md px-4 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#5a2bde] ${language === value ? "bg-[#15151a] text-[#f6f5ef]" : "text-[#716c7b] hover:bg-[#e9e5f0]"}`}>{value.toUpperCase()}</button>)}</div></fieldset>
                </div>
                {failure && <div ref={errorRef} tabIndex={-1} role="alert" className={`mt-5 rounded-xl border p-4 outline-none focus-visible:ring-2 focus-visible:ring-[#5a2bde] ${failure.kind === "rate-limit" ? "border-[#d5c78c] bg-[#faf1cd]" : "border-[#e6b9c1] bg-[#fbebee]"}`}><h2 className="text-sm font-bold">{failure.kind === "rate-limit" ? (es ? "Una pequeña pausa" : "A short pause") : (es ? "Algo no salió como esperábamos" : "That didn’t go as planned")}</h2><p className="mt-1.5 text-xs leading-relaxed">{failure.message}</p>{failure.kind === "rate-limit" && <p className="mt-2 text-xs font-semibold" role="status">{remaining > 0 ? (es ? `Puedes reintentar en ${remaining} s.` : `You can retry in ${remaining}s.`) : (es ? "Ya puedes volver a intentarlo." : "You can try again now.")}</p>}</div>}
                <button type="submit" disabled={!ready || remaining > 0} className="mt-6 flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-[#15151a] px-5 text-sm font-bold text-[#f6f5ef] transition hover:bg-[#5a2bde] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5a2bde] disabled:cursor-not-allowed disabled:opacity-50"><span>{failure ? (es ? "Volver a intentarlo" : "Try again") : isTeam ? (es ? "Crear Wrapped del equipo" : "Create team Wrapped") : (es ? "Crear mi Wrapped" : "Create my Wrapped")}</span><Arrow /></button>
                <div className="mt-4 flex items-center justify-center gap-1.5 text-center text-[11px] text-[#716c7b]"><svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none" stroke="currentColor"><rect x="3.5" y="7" width="9" height="7" rx="1.5" /><path d="M5.5 7V4.5a2.5 2.5 0 0 1 5 0V7" /></svg>{es ? "Repos públicos por defecto. Nunca pedimos tu contraseña." : "Public repos by default. We never ask for your password."}</div>
              </form>
            )}
            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-[#716c7b]"><span>{es ? "¿Primero un vistazo?" : "Want a sneak peek?"}</span><button type="button" disabled={pending || !onDemo} onClick={() => onDemo?.(language)} className="inline-flex min-h-9 items-center gap-1 rounded-md font-bold text-[#5a2bde] underline decoration-[#cabaff] underline-offset-4 hover:decoration-[#5a2bde] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5a2bde] disabled:opacity-40">{es ? "Explora la demo" : "Explore the demo"}<Arrow className="size-3.5" /></button></div>
          </section>

          <aside className="relative pb-3 lg:pl-2"><PreviewCard es={es} year={year} /><p className="mx-auto max-w-64 text-center text-[11px] leading-relaxed text-[#827d8b]">{es ? "Una pequeña muestra. Los números de esta tarjeta son ilustrativos." : "A little preview. Numbers on this card are illustrative."}</p></aside>
        </div>

        <section aria-label={es ? "Cómo funciona" : "How it works"} className="mt-16 grid gap-7 border-t border-[#dcd9df] pt-8 sm:grid-cols-3 lg:mt-20">
          <Detail number="01" title={es ? "Tu username es todo" : "Just your username"}>{es ? "Conectamos los puntos de tu actividad pública en GitHub." : "We connect the dots across your public GitHub activity."}</Detail>
          <Detail number="02" title={es ? "Una historia, no un ranking" : "A story, not a leaderboard"}>{es ? "Proyectos, lenguajes y aprendizajes. Sin inventar horas ni impacto." : "Projects, languages, and lessons. No invented hours or impact."}</Detail>
          <Detail number="03" title={es ? "Hecho para compartir" : "Made to share"}>{es ? "Recorre tu año y llévate una tarjeta para compartirlo." : "Explore your year and take a card to share it."}</Detail>
        </section>
      </main>
      <footer className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 border-t border-[#dcd9df] px-5 py-6 text-[10px] text-[#827d8b] sm:px-10"><p>Builder Wrapped · {es ? "Para quienes hacen." : "For people who build."}</p><p>{es ? "Tu código cuenta una historia." : "Your code tells a story."} <span className="text-[#5a2bde]">{es ? "Vamos a contarla." : "Let’s tell it."}</span></p></footer>
    </div>
  );
}
