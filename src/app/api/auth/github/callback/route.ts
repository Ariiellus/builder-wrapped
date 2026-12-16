import { NextResponse } from "next/server";
import {
  authHeaders,
  clearOAuthState,
  fetchGitHubLogin,
  getCallbackUrl,
  getOAuthConfig,
  setGitHubSession,
  verifyOAuthState,
} from "@/lib/github-auth";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const state = verifyOAuthState(request, searchParams.get("state"));
  const code = searchParams.get("code");
  const config = getOAuthConfig();

  function finish(session?: { token: string; login: string }) {
    const url = new URL(state?.returnTo ?? "/", request.url);
    if (!session) url.searchParams.set("github", "error");
    const response = NextResponse.redirect(url, { headers: authHeaders });
    clearOAuthState(response);
    if (session) setGitHubSession(response, { ...session, method: "oauth" });
    return response;
  }

  if (!state || !code || !config || searchParams.has("error")) return finish();

  try {
    const exchange = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: getCallbackUrl(request),
        code_verifier: state.verifier,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!exchange.ok) return finish();
    const { access_token: token } = (await exchange.json()) as { access_token?: unknown };
    if (typeof token !== "string" || !token) return finish();
    const login = await fetchGitHubLogin(token);
    return login ? finish({ token, login }) : finish();
  } catch {
    return finish();
  }
}
