import { NextResponse } from "next/server";
import { fetchGitHubEvidence } from "@/lib/github";
import { buildStoryScript } from "@/lib/story-builder";
import { validateStoryScript } from "@/lib/validate";
import type { WrappedApiResponse, WrappedLanguage, WrappedRequest } from "@/lib/types";

function parseRequest(input: {
  usernames?: unknown;
  year?: unknown;
  language?: unknown;
}): WrappedRequest {
  const rawUsers = Array.isArray(input.usernames)
    ? input.usernames
    : typeof input.usernames === "string"
      ? input.usernames.split(/[\s,]+/)
      : [];

  const usernames = Array.from(
    new Set(
      rawUsers
        .map((u) => String(u).trim().replace(/^@/, ""))
        .filter((u) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(u)),
    ),
  ).slice(0, 10);

  const currentYear = new Date().getFullYear();
  const parsedYear = Number(input.year);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 2008 && parsedYear <= currentYear
      ? parsedYear
      : currentYear - 1;

  const language: WrappedLanguage = input.language === "en" ? "en" : "es";

  return { usernames, year, language };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const req = parseRequest(body);
    if (req.usernames.length === 0) {
      return NextResponse.json(
        { error: "Provide at least one valid GitHub username" },
        { status: 400 },
      );
    }

    const evidence = await fetchGitHubEvidence(req);
    const script = buildStoryScript(evidence, req);
    const validation = validateStoryScript(script);
    if (!validation.ok) {
      return NextResponse.json(
        { error: "Generated script failed validation", details: validation.errors },
        { status: 500 },
      );
    }

    const warnings: string[] = [];
    if (evidence.rateLimited) {
      warnings.push(
        req.language === "en"
          ? "GitHub API rate limit reached; commit stats may be partial."
          : "Se alcanzó el límite de la API de GitHub; las cifras pueden ser parciales.",
      );
    }
    if (evidence.coverageNote) {
      warnings.push(evidence.coverageNote);
    }

    const payload: WrappedApiResponse = { script, evidence, warnings };
    return NextResponse.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const req = parseRequest({
    usernames: searchParams.get("users") ?? "",
    year: searchParams.get("year") ?? undefined,
    language: searchParams.get("lang") ?? undefined,
  });
  if (req.usernames.length === 0) {
    return NextResponse.json(
      { error: "Pass ?users=username1,username2" },
      { status: 400 },
    );
  }
  const evidence = await fetchGitHubEvidence(req);
  const script = buildStoryScript(evidence, req);
  const payload: WrappedApiResponse = {
    script,
    evidence,
    warnings: evidence.coverageNote ? [evidence.coverageNote] : [],
  };
  return NextResponse.json(payload);
}
