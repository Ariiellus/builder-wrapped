"use client";

import { useEffect, useState } from "react";
import GitHubConnectButton from "@/components/GitHubConnectButton";
import { LandingForm } from "@/components/LandingForm";
import { StoryPlayer } from "@/components/StoryPlayer";
import { EXAMPLE_SCRIPT } from "@/lib/example-script";
import { decodeShareHash } from "@/lib/export";
import type { StoryScript, WrappedApiResponse, WrappedRequest } from "@/lib/types";

export default function HomePage() {
  const [result, setResult] = useState<{
    response: WrappedApiResponse;
    request: WrappedRequest;
  } | null>(null);
  const [script, setScript] = useState<StoryScript | null>(null);
  const [localWarning, setLocalWarning] = useState<string[]>([]);

  useEffect(() => {
    const loadFromHash = () => {
      try {
        const shared = decodeShareHash(window.location.hash);
        if (shared) {
          setResult(null);
          setLocalWarning([]);
          setScript(shared);
        }
      } catch {
        // Invalid hash handled gracefully by staying on landing
      }
    };
    loadFromHash();
    window.addEventListener("hashchange", loadFromHash);
    return () => window.removeEventListener("hashchange", loadFromHash);
  }, []);

  const handleComplete = (
    response: WrappedApiResponse,
    request: WrappedRequest,
  ) => {
    setResult({ response, request });
    setLocalWarning([]);
    setScript(response.script);
  };

  if (script) {
    return (
      <main className="min-h-screen bg-[#171522] text-white">
        <StoryPlayer
          script={script}
          request={result?.request}
          warnings={result?.response.warnings ?? localWarning}
          onScriptChange={setScript}
          onBack={() => {
            const url = new URL(window.location.href);
            if (new URLSearchParams(url.hash.slice(1)).has("story")) {
              url.hash = "";
              window.history.replaceState(window.history.state, "", url);
            }
            setResult(null);
            setScript(null);
            setLocalWarning([]);
          }}
        />
      </main>
    );
  }

  return <LandingForm
    onComplete={handleComplete}
    authSlot={(language) => <GitHubConnectButton language={language} />}
    onImport={(imported) => {
      setResult(null);
      setLocalWarning([imported.language === "es" ? "Guion importado en este navegador. Los datos no se han verificado con GitHub." : "Script imported in this browser. Its data has not been verified with GitHub."]);
      setScript(imported);
    }}
    onDemo={(language) => {
      const demo = structuredClone(EXAMPLE_SCRIPT);
      if (language === "en") {
        demo.language = "en";
        demo.period = "Jan — Dec 2025";
        demo.intro = "3 example projects";
        demo.intro2 = "A year of learning in public";
        demo.groups[0] = { title: ["My three", "projects"], projects: [["Orilla", "A map of accessible beaches"], ["Lumbre", "Recipes to cook together"], ["Pausa", "A distraction-free reading timer"]] };
        demo.scenes = demo.scenes.map((scene) => {
          if (scene.kind === "months") return { ...scene, headline: "June was my best month.", caption: "I worked on three projects.", note: "18 commits in June" };
          if (scene.kind === "rank") return { ...scene, unit: "estimated hours", headline: "My time by project" };
          if (scene.kind === "summary") return { ...scene, title: ["That was", "my year."], rows: [["Projects", "3"], ["Commits", "120"], ["Estimated hours", "140"], ["Ideas to explore", "2"]] };
          return scene;
        });
      }
      setResult(null);
      setLocalWarning([language === "es" ? "DEMO: proyectos y cifras ficticios; las horas son estimaciones de ejemplo, no inferidas de commits." : "DEMO: fictional projects and numbers; hours are example estimates, not inferred from commits."]);
      setScript(demo);
    }}
  />;
}
