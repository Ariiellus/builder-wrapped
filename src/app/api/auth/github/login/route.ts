import { NextResponse } from "next/server";
import { authHeaders, createGitHubLogin, getOAuthConfig } from "@/lib/github-auth";

export function GET(request: Request) {
  const config = getOAuthConfig();
  if (!config) {
    return NextResponse.json({ error: "oauthUnavailable" }, { status: 503, headers: authHeaders });
  }
  return createGitHubLogin(request, config.clientId);
}
