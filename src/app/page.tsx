"use client";

import { useEffect, useState } from "react";
import GitHubConnectButton from "@/components/GitHubConnectButton";
import { LandingForm } from "@/components/LandingForm";
import { StoryPlayer } from "@/components/StoryPlayer";
import { EXAMPLE_SCRIPT } from "@/lib/example-script";
import { clearShareUrl, decodeShareHash } from "@/lib/export";
import type { StoryScript, WrappedApiResponse, WrappedRequest } from "@/lib/types";

export default function HomePage() {
  const [result, setResult] = useState<{
    response: WrappedApiResponse;
    request: WrappedRequest;
  } | null>(null);
  const [script, setScript] = useState<StoryScript | null>(null);
  const [shareError, setShareError] = useState("");
  const [localWarning, setLocalWarning] = useState<string[]>([]);

  useEffect(() => {
    let revision = 0;
    const loadFromHash = async () => {
      const current = ++revision;
      try {
        const shared = await decodeShareHash(window.location.hash);
        if (current !== revision) return;
        setShareError("");
        if (shared) {
          setResult(null);
          setLocalWarning([]);
          setScript(shared);
        }
      } catch {
        if (current === revision) setShareError("This story link is invalid. / Este enlace no es válido.");
      }
    };
    loadFromHash();
    window.addEventListener("hashchange", loadFromHash);
    return () => {
      revision++;
      window.removeEventListener("hashchange", loadFromHash);
    };
  }, []);

  const handleComplete = (
    response: WrappedApiResponse,
    request: WrappedRequest,
  ) => {
    setResult({
      response,
      request: { ...request, usernames: response.evidence.users.map(({ login }) => login) },
    });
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
          shareError={shareError}
          onScriptChange={setScript}
          onBack={() => {
            const url = clearShareUrl(window.location.href);
            if (url !== window.location.href) window.history.replaceState(window.history.state, "", url);
            setResult(null);
            setScript(null);
            setShareError("");
            setLocalWarning([]);
          }}
        />
      </main>
    );
  }

  return <LandingForm
    hasShareError={Boolean(shareError)}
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
