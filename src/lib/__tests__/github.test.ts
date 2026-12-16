import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearGitHubCache,
  fetchGitHubEvidence,
  GitHubApiError,
  normalizeUsernames,
} from "../github";
import { validateStoryScript } from "../validate";
import { GET, POST } from "@/app/api/wrapped/route";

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
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it("finds shared public repos beyond the owners' lists and scans commits for each discovered author", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const query = url.searchParams.get("q");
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
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(evidence.repos).toMatchObject([
      { fullName: "org/shared", commitsInYear: 2, commitsByContributor: { alice: 1, bob: 1 } },
    ]);
    expect(evidence.totalCommits).toBe(2);
    expect(evidence.activeDaysEstimate).toBe(1);
    expect(evidence.coverageNote).toContain("Public team coverage is partial");
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => url.toLowerCase().endsWith("/repos/org/shared"))).toHaveLength(1);
    expect(urls.some((url) => url.includes("/repos/elsewhere/solo"))).toBe(false);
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
});

describe("/api/wrapped route", () => {
  beforeEach(() => {
    clearGitHubCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
    expect(okRes.headers.get("cache-control")).toContain("public");
    const data = await okRes.json();
    expect(validateStoryScript(data.script)).toEqual({ ok: true });
    expect(data.evidence.users[0].login).toBe("alice");
  });
});
