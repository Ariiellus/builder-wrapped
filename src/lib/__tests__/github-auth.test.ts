import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as callback } from "@/app/api/auth/github/callback/route";
import { GET as login } from "@/app/api/auth/github/login/route";
import { POST as logout } from "@/app/api/auth/github/logout/route";
import { GET as status } from "@/app/api/auth/github/status/route";
import { POST as connectToken } from "@/app/api/auth/github/token/route";
import { getGitHubSession, getGitHubTokenFromRequest, sanitizeReturnTo, setGitHubSession } from "@/lib/github-auth";

const origin = "https://wrapped.example";
const session = { login: "octocat", token: "fake_github_token", method: "oauth" } as const;

function request(path = "/", headers?: HeadersInit) {
  return new Request(new URL(path, origin), { headers });
}

function cookieHeader(response: NextResponse, name: string) {
  return `${name}=${response.cookies.get(name)!.value}`;
}

function tokenRequest(requestOrigin = origin) {
  return new Request(`${origin}/api/auth/github/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify({ token: session.token }),
  });
}

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "fake_test_secret");
  vi.stubEnv("GITHUB_CLIENT_ID", "fake_client_id");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "fake_client_secret");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GitHub session", () => {
  it("round-trips an encrypted cookie and prefers it to an Authorization header", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = NextResponse.json({});
    setGitHubSession(response, session);

    const cookie = response.headers.get("set-cookie");
    expect(cookie).not.toContain(session.token);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=2592000");
    const req = request("/", { cookie: cookieHeader(response, "bw_gh"), authorization: "Bearer other" });
    await expect(getGitHubSession(req)).resolves.toEqual(session);
    await expect(getGitHubTokenFromRequest(req)).resolves.toBe(session.token);
  });

  it("rejects tampering and expires the session even if an old cookie is replayed", async () => {
    vi.useFakeTimers();
    const response = NextResponse.json({});
    setGitHubSession(response, session);
    const sealed = response.cookies.get("bw_gh")!.value;
    const tampered = (sealed[0] === "A" ? "B" : "A") + sealed.slice(1);
    await expect(getGitHubSession(request("/", { cookie: `bw_gh=${tampered}` }))).resolves.toBeNull();
    vi.setSystemTime(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await expect(getGitHubSession(request("/", { cookie: `bw_gh=${sealed}` }))).resolves.toBeNull();
  });

  it("falls back to a Bearer token but not unrelated authorization schemes", async () => {
    await expect(getGitHubTokenFromRequest(request("/", { authorization: "bearer example" }))).resolves.toBe("example");
    await expect(getGitHubTokenFromRequest(request("/", { authorization: "Basic example" }))).resolves.toBeNull();
  });

  it("never exposes the credential in status and clears it on logout", async () => {
    const response = NextResponse.json({});
    setGitHubSession(response, session);
    const req = request("/api/auth/github/status", { cookie: cookieHeader(response, "bw_gh") });
    const result = await status(req);
    expect(result.headers.get("cache-control")).toContain("no-store");
    await expect(result.json()).resolves.toEqual({
      connected: true, login: session.login, method: "oauth", oauthConfigured: true, tokenConfigured: true,
    });
    expect(logout(request("/api/auth/github/logout")).headers.get("set-cookie")).toMatch(/bw_gh=;.*Max-Age=0/);
    expect(logout(request("/api/auth/github/logout", { origin: "https://elsewhere.example" })).status).toBe(403);
  });
});

describe("GitHub OAuth", () => {
  it.each([
    "https://elsewhere.example",
    "//elsewhere.example/",
    "/\\elsewhere.example",
    "/.%2e//elsewhere.example",
    "/\t/elsewhere.example",
  ])("rejects an unsafe return destination %j", (returnTo) => {
    expect(sanitizeReturnTo(returnTo)).toBe("/");
  });

  it("preserves same-origin paths, query strings, and fragments", () => {
    expect(sanitizeReturnTo("/wrapped?year=2025#start")).toBe("/wrapped?year=2025#start");
  });

  it("clears mismatched OAuth state without exchanging the code", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const start = login(request("/api/auth/github/login"));
    const authorize = new URL(start.headers.get("location")!);
    const state = authorize.searchParams.get("state")!;
    const mismatch = (state[0] === "A" ? "B" : "A") + state.slice(1);

    const response = await callback(request(`/api/auth/github/callback?code=abc&state=${mismatch}`, {
      cookie: cookieHeader(start, "bw_gh_state"),
    }));
    expect(response.headers.get("location")).toBe(`${origin}/?github=error`);
    expect(response.headers.get("set-cookie")).toMatch(/bw_gh_state=;.*Max-Age=0/);
    expect(response.cookies.get("bw_gh")).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("exchanges a verified code with PKCE, resolves the login, and redirects to returnTo", async () => {
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: session.token }))
      .mockResolvedValueOnce(Response.json({ login: session.login }));
    vi.stubGlobal("fetch", fetchSpy);
    const start = login(request("/api/auth/github/login?returnTo=%2F%3Fyear%3D2025%23start"));
    const authorize = new URL(start.headers.get("location")!);
    expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("scope")).toBe("read:user repo");
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/github/callback`);
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");

    const state = authorize.searchParams.get("state");
    const response = await callback(request(`/api/auth/github/callback?code=abc&state=${state}`, {
      cookie: cookieHeader(start, "bw_gh_state"),
    }));
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      "https://github.com/login/oauth/access_token", "https://api.github.com/user",
    ]);
    const exchange = fetchSpy.mock.calls[0][1].body as URLSearchParams;
    expect(exchange.get("code")).toBe("abc");
    const challenge = createHash("sha256").update(exchange.get("code_verifier")!).digest("base64url");
    expect(challenge).toBe(authorize.searchParams.get("code_challenge"));
    expect(response.headers.get("location")).toBe(`${origin}/?year=2025#start`);
    const req = request("/", { cookie: cookieHeader(response, "bw_gh") });
    await expect(getGitHubSession(req)).resolves.toEqual(session);
  });
});

describe("personal access token fallback", () => {
  it("works with only AUTH_SECRET and sets a browser-session cookie", async () => {
    vi.stubEnv("GITHUB_CLIENT_ID", undefined);
    vi.stubEnv("GITHUB_CLIENT_SECRET", undefined);
    const result = await status(request("/api/auth/github/status"));
    await expect(result.json()).resolves.toEqual({ connected: false, oauthConfigured: false, tokenConfigured: true });
    expect(login(request("/api/auth/github/login")).status).toBe(503);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ login: session.login })));

    const response = await connectToken(tokenRequest());
    await expect(response.json()).resolves.toEqual({ connected: true, login: session.login, method: "pat" });
    expect(response.headers.get("set-cookie")).not.toMatch(/max-age|expires/i);
    const req = request("/", { cookie: cookieHeader(response, "bw_gh") });
    await expect(getGitHubSession(req)).resolves.toEqual({ ...session, method: "pat" });
  });

  it("leaves public mode available when no secret is configured", async () => {
    vi.stubEnv("AUTH_SECRET", undefined);
    const result = await status(request("/api/auth/github/status"));
    await expect(result.json()).resolves.toEqual({ connected: false, oauthConfigured: false, tokenConfigured: false });
    expect((await connectToken(tokenRequest())).status).toBe(503);
  });

  it("does not start a session for a rejected token or a cross-origin request", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchSpy);
    expect((await connectToken(tokenRequest("https://elsewhere.example"))).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
    const response = await connectToken(tokenRequest());
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
