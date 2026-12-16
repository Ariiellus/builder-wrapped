"use client";

import { useEffect, useState } from "react";

export function LoadingExperience({ language, usernames, onCancel }: { language: "es" | "en"; usernames: string[]; onCancel: () => void }) {
  const [step, setStep] = useState(0);
  const es = language === "es";
  const steps = es
    ? ["Buscando tus repos públicos", "Conectando proyectos y actividad", "Dando forma a tu historia"]
    : ["Finding your public repositories", "Connecting projects and activity", "Shaping your story"];
  useEffect(() => {
    const timer = setInterval(() => setStep((value) => Math.min(value + 1, 2)), 5000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="rounded-2xl border border-[#dedbe5] bg-white p-6 sm:p-8" aria-busy="true">
      <div aria-hidden="true" className="mb-6 flex size-14 items-center justify-center rounded-2xl bg-[#d4fc51] text-3xl text-[#15151a] motion-safe:animate-pulse">✳</div>
      <p className="text-xs font-bold tracking-[0.16em] text-[#5a2bde]">{es ? "CONECTANDO LOS PUNTOS" : "CONNECTING THE DOTS"}</p>
      <h2 className="mt-2 text-2xl font-extrabold tracking-tight">{es ? "Cada repo tiene una historia." : "Every repo has a story."}</h2>
      <p className="mt-2 break-words text-sm text-[#716c7b]">{usernames.map((name) => `@${name}`).join(" + ")}</p>
      <ol className="my-7 space-y-4" aria-label={es ? "Progreso" : "Progress"}>
        {steps.map((label, index) => <li key={label} className={`flex items-center gap-3 text-sm ${index > step ? "text-[#a8a3b1]" : "text-[#302b3c]"}`}><span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs ${index < step ? "bg-[#d4fc51]" : index === step ? "bg-[#5a2bde] text-white" : "bg-[#f0edf5]"}`}>{index < step ? "✓" : index + 1}</span><span aria-current={index === step ? "step" : undefined}>{label}</span></li>)}
      </ol>
      <p role="status" aria-live="polite" className="text-xs leading-relaxed text-[#716c7b]">{steps[step]}. {es ? "Puede tomar un momento. Nada de cifras inventadas." : "This may take a moment. No made-up numbers."}</p>
      <button type="button" onClick={onCancel} className="mt-5 rounded-md text-sm font-semibold underline decoration-[#cabaff] underline-offset-4 hover:text-[#5a2bde] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5a2bde]">{es ? "Cancelar" : "Cancel"}</button>
    </div>
  );
}
