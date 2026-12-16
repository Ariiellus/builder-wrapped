import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const SESSION_COOKIE = "bw_gh";
const STATE_COOKIE = "bw_gh_state";
const SESSION_AGE = 30 * 24 * 60 * 60;
const STATE_AGE = 10 * 60;
const RETURN_ORIGIN = "https://builder-wrapped.invalid";

type GitHubSession = { token: string; login: string; method: "oauth" | "pat" };
type OAuthState = { state: string; verifier: string; returnTo: string };

export const authHeaders = { "Cache-Control": "private, no-store" };

export function getOAuthConfig() {
  const { GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, AUTH_SECRET } = process.env;
  return GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET && AUTH_SECRET
    ? { clientId: GITHUB_CLIENT_ID, clientSecret: GITHUB_CLIENT_SECRET }
    : null;
}

export function isTokenConfigured(): boolean {
  return Boolean(process.env.AUTH_SECRET);
}

function seal(name: string, data: object, age: number): string {
  const iv = randomBytes(12);
  const key = createHash("sha256").update(process.env.AUTH_SECRET!).digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(name));
  const payload = JSON.stringify({ ...data, expiresAt: Date.now() + age * 1000 });
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function open<T>(request: Request, name: string): T | null {
  const secret = process.env.AUTH_SECRET;
  const cookie = request.headers.get("cookie")?.split(";")
    .map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!secret || !cookie) return null;
  const encoded = cookie.slice(name.length + 1);

  try {
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
    const sealed = Buffer.from(encoded, "base64url");
    if (sealed.length <= 28 || sealed.toString("base64url") !== encoded) return null;
    const key = createHash("sha256").update(secret).digest();
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(sealed.subarray(12, 28));
    const payload = JSON.parse(Buffer.concat([
      decipher.update(sealed.subarray(28)),
      decipher.final(),
    ]).toString("utf8")) as T & { expiresAt: number };
    return payload.expiresAt > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function cookieOptions(maxAge?: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    ...(maxAge === undefined ? {} : { maxAge }),
  };
}

export async function getGitHubSession(request: Request): Promise<GitHubSession | null> {
  const session = open<GitHubSession>(request, SESSION_COOKIE);
  return session ? { token: session.token, login: session.login, method: session.method } : null;
}

export async function getGitHubTokenFromRequest(request: Request): Promise<string | null> {
  const session = await getGitHubSession(request);
  return session?.token ?? request.headers.get("authorization")?.match(/^Bearer ([!-~]+)$/i)?.[1] ?? null;
}

export function setGitHubSession(response: NextResponse, session: GitHubSession): void {
  response.cookies.set(SESSION_COOKIE, seal(SESSION_COOKIE, session, SESSION_AGE),
    cookieOptions(session.method === "oauth" ? SESSION_AGE : undefined));
}

export function clearGitHubSession(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(0));
}

export function sanitizeReturnTo(value: string | null): string {
  if (!value || value.length > 1024 || !value.startsWith("/") || /[\\\u0000-\u0020\u007f]/.test(value)) return "/";
  try {
    const url = new URL(value, RETURN_ORIGIN);
    if (url.origin !== RETURN_ORIGIN || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

export function getCallbackUrl(request: Request): string {
  return new URL("/api/auth/github/callback", request.url).href;
}

export function createGitHubLogin(request: Request, clientId: string): NextResponse {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const returnTo = sanitizeReturnTo(new URL(request.url).searchParams.get("returnTo"));
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getCallbackUrl(request),
    scope: "read:user repo",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  const response = NextResponse.redirect(url, { headers: authHeaders });
  response.cookies.set(STATE_COOKIE, seal(STATE_COOKIE, { state, verifier, returnTo }, STATE_AGE),
    cookieOptions(STATE_AGE));
  return response;
}

export function verifyOAuthState(request: Request, state: string | null): OAuthState | null {
  const saved = open<OAuthState>(request, STATE_COOKIE);
  if (!saved || !state || !/^[A-Za-z0-9_-]{43}$/.test(state)) return null;
  return timingSafeEqual(Buffer.from(state), Buffer.from(saved.state)) ? saved : null;
}

export function clearOAuthState(response: NextResponse): void {
  response.cookies.set(STATE_COOKIE, "", cookieOptions(0));
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin === null || origin === new URL(request.url).origin;
}

export async function fetchGitHubLogin(token: string): Promise<string | null> {
  const response = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "builder-wrapped",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Could not verify GitHub account");
  const { login } = (await response.json()) as { login?: unknown };
  return typeof login === "string" && login.length > 0 ? login : null;
}
