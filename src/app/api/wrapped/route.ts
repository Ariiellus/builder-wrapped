import { NextResponse } from "next/server";
import {
  fetchGitHubEvidence,
  GitHubApiError,
  isGitHubUsername,
  normalizeUsernames,
} from "@/lib/github";
import { authHeaders, getGitHubTokenFromRequest } from "@/lib/github-auth";
import { buildStoryScript } from "@/lib/story-builder";
import { validateStoryScript } from "@/lib/validate";
import type {
  WrappedApiResponse,
  WrappedLanguage,
  WrappedRequest,
} from "@/lib/types";

function parseRequest(input: {
  usernames?: unknown;
  year?: unknown;
  language?: unknown;
}): WrappedRequest | NextResponse {
  const language: WrappedLanguage = input.language === "en" ? "en" : "es";
  const rawUsers = Array.isArray(input.usernames)
    ? input.usernames
    : typeof input.usernames === "string"
      ? input.usernames.split(/[\s,;]+/).filter(Boolean)
      : [];

  const validUsers = rawUsers.filter(isGitHubUsername);
  if (validUsers.length !== rawUsers.length ||
    (input.usernames !== undefined && !Array.isArray(input.usernames) && typeof input.usernames !== "string")) {
    return NextResponse.json({
      error: language === "en"
        ? "Check each GitHub username and try again. Use letters, numbers, or single hyphens."
        : "Revisa cada usuario de GitHub y vuelve a intentarlo. Usa letras, números o guiones simples.",
      code: "INVALID_REQUEST",
    }, { status: 400, headers: authHeaders });
  }

  const currentYear = new Date().getFullYear();
  const year = input.year === undefined
    ? currentYear - 1
    : typeof input.year === "number" || (typeof input.year === "string" && /^\d{4}$/.test(input.year.trim()))
      ? Number(input.year)
      : NaN;
  if (!Number.isInteger(year) || year < 2008 || year > currentYear) {
    return NextResponse.json({
      error: language === "en"
        ? `Choose a year between 2008 and ${currentYear}.`
        : `Elige un año entre 2008 y ${currentYear}.`,
      code: "INVALID_REQUEST",
    }, { status: 400, headers: authHeaders });
  }

  return { usernames: normalizeUsernames(validUsers), year, language };
}

function buildWarnings(
  rateLimited: boolean,
  coverageNote: string | undefined,
  language: WrappedLanguage,
): string[] {
  const warnings: string[] = [];
  if (rateLimited) {
    warnings.push(
      language === "en"
        ? "GitHub API rate limit reached; commit stats may be partial."
        : "Se alcanzó el límite de la API de GitHub; las cifras pueden ser parciales.",
    );
  }
  if (coverageNote) {
    warnings.push(coverageNote);
  }
  return warnings;
}

async function handleWrappedRequest(
  req: WrappedRequest,
  options: { token?: string; includePrivate?: boolean },
): Promise<NextResponse> {
  const hasUserToken = Boolean(options.token);
  if (req.usernames.length === 0 && !hasUserToken) {
    return NextResponse.json(
      { error: "Provide at least one valid GitHub username" },
      { status: 400, headers: authHeaders },
    );
  }

  try {
    const evidence = await fetchGitHubEvidence(req, {
      token: options.token,
      includePrivate: options.includePrivate,
    });

    const effectiveReq: WrappedRequest = {
      ...req,
      usernames: evidence.users.map((u) => u.login),
    };

    const script = buildStoryScript(evidence, effectiveReq);
    const validation = validateStoryScript(script);
    if (!validation.ok) {
      return NextResponse.json(
        {
          error: "Generated script failed validation",
          details: validation.errors,
        },
        { status: 500, headers: authHeaders },
      );
    }

    const warnings = buildWarnings(
      evidence.rateLimited,
      evidence.coverageNote,
      effectiveReq.language,
    );

    const payload: WrappedApiResponse = { script, evidence, warnings };
    return NextResponse.json(payload, { headers: authHeaders });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        {
          status: error.status,
          headers: error.retryAfter ? { ...authHeaders, "Retry-After": error.retryAfter } : authHeaders,
        },
      );
    }
    return NextResponse.json(
      { error: "Failed to build GitHub Wrapped" },
      { status: 500, headers: authHeaders },
    );
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400, headers: authHeaders },
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400, headers: authHeaders },
    );
  }

  const req = parseRequest(body);
  if (req instanceof NextResponse) return req;
  const authToken = (await getGitHubTokenFromRequest(request)) ?? undefined;
  const bodyToken =
    typeof body.githubToken === "string" && body.githubToken.trim().length > 0
      ? body.githubToken.trim()
      : typeof body.token === "string" && body.token.trim().length > 0
        ? body.token.trim()
        : undefined;
  const userToken = authToken ?? bodyToken;
  const includePrivate =
    typeof body.includePrivate === "boolean" ? body.includePrivate : undefined;

  return handleWrappedRequest(req, {
    token: userToken,
    includePrivate,
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const req = parseRequest({
    usernames: searchParams.get("users") ?? "",
    year: searchParams.get("year") ?? undefined,
    language: searchParams.get("lang") ?? undefined,
  });
  if (req instanceof NextResponse) return req;

  const authToken = (await getGitHubTokenFromRequest(request)) ?? undefined;

  if (req.usernames.length === 0 && !authToken) {
    return NextResponse.json(
      { error: "Pass ?users=username1,username2" },
      { status: 400, headers: authHeaders },
    );
  }

  return handleWrappedRequest(req, {
    token: authToken,
  });
}
