import { NextResponse } from "next/server";
import { authHeaders, getGitHubSession, getOAuthConfig, isTokenConfigured } from "@/lib/github-auth";

export async function GET(request: Request) {
  const session = await getGitHubSession(request);
  return NextResponse.json({
    oauthConfigured: Boolean(getOAuthConfig()),
    tokenConfigured: isTokenConfigured(),
    connected: Boolean(session),
    ...(session ? { login: session.login, method: session.method } : {}),
  }, { headers: authHeaders });
}
