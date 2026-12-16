"use client";

import { useState } from "react";
import { EXAMPLE_EVIDENCE, EXAMPLE_SCRIPT } from "@/lib/example-script";
import type { WrappedApiResponse, WrappedLanguage, WrappedRequest } from "@/lib/types";

export interface LandingFormProps {
  onComplete: (response: WrappedApiResponse, request: WrappedRequest) => void;
}

/**
 * Landing form & multi-username input UX.
 *
 * Owned by: feat/landing-ui
 */
export function LandingForm({ onComplete }: LandingFormProps) {
  const [input, setInput] = useState("");
  const [year, setYear] = useState(new Date().getFullYear() - 1);
  const [language, setLanguage] = useState<WrappedLanguage>("es");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const usernames = input
      .split(/[\s,]+/)
      .map((u) => u.trim().replace(/^@/, ""))
      .filter(Boolean);
    if (usernames.length === 0) return;

    setLoading(true);
    setError(null);
    const req: WrappedRequest = { usernames, year, language };
    try {
      const res = await fetch("/api/wrapped", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const data = (await res.json()) as WrappedApiResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to generate wrapped");
      onComplete(data, req);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-16">
      <h1 className="font-display text-6xl font-extrabold tracking-tight">
        Builder Wrapped
      </h1>
      <p className="mt-4 text-lg text-[#15151a]/75">
        Ingresa uno o varios usuarios de GitHub para armar su wrapped con repos públicos.
      </p>
      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ariiellus, octocat"
          className="w-full rounded-2xl border-2 border-[#15151a] bg-white px-4 py-3 text-base"
        />
        <div className="flex gap-3">
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-28 rounded-xl border-2 border-[#15151a] bg-white px-3 py-2"
          />
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as WrappedLanguage)}
            className="rounded-xl border-2 border-[#15151a] bg-white px-3 py-2"
          >
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
          <button
            type="submit"
            disabled={loading}
            className="rounded-full border-2 border-[#15151a] bg-[#d4fc51] px-6 py-2 font-display font-extrabold"
          >
            {loading ? "Cargando..." : "Crear Wrapped"}
          </button>
          <button
            type="button"
            onClick={() =>
              onComplete(
                { script: EXAMPLE_SCRIPT, evidence: EXAMPLE_EVIDENCE, warnings: [] },
                { usernames: ["alex-demo"], year: 2025, language },
              )
            }
            className="rounded-full border-2 border-[#15151a] bg-white px-5 py-2 text-sm font-medium"
          >
            Demo
          </button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>
    </div>
  );
}
