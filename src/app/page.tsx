"use client";

import { useState } from "react";
import { LandingForm } from "@/components/LandingForm";
import { StoryPlayer } from "@/components/StoryPlayer";
import type { StoryScript, WrappedApiResponse, WrappedRequest } from "@/lib/types";

export default function HomePage() {
  const [result, setResult] = useState<{
    response: WrappedApiResponse;
    request: WrappedRequest;
  } | null>(null);
  const [script, setScript] = useState<StoryScript | null>(null);

  const handleComplete = (
    response: WrappedApiResponse,
    request: WrappedRequest,
  ) => {
    setResult({ response, request });
    setScript(response.script);
  };

  if (result && script) {
    return (
      <main className="min-h-screen bg-[#171522] text-white">
        <StoryPlayer
          script={script}
          request={result.request}
          warnings={result.response.warnings}
          onScriptChange={setScript}
          onBack={() => {
            setResult(null);
            setScript(null);
          }}
        />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f6f5ef] text-[#15151a]">
      <LandingForm onComplete={handleComplete} />
    </main>
  );
}
