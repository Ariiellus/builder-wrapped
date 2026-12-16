import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearGitHubCache,
  fetchGitHubEvidence,
  GitHubApiError,
  normalizeUsernames,
} from "../github";
import { validateStoryScript } from "../validate";
import { EXAMPLE_EVIDENCE } from "../example-script";
import { createShareUrl, decodeShareHash } from "../export";
import { GET, POST } from "@/app/api/wrapped/route";
import { POST as connectToken } from "@/app/api/auth/github/token/route";
import { POST as logout } from "@/app/api/auth/github/logout/route";

const runtimeCache = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("@vercel/functions", () => ({ getCache: () => runtimeCache }));

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "x-ratelimit-remaining": "4999",
      ...headers,
    },
  });
}

function makeUser(login: string, overrides: Record<string, unknown> = {}) {
  return {
    login,
    name: `${login} Builder`,
    avatar_url: `https://avatars.githubusercontent.com/${login}`,
    bio: `Bio for ${login}`,
    followers: 42,
    public_repos: 10,
    html_url: `https://github.com/${login}`,
    ...overrides,
  };
}

function makeRepo(
  owner: string,
  name: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    full_name: `${owner}/${name}`,
    name,
    owner: { login: owner },
    description: `Repo ${name}`,
    language: "TypeScript",
    stargazers_count: 15,
    forks_count: 3,
    created_at: "2024-03-01T00:00:00Z",
    pushed_at: "2025-11-15T12:00:00Z",
    topics: ["nextjs"],
    fork: false,
    private: false,
    homepage: null,
    html_url: `https://github.com/${owner}/${name}`,
    ...overrides,
  };
}

function makeCommit(
  sha: string,
  date: string,
  authorLogin?: string | null,
) {
  return {
    sha,
    author: authorLogin ? { login: authorLogin } : null,
    committer: authorLogin ? { login: authorLogin } : null,
    commit: {
      author: { date },
      committer: { date },
    },
  };
}

describe("normalizeUsernames", () => {
  it("strips @ prefixes, trims, validates, deduplicates case-insensitively, and caps at 10", () => {
    const input = [
      " @Alice ",
      "alice",
      "bad user",
      "-invalid",
      "bob",
      "u3",
      "u4",
      "u5",
      "u6",
      "u7",
      "u8",
      "u9",
      "u10",
      "u11",
    ];
    expect(normalizeUsernames(input)).toEqual([
      "Alice",
      "bob",
      "u3",
      "u4",
      "u5",
      "u6",
      "u7",
      "u8",
      "u9",
      "u10",
    ]);
  });
});

