import { NextResponse } from "next/server";
import { authHeaders, clearGitHubSession, clearOAuthState, isSameOrigin } from "@/lib/github-auth";

export function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "invalidOrigin" }, { status: 403, headers: authHeaders });
  }
  const response = new NextResponse(null, { status: 204, headers: authHeaders });
  clearGitHubSession(response);
  clearOAuthState(response);
  return response;
}
