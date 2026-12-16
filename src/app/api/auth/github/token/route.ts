import { NextResponse } from "next/server";
import { authHeaders, fetchGitHubLogin, isSameOrigin, isTokenConfigured, setGitHubSession } from "@/lib/github-auth";

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: authHeaders });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail("invalidOrigin", 403);
  if (!isTokenConfigured()) return fail("tokenUnavailable", 503);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return fail("invalidToken", 415);
  }

  const body = await request.json().catch(() => null) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^[A-Za-z0-9_]{1,512}$/.test(token)) return fail("invalidToken", 400);

  try {
    const login = await fetchGitHubLogin(token);
    if (!login) return fail("invalidToken", 401);
    const response = NextResponse.json({ connected: true, login, method: "pat" }, { headers: authHeaders });
    setGitHubSession(response, { token, login, method: "pat" });
    return response;
  } catch {
    return fail("githubUnavailable", 502);
  }
}