describe("fetchGitHubEvidence", () => {
  const originalEnvToken = process.env.GITHUB_TOKEN;

  beforeEach(() => {
    clearGitHubCache();
    delete process.env.GITHUB_TOKEN;
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("GITHUB_CLIENT_ID", undefined);
    vi.stubEnv("GITHUB_CLIENT_SECRET", undefined);
    runtimeCache.get.mockReset().mockResolvedValue(null);
    runtimeCache.set.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (originalEnvToken === undefined) {
      delete process.env.GITHUB_TOKEN;
    } else {
      process.env.GITHUB_TOKEN = originalEnvToken;
    }
  });

  it("fetches profile, repos, and monthly/yearly commits for a single user", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/users/alice")) {
        return jsonResponse(makeUser("alice"));
      }
      if (urlStr.includes("/users/alice/repos")) {
        return jsonResponse([
          makeRepo("alice", "alpha", {
            language: "TypeScript",
            stargazers_count: 50,
            pushed_at: "2025-10-10T00:00:00Z",
          }),
          makeRepo("alice", "old-repo", {
            language: "Python",
            created_at: "2022-01-01T00:00:00Z",
            pushed_at: "2023-05-01T00:00:00Z",
          }),
          makeRepo("alice", "empty-repo", {
            language: "Rust",
            pushed_at: "2025-06-01T00:00:00Z",
          }),
          makeRepo("alice", "future-repo", {
            language: "Go",
            created_at: "2026-01-01T00:00:00Z",
            pushed_at: "2026-03-01T00:00:00Z",
          }),
        ]);
      }
      if (urlStr.includes("/repos/alice/alpha/commits")) {
        expect(urlStr).toContain("author=alice");
        return jsonResponse([
          makeCommit("sha-1", "2025-01-10T10:00:00Z", "alice"),
          makeCommit("sha-2", "2025-01-10T18:00:00Z", "alice"),
          makeCommit("sha-3", "2025-06-05T12:00:00Z", "alice"),
        ]);
      }
      if (urlStr.includes("/repos/alice/empty-repo/commits")) {
        return jsonResponse({ message: "Git Repository is empty." }, 409);
      }
      return jsonResponse({ message: "Not Found" }, 404);
    });

    const evidence = await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(evidence.year).toBe(2025);
    expect(evidence.users).toHaveLength(1);
    expect(evidence.users[0].login).toBe("alice");
    expect(evidence.repos).toHaveLength(3);
    expect(evidence.totalCommits).toBe(3);
    expect(evidence.monthlyCommits).toEqual([2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    expect(evidence.activeDaysEstimate).toBe(2);
    expect(evidence.rateLimited).toBe(false);
    expect(evidence.languageBreakdown[0]).toEqual({
      language: "TypeScript",
      repos: 1,
      commits: 3,
    });
    // old-repo should not have been queried for 2025 commits
    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls.some((u) => u.includes("old-repo/commits"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("future-repo/commits"))).toBe(false);
    expect(evidence.repos.map(({ name }) => name)).toContain("old-repo");
    expect(evidence.repos.map(({ name }) => name)).not.toContain("future-repo");
    expect(evidence.languageBreakdown.map(({ language }) => language)).not.toContain("Go");
  });

  it("deduplicates shared repos and shared commit SHAs across multiple users", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/users/alice")) return jsonResponse(makeUser("alice"));
      if (urlStr.endsWith("/users/bob")) return jsonResponse(makeUser("bob"));
      if (urlStr.includes("/users/alice/repos")) {
        return jsonResponse([
          makeRepo("org", "shared-app", { language: "TypeScript", stargazers_count: 50 }),
          makeRepo("alice", "solo", { language: "Go" }),
        ]);
      }
      if (urlStr.includes("/users/bob/repos")) {
        return jsonResponse([
          makeRepo("ORG", "shared-app", { language: "TypeScript", stargazers_count: 50 }),
        ]);
      }
      if (urlStr.includes("/repos/org/shared-app/commits")) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return jsonResponse([
          makeCommit("shared-sha", "2025-03-01T10:00:00Z", "alice"),
          { ...makeCommit("bob-sha", "2025-03-02T10:00:00Z", "BOB"), committer: { login: "alice" } },
          makeCommit("stranger-sha", "2025-03-03T10:00:00Z", "stranger"),
        ]);
      }
      if (urlStr.includes("/repos/alice/solo/commits")) {
        return jsonResponse([
          makeCommit("shared-sha", "2025-03-01T10:00:00Z", "alice"),
          makeCommit("solo-sha", "2025-04-12T10:00:00Z", "alice"),
          makeCommit("anonymous", "2025-04-13T10:00:00Z"),
          { ...makeCommit("unrelated", "2025-04-14T10:00:00Z", "stranger"), committer: { login: "alice" } },
        ]);
      }
      return jsonResponse({ message: "Not Found" }, 404);
    });

    const evidence = await fetchGitHubEvidence(
      { usernames: ["alice", "bob"], year: 2025, language: "es" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(evidence.users.map((u) => u.login)).toEqual(["alice", "bob"]);
    expect(evidence.repos).toHaveLength(2);
    expect(evidence.repos).toMatchObject([
      { fullName: "org/shared-app", commitsInYear: 2, commitsByContributor: { alice: 1, bob: 1 } },
      { fullName: "alice/solo", commitsInYear: 1, commitsByContributor: { alice: 1 } },
    ]);
    // shared-sha counted once, stranger-sha ignored, bob-sha + solo-sha counted
    expect(evidence.totalCommits).toBe(3);
    expect(evidence.monthlyCommits[2]).toBe(2); // March
    expect(evidence.monthlyCommits[3]).toBe(1); // April
    expect(evidence.activeDaysEstimate).toBe(3);
  });

  it.each([undefined, "fixture_viewer_token"])("finds shared public repos for other builders (viewer token: %s)", async (token) => {
    vi.stubEnv("VERCEL", "1");
    runtimeCache.get.mockImplementation(async (key) =>
      ["v2:2025:en:standard:alice,bob,cara", "v3:2025:en:standard:alice,bob,cara"].includes(key) ? EXAMPLE_EVIDENCE : null,
    );
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const query = url.searchParams.get("q");
      if (url.pathname === "/user") return jsonResponse(makeUser("viewer"));
      if (url.pathname === "/users/alice") return jsonResponse(makeUser("alice"));
      if (url.pathname.toLowerCase() === "/users/bob") return jsonResponse(makeUser("bob"));
      if (url.pathname === "/users/cara") return jsonResponse(makeUser("cara"));
      if (url.pathname.endsWith("/repos")) return jsonResponse([]);
      if (url.pathname === "/search/issues") {
        expect(query).toContain("is:pr is:merged merged:2025-01-01..2025-12-31 is:public");
        if (query?.startsWith("author:alice ")) {
          return jsonResponse({ items: [
            { repository_url: "https://api.github.com/repos/org/shared" },
            { repository_url: "https://api.github.com/repos/org/shared" },
          ] });
        }
        if (query?.startsWith("author:bob ")) {
          return jsonResponse({ items: [{ repository_url: "https://api.github.com/repos/ORG/SHARED" }] });
        }
        return jsonResponse({ items: [{ repository_url: "https://api.github.com/repos/elsewhere/solo" }] });
      }
      if (url.pathname.toLowerCase() === "/repos/org/shared") return jsonResponse(makeRepo("org", "shared"));
      if (url.pathname === "/repos/org/shared/commits") {
        const author = url.searchParams.get("author");
        expect(author).toMatch(/^(alice|bob)$/);
        return jsonResponse([makeCommit(`sha-${author}`, "2025-05-02T00:00:00Z", author)]);
      }
      return jsonResponse({ message: "Not Found" }, 404);
    });

    const evidence = await fetchGitHubEvidence(
      { usernames: ["alice", "BOB", "cara"], year: 2025, language: "en" },
      { fetchImpl: fetchMock as unknown as typeof fetch, token },
    );

    expect(evidence.repos).toMatchObject([
      { fullName: "org/shared", commitsInYear: 2, commitsByContributor: { alice: 1, bob: 1 } },
    ]);
    expect(evidence.totalCommits).toBe(2);
    expect(evidence.activeDaysEstimate).toBe(1);
    expect(evidence.coverageNote).toContain("Public team coverage is partial");
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => new URL(url).pathname === "/user/repos")).toBe(false);
    expect(urls.filter((url) => url.toLowerCase().endsWith("/repos/org/shared"))).toHaveLength(1);
    expect(urls.some((url) => url.includes("/repos/elsewhere/solo"))).toBe(false);
  });

  it("credits a duplicate commit to the owned upstream instead of a discovered fork", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      const duplicate = makeCommit("duplicate", "2025-05-02T00:00:00Z", "alice");
      if (pathname === "/users/alice/repos") return jsonResponse([makeRepo("alice", "upstream")]);
      if (pathname === "/users/bob/repos") return jsonResponse([]);
      if (pathname === "/search/issues") {
        return jsonResponse({ items: [{ repository_url: "https://api.github.com/repos/org/fork" }] });
      }
      if (pathname === "/repos/org/fork") return jsonResponse(makeRepo("org", "fork", { fork: true }));
      if (pathname === "/repos/alice/upstream/commits") return jsonResponse([duplicate]);
      if (pathname === "/repos/org/fork/commits") {
        return jsonResponse(searchParams.get("author") === "alice"
          ? [duplicate]
          : [makeCommit("fork-only", "2025-05-02T00:00:00Z", "bob")]);
      }
      return jsonResponse(makeUser(pathname.split("/").at(-1)!));
    });

    const req = { usernames: ["alice", "bob"], year: 2025, language: "en" as const };
    const evidence = await fetchGitHubEvidence(req, { fetchImpl });

    const commitPaths = fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname)
      .filter((path) => path.endsWith("/commits"));
    expect(commitPaths).toEqual(["/repos/org/fork/commits", "/repos/org/fork/commits", "/repos/alice/upstream/commits"]);
    expect(evidence.totalCommits).toBe(2);
    expect(evidence.repos).toEqual(expect.arrayContaining([
      expect.objectContaining({ fullName: "alice/upstream", commitsInYear: 1, commitsByContributor: { alice: 1 } }),
      expect.objectContaining({ fullName: "org/fork", commitsInYear: 1, commitsByContributor: { bob: 1 } }),
    ]));
  });

  it("includes private repos when a user token is provided and marks them with isPrivate without caching", async () => {
    const seenHeaders: Array<HeadersInit | undefined> = [];
    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        seenHeaders.push(init?.headers);
        const urlStr = String(url);
        if (urlStr.endsWith("/user")) {
          return jsonResponse(makeUser("ariel"));
        }
        if (urlStr.includes("/user/repos")) {
          return jsonResponse([
            makeRepo("ariel", "secret-saas", {
              private: true,
              language: "TypeScript",
            }),
            makeRepo("ariel", "open-cli", {
              private: false,
              language: "Go",
            }),
          ]);
        }
        if (urlStr.includes("/repos/ariel/secret-saas/commits")) {
          return jsonResponse([
            makeCommit("priv-1", "2025-07-04T09:00:00Z", "ariel"),
            makeCommit("priv-2", "2025-07-05T09:00:00Z", "ariel"),
          ]);
        }
        if (urlStr.includes("/repos/ariel/open-cli/commits")) {
          return jsonResponse([
            makeCommit("pub-1", "2025-08-01T09:00:00Z", "ariel"),
          ]);
        }
        return jsonResponse({ message: "Not Found" }, 404);
      },
    );

    const evidence1 = await fetchGitHubEvidence(
      { usernames: [], year: 2025, language: "es" },
      {
        token: "gho_secret_user_token",
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(evidence1.users.map((u) => u.login)).toEqual(["ariel"]);
    expect(evidence1.totalCommits).toBe(3);
    const privateRepo = evidence1.repos.find(
      (r) => r.name === "secret-saas",
    ) as (typeof evidence1.repos)[number] & { isPrivate?: boolean };
    expect(privateRepo?.isPrivate).toBe(true);
    expect(evidence1.coverageNote).toContain("1 repositorio privado");

    // Verify user token requests bypass cache
    const callsAfterFirst = fetchMock.mock.calls.length;
    await fetchGitHubEvidence(
      { usernames: ["ariel"], year: 2025, language: "es" },
      {
        token: "gho_secret_user_token",
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterFirst);
    expect(
      seenHeaders.every(
        (h) =>
          (h as Record<string, string>)?.Authorization ===
          "Bearer gho_secret_user_token",
      ),
    ).toBe(true);
  });

  it("throws 401 UNAUTHORIZED when user token is rejected", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ message: "Bad credentials" }, 401),
    );

    await expect(
      fetchGitHubEvidence(
        { usernames: ["ariel"], year: 2025, language: "en" },
        {
          token: "bad_token",
          fetchImpl: fetchMock as unknown as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
  });

  it("degrades gracefully on mid-run rate limit and skips caching partial results", async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      callCount += 1;
      const urlStr = String(url);
      if (urlStr.endsWith("/users/alice")) {
        return jsonResponse(makeUser("alice"), 200, {
          "x-ratelimit-remaining": "10",
        });
      }
      if (urlStr.includes("/users/alice/repos")) {
        return jsonResponse([makeRepo("alice", "alpha")], 200, {
          "x-ratelimit-remaining": "5",
        });
      }
      return jsonResponse(
        { message: "API rate limit exceeded" },
        403,
        { "x-ratelimit-remaining": "0" },
      );
    });

    const evidence = await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(evidence.rateLimited).toBe(true);
    expect(evidence.users).toHaveLength(1);
    expect(evidence.repos).toHaveLength(1);

    const callsAfterFirst = callCount;
    await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    // Rate-limited response was not cached
    expect(callCount).toBeGreaterThan(callsAfterFirst);
  });

  it("excludes repositories created after the chosen year and reports inventory truncation", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/users/alice")) return jsonResponse(makeUser("alice", { public_repos: 250 }));
      if (url.includes("/users/alice/repos")) {
        const page = Number(new URL(url).searchParams.get("page"));
        const repos = Array.from({ length: 100 }, (_, index) =>
          makeRepo("alice", `repo-${page}-${index}`, {
            created_at: "2026-01-01T00:00:00Z",
            pushed_at: "2026-01-02T00:00:00Z",
          }),
        );
        if (page === 2) repos[0] = makeRepo("alice", "existed-in-2025");
        return jsonResponse(repos);
      }
      if (url.includes("/repos/alice/existed-in-2025/commits")) return jsonResponse([]);
      throw new Error(`Unexpected GitHub URL: ${url}`);
    });
    const evidence = await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(evidence.repos.map((repo) => repo.name)).toEqual(["existed-in-2025"]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(evidence.coverageNote).toContain("Repository totals are partial");
  });

  it("caches public responses within TTL and uses process.env.GITHUB_TOKEN", async () => {
    process.env.GITHUB_TOKEN = "ghp_server_env_token";
    let nowMs = 1_000_000;
    const authHeaders: string[] = [];

    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        authHeaders.push(
          (init?.headers as Record<string, string>)?.Authorization ?? "",
        );
        const urlStr = String(url);
        if (urlStr.endsWith("/users/alice")) {
          return jsonResponse(makeUser("alice"));
        }
        if (urlStr.includes("/users/alice/repos")) {
          return jsonResponse([makeRepo("alice", "alpha")]);
        }
        return jsonResponse([
          makeCommit("c1", "2025-02-14T10:00:00Z", "alice"),
        ]);
      },
    );

    const first = await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        now: () => nowMs,
      },
    );
    const callsAfterFirst = fetchMock.mock.calls.length;
    expect(authHeaders.every((h) => h === "Bearer ghp_server_env_token")).toBe(
      true,
    );

    // Within 10-minute TTL -> served from cache
    nowMs += 5 * 60 * 1000;
    const second = await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        now: () => nowMs,
      },
    );
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
    expect(second).toEqual(first);

    // Past 10-minute TTL -> refetches
    nowMs += 6 * 60 * 1000;
    await fetchGitHubEvidence(
      { usernames: ["alice"], year: 2025, language: "en" },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        now: () => nowMs,
      },
    );
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it("throws 404 when all requested users are missing", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ message: "Not Found" }, 404),
    );

    await expect(
      fetchGitHubEvidence(
        { usernames: ["ghost-user-9999"], year: 2025, language: "en" },
        { fetchImpl: fetchMock as unknown as typeof fetch },
      ),
    ).rejects.toBeInstanceOf(GitHubApiError);
  });

  it("uses OAuth app credentials on public endpoints only, preferring user or server tokens", async () => {
    vi.stubEnv("GITHUB_CLIENT_ID", "fixture-app-id");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "fixture-app-secret");
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/user" || pathname === "/users/alice") return jsonResponse(makeUser("alice"));
      if (pathname.endsWith("/repos")) return jsonResponse([makeRepo("alice", "alpha")]);
      return jsonResponse([]);
    });
    const request = { usernames: ["alice"], year: 2025, language: "en" } as const;
    const req = { ...request, usernames: [...request.usernames] };
    const headers = () => fetchImpl.mock.calls.map(([, init]) => new Headers(init?.headers).get("Authorization"));
    const appAuthorization = `Basic ${Buffer.from("fixture-app-id:fixture-app-secret").toString("base64")}`;

    await fetchGitHubEvidence(req, { fetchImpl, bypassCache: true });
    expect(fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/users/alice", "/users/alice/repos", "/repos/alice/alpha/commits",
    ]);
    expect(headers()).toEqual(Array(3).fill(appAuthorization));

    fetchImpl.mockClear();
    process.env.GITHUB_TOKEN = "fixture_server_token";
    await fetchGitHubEvidence(req, { fetchImpl, bypassCache: true });
    expect(headers()).toEqual(Array(3).fill("Bearer fixture_server_token"));

    fetchImpl.mockClear();
    await fetchGitHubEvidence(req, { fetchImpl, token: "fixture_user_token" });
    expect(fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/user", "/user/repos", "/repos/alice/alpha/commits",
    ]);
    expect(headers()).toEqual(Array(3).fill("Bearer fixture_user_token"));
  });

  it("reuses complete public evidence across instances without reading or writing shared cache for private requests", async () => {
    vi.stubEnv("VERCEL", "1");
    runtimeCache.set.mockImplementation(async (_key, evidence) => {
      runtimeCache.get.mockResolvedValue(evidence);
    });
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/user") return jsonResponse(makeUser("alice"));
      if (pathname === "/user/repos") return jsonResponse([makeRepo("alice", "secret", { private: true })]);
      if (pathname === "/search/issues") return jsonResponse({ items: [] });
      if (pathname.endsWith("/repos") || pathname.endsWith("/commits")) return jsonResponse([]);
      return jsonResponse(makeUser(pathname.split("/").at(-1)!.toLowerCase()));
    });
    const req = { usernames: ["alice", "bob"], year: 2025, language: "en" } as const;
    await fetchGitHubEvidence({ ...req, usernames: [...req.usernames] }, { fetchImpl });
    expect(runtimeCache.set).toHaveBeenCalledWith(expect.any(String), expect.any(Object), { ttl: 3600 });
    const key = runtimeCache.set.mock.calls[0][0];

    clearGitHubCache();
    fetchImpl.mockClear();
    const cached = await fetchGitHubEvidence({ ...req, usernames: ["BOB", "alice"] }, { fetchImpl });
    expect(runtimeCache.get).toHaveBeenLastCalledWith(key);
    expect(cached.users.map(({ login }) => login)).toEqual(["bob", "alice"]);
    expect(fetchImpl).not.toHaveBeenCalled();

    runtimeCache.get.mockClear();
    runtimeCache.set.mockClear();
    const connected = await fetchGitHubEvidence({ ...req, usernames: [...req.usernames] }, { fetchImpl, token: "fixture_user_token" });
    expect(connected.repos[0]?.isPrivate).toBe(true);
    await fetchGitHubEvidence({ ...req, usernames: [...req.usernames] }, { fetchImpl, includePrivate: true });
    expect(runtimeCache.get).not.toHaveBeenCalled();
    expect(runtimeCache.set).not.toHaveBeenCalled();
  });

  it("refreshes public evidence cached before per-author counts were recorded", async () => {
    vi.stubEnv("VERCEL", "1");
    runtimeCache.get.mockImplementation(async (key) =>
      key === "2025:en:standard:alice,bob" ? EXAMPLE_EVIDENCE : null,
    );
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/search/issues") return jsonResponse({ items: [] });
      if (pathname === "/users/alice/repos") return jsonResponse([makeRepo("alice", "shared")]);
      if (pathname === "/users/bob/repos") return jsonResponse([]);
      if (pathname === "/repos/alice/shared/commits") {
        return jsonResponse([makeCommit("bob-commit", "2025-02-14T10:00:00Z", "bob")]);
      }
      return jsonResponse(makeUser(pathname.split("/").at(-1)!));
    });
    const req = { usernames: ["alice", "bob"], year: 2025, language: "en" as const };

    const evidence = await fetchGitHubEvidence(req, { fetchImpl });

    expect(evidence.totalCommits).toBe(1);
    expect(evidence.repos[0]?.commitsByContributor).toEqual({ bob: 1 });
    expect(runtimeCache.set).toHaveBeenCalledWith(runtimeCache.get.mock.calls[0][0], evidence, { ttl: 3600 });
  });

  it.each([
    { teammates: 2, searches: 2, cacheable: true },
    { teammates: 7, searches: 6, cacheable: false },
  ])("caches quota-exhausted searches only when no teammate was skipped ($teammates teammates)", async ({
    teammates, searches, cacheable,
  }) => {
    vi.stubEnv("VERCEL", "1");
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/search/issues") {
        const lastAllowed = searchParams.get("q")?.startsWith(`author:builder${searches} `);
        return jsonResponse({ items: [] }, 200, { "x-ratelimit-remaining": lastAllowed ? "0" : "1" });
      }
      if (pathname.endsWith("/repos")) return jsonResponse([]);
      return jsonResponse(makeUser(pathname.split("/").at(-1)!));
    });
    const usernames = Array.from({ length: teammates }, (_, i) => `builder${i + 1}`);
    const evidence = await fetchGitHubEvidence({ usernames, year: 2025, language: "en" }, { fetchImpl });

    expect(fetchImpl.mock.calls.filter(([url]) => new URL(String(url)).pathname === "/search/issues")).toHaveLength(searches);
    expect(evidence.upstreamIncomplete).toBe(cacheable ? undefined : true);
    expect(runtimeCache.set).toHaveBeenCalledTimes(cacheable ? 1 : 0);
  });

  it.each([429, 503, 200])("does not cache failed or incomplete teammate searches (HTTP %i)", async (status) => {
    vi.stubEnv("VERCEL", "1");
    let searchRecovered = false;
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/search/issues") {
        if (!searchRecovered && searchParams.get("q")?.startsWith("author:bob ")) {
          return jsonResponse({ items: [], incomplete_results: true }, status);
        }
        return jsonResponse({ items: [{ repository_url: "https://api.github.com/repos/org/shared" }] });
      }
      if (pathname === "/users/alice/repos") return jsonResponse([makeRepo("alice", "owned")]);
      if (pathname === "/users/bob/repos") return jsonResponse([]);
      if (pathname === "/repos/alice/owned/commits") {
        return jsonResponse([makeCommit("owned", "2025-02-14T10:00:00Z", "alice")]);
      }
      if (pathname === "/repos/org/shared") return jsonResponse(makeRepo("org", "shared"));
      if (pathname === "/repos/org/shared/commits") return jsonResponse([]);
      return jsonResponse(makeUser(pathname.split("/").at(-1)!));
    });
    const req = { usernames: ["alice", "bob"], year: 2025, language: "en" as const };

    const partial = await fetchGitHubEvidence(req, { fetchImpl });
    expect(partial).toMatchObject({ totalCommits: 1, upstreamIncomplete: true, rateLimited: false });
    expect(runtimeCache.set).not.toHaveBeenCalled();

    searchRecovered = true;
    const complete = await fetchGitHubEvidence(req, { fetchImpl });
    expect(complete.upstreamIncomplete).toBeUndefined();
    expect(complete.repos).toContainEqual(expect.objectContaining({ fullName: "org/shared" }));
    expect(runtimeCache.set).toHaveBeenCalledTimes(1);
  });

  it("does not cache public evidence when a commit lookup fails", async () => {
    vi.stubEnv("VERCEL", "1");
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/users/alice") return jsonResponse(makeUser("alice"));
      if (pathname.endsWith("/repos")) return jsonResponse([makeRepo("alice", "alpha"), makeRepo("alice", "beta")]);
      if (pathname === "/repos/alice/alpha/commits") return jsonResponse([]);
      return jsonResponse({}, 503);
    });
    const req = { usernames: ["alice"], year: 2025, language: "en" as const };
    const evidence = await fetchGitHubEvidence(req, { fetchImpl });
    expect(evidence.upstreamIncomplete).toBe(true);
    expect(evidence.coverageNote).toContain("Some GitHub activity could not be scanned");
    fetchImpl.mockClear();
    await fetchGitHubEvidence(req, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(runtimeCache.set).not.toHaveBeenCalled();
  });

  it("reuses budget-limited public evidence with its coverage warning", async () => {
    vi.stubEnv("VERCEL", "1");
    runtimeCache.set.mockImplementation(async (_key, evidence) => {
      runtimeCache.get.mockResolvedValue(evidence);
    });
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/users/alice") return jsonResponse(makeUser("alice"));
      if (pathname === "/users/alice/repos") return jsonResponse([makeRepo("alice", "alpha")]);
      const page = searchParams.get("page");
      return jsonResponse(Array.from({ length: 100 }, (_, i) =>
        makeCommit(`${page}-${i}`, "2025-02-14T10:00:00Z", "alice"),
      ));
    });
    const req = { usernames: ["alice"], year: 2025, language: "en" as const };
    const evidence = await fetchGitHubEvidence(req, { fetchImpl });
    expect(evidence.rateLimited).toBe(false);
    expect(evidence.totalCommits).toBe(200);
    expect(evidence.coverageNote).toContain("Commit pagination capped");
    expect(runtimeCache.set).toHaveBeenCalledWith(expect.any(String), evidence, { ttl: 3600 });

    fetchImpl.mockClear();
    expect(await fetchGitHubEvidence(req, { fetchImpl })).toEqual(evidence);
    expect(runtimeCache.get).toHaveBeenCalledTimes(1);
    clearGitHubCache();
    expect(await fetchGitHubEvidence(req, { fetchImpl })).toEqual(evidence);
    expect(runtimeCache.get).toHaveBeenCalledTimes(2);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("/api/wrapped route", () => {
  beforeEach(() => {
    clearGitHubCache();
    vi.stubEnv("GITHUB_TOKEN", undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    [403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "4102444800" }, "Fri, 01 Jan 2100 00:00:00 GMT"],
    [429, { "retry-after": "Fri, 01 Jan 2100 00:00:10 GMT" }, "Fri, 01 Jan 2100 00:00:10 GMT"],
  ] as const)("returns a retry time when GitHub responds with %i", async (status, headers, expected) => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ message: "Rate limit exceeded" }, status, headers)));
    const res = await GET(new Request("http://localhost/api/wrapped?users=alice&year=2025&lang=en"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(expected);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({ code: "RATE_LIMITED" });
  });

  it("preserves the reset time when a successful profile response uses the last request", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeUser("alice"), 200, {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": "4102444800",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await GET(new Request("http://localhost/api/wrapped?users=alice&year=2025&lang=en"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("Fri, 01 Jan 2100 00:00:00 GMT");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["profile", "repositories", "commits"])("reports a GitHub %s failure rather than inventing missing activity", async (stage) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/users/alice") && stage !== "profile") return jsonResponse(makeUser("alice"));
      if (url.includes("/users/alice/repos") && stage !== "repositories") return jsonResponse([makeRepo("alice", "alpha")]);
      return jsonResponse({ message: "Service unavailable" }, 503);
    }));
    const res = await GET(new Request("http://localhost/api/wrapped?users=alice&year=2025&lang=en"));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      code: "UPSTREAM_ERROR",
      error: expect.stringContaining("please try again"),
    });
  });

  it("warns about incomplete commit data and does not cache it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/users/alice")) return jsonResponse(makeUser("alice"));
      if (url.includes("/users/alice/repos")) return jsonResponse([makeRepo("alice", "alpha"), makeRepo("alice", "beta")]);
      if (url.includes("/repos/alice/alpha/commits")) return jsonResponse([]);
      return jsonResponse({ message: "Service unavailable" }, 503);
    }));
    const res = await GET(new Request("http://localhost/api/wrapped?users=alice&year=2025&lang=en"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const { script, warnings } = await res.json();
    expect(warnings).toContain("Some GitHub activity could not be scanned.");
    expect(script.scenes[0].headline).toBe("Commit history is incomplete");
  });

  it("returns 400 on invalid JSON or missing usernames without token", async () => {
    const badJsonReq = new Request("http://localhost/api/wrapped", {
      method: "POST",
      body: "{bad-json",
    });
    const badJsonRes = await POST(badJsonReq);
    expect(badJsonRes.status).toBe(400);

    const emptyReq = new Request("http://localhost/api/wrapped", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ usernames: [], year: 2025, language: "es" }),
    });
    const emptyRes = await POST(emptyReq);
    expect(emptyRes.status).toBe(400);
  });

  it.each([
    [429, { "retry-after": "120", "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" }, "120"],
    [403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" }, "Tue, 01 Jan 2030 00:00:00 GMT"],
    [403, { "x-ratelimit-remaining": "1", "x-ratelimit-reset": "1893456000" }, null],
    [429, { "x-ratelimit-remaining": "2", "x-ratelimit-reset": "1893456000" }, null],
    [429, {}, null],
  ] as const)("preserves available GitHub retry timing for upstream status %i", async (status, headers, retryAfter) => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ message: "API rate limit exceeded" }, status, headers)));

    const res = await POST(new Request("http://localhost/api/wrapped", {
      method: "POST",
      body: JSON.stringify({ usernames: ["alice"], year: 2025, language: "en" }),
    }));

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(retryAfter);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("POST returns validated WrappedApiResponse and sets private cache headers for user tokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/user")) return jsonResponse(makeUser("ariel"));
        if (urlStr.includes("/user/repos")) {
          return jsonResponse([
            makeRepo("ariel", "private-app", { private: true }),
          ]);
        }
        if (urlStr.includes("/repos/ariel/private-app/commits")) {
          return jsonResponse([
            makeCommit("p1", "2025-05-01T12:00:00Z", "ariel"),
          ]);
        }
        return jsonResponse({ message: "Not Found" }, 404);
      }),
    );

    const req = new Request("http://localhost/api/wrapped", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer gho_top_secret_token",
      },
      body: JSON.stringify({ usernames: ["ariel"], year: 2025, language: "en" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const text = await res.text();
    expect(text).not.toContain("gho_top_secret_token");

    const body = JSON.parse(text);
    expect(validateStoryScript(body.script)).toEqual({ ok: true });
    expect(body.evidence.totalCommits).toBe(1);
    expect(body.warnings.length).toBeGreaterThan(0);
  });

  it("rejects malformed names in a mixed list and invalid explicit years before calling GitHub", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const future = new Date().getFullYear() + 1;
    for (const year of ["", "not-a-year", String(future)]) {
      const res = await GET(new Request(`http://localhost/api/wrapped?users=alice&lang=en&year=${year}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: expect.stringContaining("Choose a year") });
    }
    for (const body of [
      { usernames: ["alice", "bad_name"], year: 2025 },
      { usernames: ["alice", "bad--name"], year: 2025 },
      { usernames: ["alice", 42], year: 2025 },
      { usernames: ["alice"], year: [2025] },
    ]) {
      const res = await POST(new Request("http://localhost/api/wrapped", {
        method: "POST",
        body: JSON.stringify({ ...body, language: "en" }),
      }));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "INVALID_REQUEST" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses only resolved accounts in the generated story for a mixed lookup", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/users/alice")) return jsonResponse(makeUser("alice"));
      if (url.includes("/users/alice/repos")) return jsonResponse([makeRepo("alice", "active"), makeRepo("alice", "inactive")]);
      if (url.includes("/repos/alice/active/commits")) return jsonResponse([makeCommit("active-sha", "2025-02-14T10:00:00Z", "alice")]);
      if (url.includes("/repos/alice/inactive/commits")) return jsonResponse([]);
      return jsonResponse({ message: "Not Found" }, 404);
    }));
    const res = await GET(new Request("http://localhost/api/wrapped?users=alice,misspelled&year=2025&lang=en"));
    expect(res.status).toBe(200);
    const { script, warnings } = await res.json();
    expect(script.creator).not.toContain("misspelled");
    expect(script.scenes).not.toContainEqual(expect.objectContaining({ kind: "balance" }));
    expect(script.intro2).toBe("A year of building on GitHub");
    expect(script.groups.flatMap(({ projects }: { projects: [string, string][] }) => projects.map(([name]) => name))).toEqual(["active"]);
    expect(script.scenes.at(-1).rows).toContainEqual(["Repos with recorded commits", "1"]);
    expect(script.scenes.at(-1).rows).toContainEqual(["Builders", "1"]);
    expect(warnings).toContain("User(s) not found: misspelled.");
  });

  it("GET validates query params and returns WrappedApiResponse", async () => {
    const missingRes = await GET(new Request("http://localhost/api/wrapped"));
    expect(missingRes.status).toBe(400);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/users/alice")) return jsonResponse(makeUser("alice"));
        if (urlStr.includes("/users/alice/repos")) {
          return jsonResponse([makeRepo("alice", "demo")]);
        }
        return jsonResponse([
          makeCommit("g1", "2025-09-10T10:00:00Z", "alice"),
        ]);
      }),
    );

    const okRes = await GET(
      new Request("http://localhost/api/wrapped?users=alice&year=2025&lang=es"),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("private, no-store");
    const data = await okRes.json();
    expect(validateStoryScript(data.script)).toEqual({ ok: true });
    expect(data.evidence.users[0].login).toBe("alice");
  });

  it("isolates connected private activity from other builders, share links and the signed-out request", async () => {
    vi.stubEnv("AUTH_SECRET", "fixture-secret");
    let hasPrivateCommits = true;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(input));
      const signedIn = new Headers(init?.headers).get("Authorization") === "Bearer fixture_token";
      if (pathname === "/user") return signedIn ? jsonResponse(makeUser("alice")) : jsonResponse({}, 401);
      if (pathname === "/users/alice") return jsonResponse(makeUser("alice"));
      if (pathname === "/users/bob") return jsonResponse(makeUser("bob"));
      if (pathname === "/user/repos") return jsonResponse([makeRepo("bob", "unreleased", { private: true })]);
      if (pathname === "/users/bob/repos") return jsonResponse([
        makeRepo("bob", "demo"),
        ...(signedIn ? [makeRepo("bob", "internal-roadmap", { visibility: "internal" })] : []),
      ]);
      if (pathname === "/users/alice/repos") return jsonResponse([]);
      if (pathname === "/repos/bob/unreleased/commits") {
        expect(searchParams.get("author")).toBe("alice");
        return jsonResponse([
          ...(hasPrivateCommits ? [makeCommit("private-alice", "2025-07-01T10:00:00Z", "Alice")] : []),
          makeCommit("private-bob", "2025-07-02T10:00:00Z", "bob"),
        ]);
      }
      if (pathname === "/repos/bob/demo/commits") return jsonResponse([
        makeCommit("public-bob", "2025-09-10T10:00:00Z", "bob"),
      ]);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const origin = "https://wrapped.example";
    const connected = await connectToken(new Request(`${origin}/api/auth/github/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ token: "fixture_token" }),
    }));
    expect(connected.status).toBe(200);
    const cookie = `bw_gh=${connected.cookies.get("bw_gh")!.value}`;
    const comparisonUrl = `${origin}/api/wrapped?users=alice,bob&year=2025&lang=en`;
    const comparison = await GET(new Request(comparisonUrl, { headers: { cookie } }));
    expect(comparison.status).toBe(200);
    expect(comparison.headers.get("cache-control")).toBe("private, no-store");
    const privateResult = await comparison.json();
    expect(privateResult.evidence.totalCommits).toBe(2);
    expect(privateResult.evidence.repos.map((repo: { name: string }) => repo.name).sort()).toEqual(["demo", "unreleased"]);
    expect(privateResult.script.scenes.find((scene: { kind: string }) => scene.kind === "balance").rows).toEqual([["alice", "1"], ["bob", "1"]]);
    await expect(createShareUrl(privateResult.script, origin)).rejects.toThrow(/private stories/i);

    hasPrivateCommits = false;
    const inactivePrivateResponse = await GET(new Request(comparisonUrl, { headers: { cookie } }));
    expect(inactivePrivateResponse.status).toBe(200);
    const inactivePrivateResult = await inactivePrivateResponse.json();
    expect(inactivePrivateResult.evidence.repos).toContainEqual(
      expect.objectContaining({ name: "unreleased", isPrivate: true, commitsInYear: 0 }),
    );
    const shareableScript = inactivePrivateResult.script;
    expect(shareableScript.containsPrivateActivity).toBeUndefined();
    expect(JSON.stringify(shareableScript)).not.toMatch(/unreleased|private commits/i);
    const shareableUrl = new URL(await createShareUrl(shareableScript, origin));
    await expect(decodeShareHash(shareableUrl.hash)).resolves.toEqual(shareableScript);

    fetchMock.mockClear();
    const other = await GET(new Request(`${origin}/api/wrapped?users=bob&year=2025&lang=en`, { headers: { cookie } }));
    expect(other.status).toBe(200);
    const otherResult = await other.json();
    expect(otherResult.evidence.totalCommits).toBe(1);
    expect(JSON.stringify(otherResult)).not.toMatch(/unreleased|internal-roadmap/);
    expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname)).not.toContain("/user/repos");

    const signedOut = logout(new Request(`${origin}/api/auth/github/logout`, { method: "POST", headers: { Origin: origin, cookie } }));
    expect(signedOut.status).toBe(204);
    expect(signedOut.cookies.get("bw_gh")?.maxAge).toBe(0);
    const publicResponse = await GET(new Request(comparisonUrl));
    const publicResult = await publicResponse.json();
    expect(publicResult.evidence.totalCommits).toBe(1);
    const publicUrl = new URL(await createShareUrl(publicResult.script, origin));
    await expect(decodeShareHash(publicUrl.hash)).resolves.toEqual(publicResult.script);
    expect(JSON.stringify(publicResult)).not.toMatch(/unreleased|internal-roadmap/);
  });

  it("explains that organization-only requests need a personal account", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeUser("vercel", { type: "Organization" })));
    vi.stubGlobal("fetch", fetchMock);
    const res = await GET(new Request("http://localhost/api/wrapped?users=vercel&year=2025&lang=en"));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      code: "ORGANIZATION",
      error: "vercel is an organization; Builder Wrapped works for personal accounts.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("omits organizations from a mixed story and includes a warning", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/users/vercel")) return jsonResponse(makeUser("vercel", { type: "Organization" }));
      if (url.endsWith("/users/alice")) return jsonResponse(makeUser("alice", { type: "User" }));
      if (url.includes("/users/alice/repos")) return jsonResponse([]);
      throw new Error(`Unexpected GitHub URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await GET(new Request("http://localhost/api/wrapped?users=vercel,alice&year=2025&lang=en"));
    expect(res.status).toBe(200);
    const { script, evidence, warnings } = await res.json();
    expect(evidence.users.map((user: { login: string }) => user.login)).toEqual(["alice"]);
    expect(script.creator).toBe("alice Builder");
    expect(script.scenes).not.toContainEqual(expect.objectContaining({ kind: "balance" }));
    expect(warnings).toContain("vercel is an organization; Builder Wrapped works for personal accounts.");
  });
});
