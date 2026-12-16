import type {
  GitHubEvidence,
  GitHubRepoSummary,
  GitHubUserProfile,
  LanguageStat,
  WrappedLanguage,
  WrappedRequest,
} from "./types";

const GITHUB_API_BASE = "https://api.github.com";
const USERNAME_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const MAX_USERNAMES = 10;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const CONCURRENCY_LIMIT = 6;

export type MonthlyCounts = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export type GitHubErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR";

export class GitHubApiError extends Error {
  readonly status: number;
  readonly code: GitHubErrorCode;

  constructor(message: string, status: number, code: GitHubErrorCode) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
  }
}

export interface GitHubFetchOptions {
  /** User-supplied GitHub OAuth token or PAT (enables private repo access for the token owner). */
  token?: string;
  /** Optional authenticated login if already resolved by caller. */
  viewerLogin?: string;
  /** Include private repositories when a user token is provided (defaults to true when user token is set). */
  includePrivate?: boolean;
  /** Bypass in-memory cache (always bypassed when a user token is provided). */
  bypassCache?: boolean;
  /** Custom fetch implementation for testing. */
  fetchImpl?: typeof fetch;
  /** Custom clock for deterministic cache TTL tests. */
  now?: () => number;
}

interface CacheEntry {
  expiresAt: number;
  evidence: GitHubEvidence;
}

interface RawGitHubUser {
  login: string;
  name?: string | null;
  avatar_url?: string;
  bio?: string | null;
  followers?: number;
  public_repos?: number;
  html_url?: string;
}

interface RawGitHubRepo {
  full_name: string;
  name: string;
  owner?: { login?: string };
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  created_at?: string;
  pushed_at?: string | null;
  topics?: string[];
  fork?: boolean;
  private?: boolean;
  homepage?: string | null;
  html_url?: string;
}

interface RawGitHubCommit {
  sha?: string;
  author?: { login?: string } | null;
  commit?: {
    author?: { date?: string } | null;
    committer?: { date?: string } | null;
  } | null;
}

interface ScannedCommit {
  sha: string;
  author: string;
  date: Date;
}

const evidenceCache = new Map<string, CacheEntry>();

export function clearGitHubCache(): void {
  evidenceCache.clear();
}

export function createEmptyMonthlyCounts(): MonthlyCounts {
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

export function normalizeUsernames(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of input) {
    const cleaned = String(raw).trim().replace(/^@/, "");
    if (!USERNAME_REGEX.test(cleaned)) {
      continue;
    }
    const lower = cleaned.toLowerCase();
    if (seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    normalized.push(cleaned);
    if (normalized.length >= MAX_USERNAMES) {
      break;
    }
  }

  return normalized;
}

function cloneEvidence(evidence: GitHubEvidence): GitHubEvidence {
  return {
    ...evidence,
    users: evidence.users.map((u) => ({ ...u })),
    repos: evidence.repos.map((r) => ({
      ...r,
      topics: [...r.topics],
      monthlyCommits: [...r.monthlyCommits] as MonthlyCounts,
      ...(r.commitsByContributor ? { commitsByContributor: { ...r.commitsByContributor } } : {}),
    })),
    monthlyCommits: [...evidence.monthlyCommits] as MonthlyCounts,
    languageBreakdown: evidence.languageBreakdown.map((l) => ({ ...l })),
  };
}

function getCacheKey(
  usernames: readonly string[],
  year: number,
  language: WrappedLanguage,
): string {
  const sorted = [...usernames].map((u) => u.toLowerCase()).sort();
  return `${year}:${language}:${sorted.join(",")}`;
}

function readFromCache(key: string, nowMs: number): GitHubEvidence | null {
  const entry = evidenceCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    evidenceCache.delete(key);
    return null;
  }
  // Refresh LRU order
  evidenceCache.delete(key);
  evidenceCache.set(key, entry);
  return cloneEvidence(entry.evidence);
}

function writeToCache(
  key: string,
  evidence: GitHubEvidence,
  nowMs: number,
): void {
  if (evidenceCache.has(key)) {
    evidenceCache.delete(key);
  } else if (evidenceCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = evidenceCache.keys().next().value;
    if (oldestKey !== undefined) {
      evidenceCache.delete(oldestKey);
    }
  }
  evidenceCache.set(key, {
    expiresAt: nowMs + CACHE_TTL_MS,
    evidence: cloneEvidence(evidence),
  });
}

function mapUserProfile(raw: RawGitHubUser): GitHubUserProfile {
  return {
    login: raw.login,
    name: raw.name ?? null,
    avatarUrl: raw.avatar_url ?? "",
    bio: raw.bio ?? null,
    followers: Number.isFinite(raw.followers) ? Number(raw.followers) : 0,
    publicRepos: Number.isFinite(raw.public_repos) ? Number(raw.public_repos) : 0,
    htmlUrl: raw.html_url ?? `https://github.com/${raw.login}`,
  };
}

function parseYearFromIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).getUTCFullYear();
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index;
      index += 1;
      await worker(items[current]);
    }
  });
  await Promise.all(workers);
}

interface GitHubClientState {
  rateLimited: boolean;
  rateLimitRemaining: number | null;
}

interface RequestResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  rateLimited: boolean;
}

interface GitHubPullRequestSearch {
  items: Array<{ repository_url?: string }>;
}

async function githubGet<T>(
  path: string,
  token: string | undefined,
  fetchImpl: typeof fetch,
  state: GitHubClientState,
): Promise<RequestResult<T>> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "builder-wrapped-web",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchImpl(`${GITHUB_API_BASE}${path}`, {
      method: "GET",
      headers,
      cache: "no-store",
    });
  } catch {
    throw new GitHubApiError(
      "Failed to reach GitHub API",
      502,
      "UPSTREAM_ERROR",
    );
  }

  const remainingHeader = response.headers.get("x-ratelimit-remaining");
  if (remainingHeader !== null) {
    const parsedRemaining = Number(remainingHeader);
    if (Number.isFinite(parsedRemaining)) {
      state.rateLimitRemaining = parsedRemaining;
      if (parsedRemaining <= 0) {
        state.rateLimited = true;
      }
    }
  }

  if (response.ok) {
    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data, rateLimited: false };
  }

  let bodyMessage = "";
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body?.message === "string") {
      bodyMessage = body.message;
    }
  } catch {
    // Ignore non-JSON error bodies
  }

  const isRateLimit =
    response.status === 429 ||
    (response.status === 403 &&
      (state.rateLimitRemaining === 0 ||
        /rate limit/i.test(bodyMessage)));

  if (isRateLimit) {
    state.rateLimited = true;
    return { ok: false, status: response.status, data: null, rateLimited: true };
  }

  return { ok: false, status: response.status, data: null, rateLimited: false };
}

async function discoverSharedRepos(
  users: GitHubUserProfile[],
  year: number,
  repoKeys: ReadonlySet<string>,
  limit: number,
  token: string | undefined,
  fetchImpl: typeof fetch,
  metadataState: GitHubClientState,
): Promise<Array<{ raw: RawGitHubRepo; authors: string[] }>> {
  const matches = new Map<string, { fullName: string; authors: Set<string>; pullRequests: number }>();
  const searchState: GitHubClientState = { rateLimited: false, rateLimitRemaining: null };

  await runWithConcurrency(users, CONCURRENCY_LIMIT, async ({ login }) => {
    if (searchState.rateLimited) return;
    const query = `author:${login} is:pr is:merged merged:${year}-01-01..${year}-12-31 is:public`;
    const result = await githubGet<GitHubPullRequestSearch>(
      `/search/issues?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=100`,
      token, fetchImpl, searchState,
    ).catch(() => null);
    if (!result?.ok || !Array.isArray(result.data?.items)) return;
    for (const item of result.data.items) {
      const fullName = item?.repository_url?.match(/^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+)$/)?.[1];
      if (!fullName) continue;
      const key = fullName.toLowerCase();
      if (repoKeys.has(key)) continue;
      const match = matches.get(key) ?? { fullName, authors: new Set<string>(), pullRequests: 0 };
      match.authors.add(login);
      match.pullRequests += 1;
      matches.set(key, match);
    }
  });

  const hints = [...matches.values()]
    .filter(({ authors }) => authors.size > 1)
    .sort((a, b) => b.authors.size - a.authors.size ||
      b.pullRequests - a.pullRequests || a.fullName.localeCompare(b.fullName))
    .slice(0, limit);
  const discovered = await Promise.all(hints.map(async ({ fullName, authors }) => {
    const path = fullName.split("/").map(encodeURIComponent).join("/");
    const result = await githubGet<RawGitHubRepo>(`/repos/${path}`, token, fetchImpl, metadataState)
      .catch(() => null);
    const raw = result?.data;
    return result?.ok && raw?.full_name && raw.private === false
      ? { raw, authors: [...authors].sort() }
      : null;
  }));
  return discovered.filter((entry) => entry !== null);
}

function buildCoverageNote(params: {
  language: WrappedLanguage;
  privateRepoCount: number;
  missingUsers: string[];
  skippedCandidateRepos: number;
  truncatedCommitRepos: number;
  scannedRepoCount: number;
  rateLimited: boolean;
  publicTeamScan: boolean;
}): string | undefined {
  const {
    language,
    privateRepoCount,
    missingUsers,
    skippedCandidateRepos,
    truncatedCommitRepos,
    scannedRepoCount,
    rateLimited,
    publicTeamScan,
  } = params;
  const parts: string[] = [];

  if (privateRepoCount > 0) {
    parts.push(
      language === "en"
        ? `Includes private activity across ${privateRepoCount} private ${privateRepoCount === 1 ? "repository" : "repositories"}.`
        : `Incluye actividad privada en ${privateRepoCount} ${privateRepoCount === 1 ? "repositorio privado" : "repositorios privados"}.`,
    );
  }

  if (missingUsers.length > 0) {
    parts.push(
      language === "en"
        ? `User(s) not found: ${missingUsers.join(", ")}.`
        : `Usuario(s) no encontrado(s): ${missingUsers.join(", ")}.`,
    );
  }

  if (publicTeamScan) {
    parts.push(
      language === "en"
        ? "Public team coverage is partial: we scan owned repositories and look for shared repositories through recent merged pull requests in the selected year."
        : "La cobertura pública del equipo es parcial: revisamos repositorios propios y buscamos repositorios compartidos mediante pull requests recientes fusionadas en el año seleccionado.",
    );
  }

  if (skippedCandidateRepos > 0) {
    parts.push(
      language === "en"
        ? `Commit history scanned for ${scannedRepoCount} repositories (${skippedCandidateRepos} more skipped to stay within API limits).`
        : `Historial de commits escaneado en ${scannedRepoCount} repositorios (${skippedCandidateRepos} omitidos para respetar los límites de la API).`,
    );
  } else if (truncatedCommitRepos > 0) {
    parts.push(
      language === "en"
        ? `Commit pagination capped on ${truncatedCommitRepos} high-volume ${truncatedCommitRepos === 1 ? "repository" : "repositories"}.`
        : `Paginación de commits acotada en ${truncatedCommitRepos} ${truncatedCommitRepos === 1 ? "repositorio de alto volumen" : "repositorios de alto volumen"}.`,
    );
  }

  if (rateLimited && parts.length === 0) {
    return undefined;
  }

  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Fetches GitHub profiles, repositories, and yearly/monthly commit activity
 * for 1–10 usernames. Supports optional user-supplied GitHub tokens to include
 * private repositories for the authenticated user, falling back to
 * `process.env.GITHUB_TOKEN` or unauthenticated public API requests.
 */
export async function fetchGitHubEvidence(
  req: WrappedRequest,
  options: GitHubFetchOptions = {},
): Promise<GitHubEvidence> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const nowFn = options.now ?? Date.now;

  const userToken = options.token?.trim() || undefined;
  const envToken = process.env.GITHUB_TOKEN?.trim() || undefined;
  const effectiveToken = userToken ?? envToken;
  const hasAuthToken = Boolean(effectiveToken);
  const isUserToken = Boolean(userToken);
  const includePrivate = isUserToken && (options.includePrivate ?? true);

  let usernames = normalizeUsernames(req.usernames);

  if (usernames.length === 0 && !isUserToken) {
    throw new GitHubApiError(
      "Provide at least one valid GitHub username",
      400,
      "INVALID_REQUEST",
    );
  }

  // Never serve or populate the shared cache when using a user-supplied token
  const canUseCache = !isUserToken && !options.bypassCache && usernames.length > 0;
  const cacheKey = canUseCache
    ? getCacheKey(usernames, req.year, req.language)
    : null;

  if (cacheKey) {
    const cached = readFromCache(cacheKey, nowFn());
    if (cached) {
      return cached;
    }
  }

  const state: GitHubClientState = {
    rateLimited: false,
    rateLimitRemaining: null,
  };

  // 1. Resolve authenticated user when a user-supplied token is present
  let authUser: GitHubUserProfile | null = null;
  if (isUserToken) {
    const meRes = await githubGet<RawGitHubUser>(
      "/user",
      userToken,
      fetchImpl,
      state,
    );
    if (meRes.status === 401) {
      throw new GitHubApiError(
        "GitHub token is invalid or expired",
        401,
        "UNAUTHORIZED",
      );
    }
    if (meRes.rateLimited) {
      throw new GitHubApiError(
        "GitHub API rate limit exceeded",
        429,
        "RATE_LIMITED",
      );
    }
    if (meRes.ok && meRes.data?.login) {
      authUser = mapUserProfile(meRes.data);
      if (usernames.length === 0) {
        usernames = [authUser.login];
      }
    } else if (options.viewerLogin && usernames.length === 0) {
      usernames = normalizeUsernames([options.viewerLogin]);
    }
  }

  if (usernames.length === 0) {
    throw new GitHubApiError(
      "Provide at least one valid GitHub username",
      400,
      "INVALID_REQUEST",
    );
  }

  // 2. Fetch user profiles
  const users: GitHubUserProfile[] = [];
  const missingUsers: string[] = [];
  const authLoginLower = (authUser?.login ?? options.viewerLogin)?.toLowerCase();

  await runWithConcurrency(usernames, CONCURRENCY_LIMIT, async (username) => {
    if (authUser && username.toLowerCase() === authUser.login.toLowerCase()) {
      users.push(authUser);
      return;
    }
    if (state.rateLimited) return;

    const res = await githubGet<RawGitHubUser>(
      `/users/${encodeURIComponent(username)}`,
      effectiveToken,
      fetchImpl,
      state,
    );

    if (res.ok && res.data?.login) {
      users.push(mapUserProfile(res.data));
    } else if (res.status === 404) {
      missingUsers.push(username);
    } else if (res.status === 401 && isUserToken) {
      throw new GitHubApiError(
        "GitHub token is invalid or expired",
        401,
        "UNAUTHORIZED",
      );
    }
  });

  if (users.length === 0) {
    if (state.rateLimited) {
      throw new GitHubApiError(
        "GitHub API rate limit exceeded",
        429,
        "RATE_LIMITED",
      );
    }
    throw new GitHubApiError(
      `GitHub user not found: ${missingUsers.join(", ") || usernames.join(", ")}`,
      404,
      "NOT_FOUND",
    );
  }

  // Preserve requested username order
  const orderMap = new Map(usernames.map((u, idx) => [u.toLowerCase(), idx]));
  users.sort(
    (a, b) =>
      (orderMap.get(a.login.toLowerCase()) ?? Number.MAX_SAFE_INTEGER) -
      (orderMap.get(b.login.toLowerCase()) ?? Number.MAX_SAFE_INTEGER),
  );

  // 3. Fetch repositories and deduplicate shared repos by full_name (case-insensitive)
  const repoMap = new Map<string, { raw: RawGitHubRepo; isPrivate: boolean }>();
  const maxRepoPages = hasAuthToken ? 3 : 2;

  await runWithConcurrency(users, CONCURRENCY_LIMIT, async (user) => {
    if (state.rateLimited) return;

    const isViewer =
      includePrivate &&
      authLoginLower !== undefined &&
      user.login.toLowerCase() === authLoginLower;

    for (let page = 1; page <= maxRepoPages; page += 1) {
      if (state.rateLimited) break;

      const endpoint = isViewer
        ? `/user/repos?visibility=all&affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100&page=${page}`
        : `/users/${encodeURIComponent(user.login)}/repos?type=owner&sort=pushed&per_page=100&page=${page}`;

      const res = await githubGet<RawGitHubRepo[]>(
        endpoint,
        effectiveToken,
        fetchImpl,
        state,
      );

      if (!res.ok || !Array.isArray(res.data)) {
        break;
      }

      for (const raw of res.data) {
        if (!raw?.full_name) continue;
        const key = raw.full_name.toLowerCase();
        if (!repoMap.has(key)) {
          repoMap.set(key, { raw, isPrivate: Boolean(raw.private) });
        }
      }

      if (res.data.length < 100) {
        break;
      }

      // Stop paginating if the oldest repo on this page was pushed well before the target year
      const lastPushedYear = parseYearFromIso(
        res.data[res.data.length - 1]?.pushed_at,
      );
      if (lastPushedYear !== null && lastPushedYear < req.year - 1) {
        break;
      }
    }
  });

  const publicTeamScan = users.length > 1 && !includePrivate;
  const sharedRepoAuthors = new Map<string, string[]>();
  if (publicTeamScan && !state.rateLimited) {
    const shared = await discoverSharedRepos(
      users, req.year, new Set(repoMap.keys()), hasAuthToken ? 5 : 2, effectiveToken, fetchImpl, state,
    );
    for (const { raw, authors } of shared) {
      const key = raw.full_name.toLowerCase();
      if (repoMap.has(key)) continue;
      repoMap.set(key, { raw, isPrivate: false });
      sharedRepoAuthors.set(key, authors);
    }
  }

  // Build repo summaries (mark private repos with isPrivate: true while staying
  // structurally compatible with GitHubRepoSummary in src/lib/types.ts)
  let privateRepoCount = 0;
  const repoEntries: Array<{
    summary: GitHubRepoSummary & { isPrivate?: boolean };
    isPrivate: boolean;
  }> = [];

  for (const { raw, isPrivate } of repoMap.values()) {
    if (isPrivate) privateRepoCount += 1;
    const owner = raw.owner?.login ?? raw.full_name.split("/")[0] ?? "";
    repoEntries.push({
      isPrivate,
      summary: {
        fullName: raw.full_name,
        name: raw.name,
        owner,
        description: raw.description ?? null,
        language: raw.language ?? null,
        stars: Number.isFinite(raw.stargazers_count)
          ? Number(raw.stargazers_count)
          : 0,
        forks: Number.isFinite(raw.forks_count) ? Number(raw.forks_count) : 0,
        createdAt: raw.created_at ?? "",
        pushedAt: raw.pushed_at ?? raw.created_at ?? "",
        topics: Array.isArray(raw.topics) ? raw.topics : [],
        isFork: Boolean(raw.fork),
        homepage: raw.homepage || null,
        htmlUrl: raw.html_url ?? `https://github.com/${raw.full_name}`,
        commitsInYear: 0,
        monthlyCommits: createEmptyMonthlyCounts(),
        ...(isPrivate ? { isPrivate: true } : {}),
      },
    });
  }

  // 4. Select candidate repos that could have commits in req.year
  const candidateRepos = repoEntries
    .map((e) => e.summary)
    .filter((repo) => {
      const createdYear = parseYearFromIso(repo.createdAt);
      const pushedYear = parseYearFromIso(repo.pushedAt);
      if (createdYear !== null && createdYear > req.year) return false;
      if (pushedYear !== null && pushedYear < req.year) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.isFork !== b.isFork) return a.isFork ? 1 : -1;
      const pushedDiff =
        (Date.parse(b.pushedAt) || 0) - (Date.parse(a.pushedAt) || 0);
      if (pushedDiff !== 0) return pushedDiff;
      return b.stars - a.stars || a.fullName.localeCompare(b.fullName);
    });

  const maxCommitScans = hasAuthToken ? 30 : 12;
  const maxCommitPages = hasAuthToken ? 5 : 2;
  const singleAuthorLogin = users.length === 1 ? users[0].login : null;
  const scanPlans: Array<{ repo: GitHubRepoSummary; author: string | null }> = [];
  const reposToScan: GitHubRepoSummary[] = [];
  for (const repo of [...candidateRepos].sort((a, b) =>
    Number(sharedRepoAuthors.has(b.fullName.toLowerCase())) -
    Number(sharedRepoAuthors.has(a.fullName.toLowerCase())),
  )) {
    const authors = sharedRepoAuthors.get(repo.fullName.toLowerCase()) ?? [singleAuthorLogin];
    if (scanPlans.length + authors.length > maxCommitScans) continue;
    reposToScan.push(repo);
    scanPlans.push(...authors.map((author) => ({ repo, author })));
  }
  const skippedCandidateRepos = Math.max(
    0,
    candidateRepos.length - reposToScan.length,
  );

  const requestedLoginSet = new Set(users.map((u) => u.login.toLowerCase()));

  const since = `${req.year}-01-01T00:00:00Z`;
  const until = `${req.year}-12-31T23:59:59Z`;

  const seenShas = new Set<string>();
  const activeDays = new Set<string>();
  const globalMonthly = createEmptyMonthlyCounts();
  const truncatedCommitRepos = new Set<string>();
  const commitsByRepo = new Map<string, ScannedCommit[]>();

  // 5. Fetch yearly/monthly commit activity per candidate repository
  await runWithConcurrency(scanPlans, CONCURRENCY_LIMIT, async ({ repo, author: filterAuthor }) => {
    if (state.rateLimited) return;
    if (state.rateLimitRemaining !== null && state.rateLimitRemaining <= 2) {
      state.rateLimited = true;
      return;
    }

    const authorParam = filterAuthor
      ? `&author=${encodeURIComponent(filterAuthor)}`
      : "";
    const commits = commitsByRepo.get(repo.fullName) ?? [];
    commitsByRepo.set(repo.fullName, commits);

    for (let page = 1; page <= maxCommitPages; page += 1) {
      if (state.rateLimited) break;
      if (state.rateLimitRemaining !== null && state.rateLimitRemaining <= 2) {
        state.rateLimited = true;
        break;
      }

      const path = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/commits?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}&per_page=100&page=${page}${authorParam}`;

      const res = await githubGet<RawGitHubCommit[]>(
        path,
        effectiveToken,
        fetchImpl,
        state,
      );

      // 409 = empty repository, 404/403 = inaccessible repo
      if (!res.ok || !Array.isArray(res.data)) {
        break;
      }

      for (const item of res.data) {
        if (!item?.sha) continue;
        const author = singleAuthorLogin?.toLowerCase() ?? item.author?.login?.toLowerCase();
        if (!author || !requestedLoginSet.has(author)) continue;
        if (filterAuthor && filterAuthor.toLowerCase() !== author) continue;

        const dateStr = item.commit?.author?.date ?? item.commit?.committer?.date;
        if (!dateStr) continue;
        const date = new Date(dateStr);
        if (date.getUTCFullYear() !== req.year) continue;
        commits.push({ sha: item.sha, author, date });
      }

      if (res.data.length < 100) {
        break;
      }
      if (page === maxCommitPages) {
        truncatedCommitRepos.add(repo.fullName);
      }
    }
  });

  for (const repo of reposToScan) {
    const contributors = new Map<string, number>();
    for (const { sha, author, date } of commitsByRepo.get(repo.fullName) ?? []) {
      if (seenShas.has(sha)) continue;
      seenShas.add(sha);

      const monthIndex = date.getUTCMonth();
      repo.monthlyCommits[monthIndex] += 1;
      repo.commitsInYear += 1;
      contributors.set(author, (contributors.get(author) ?? 0) + 1);
      globalMonthly[monthIndex] += 1;
      activeDays.add(date.toISOString().slice(0, 10));
    }
    if (contributors.size > 0) repo.commitsByContributor = Object.fromEntries(contributors);
  }

  // 6. Aggregate languages & sort repos
  const repos = repoEntries.map((e) => e.summary);
  repos.sort((a, b) => {
    if (b.commitsInYear !== a.commitsInYear) {
      return b.commitsInYear - a.commitsInYear;
    }
    if (b.stars !== a.stars) {
      return b.stars - a.stars;
    }
    return (Date.parse(b.pushedAt) || 0) - (Date.parse(a.pushedAt) || 0);
  });

  const langMap = new Map<string, { repos: number; commits: number }>();
  for (const repo of repos) {
    if (!repo.language) continue;
    const existing = langMap.get(repo.language) ?? { repos: 0, commits: 0 };
    existing.repos += 1;
    existing.commits += repo.commitsInYear;
    langMap.set(repo.language, existing);
  }

  const languageBreakdown: LanguageStat[] = Array.from(langMap.entries())
    .map(([language, stats]) => ({
      language,
      repos: stats.repos,
      commits: stats.commits,
    }))
    .sort((a, b) => {
      if (b.commits !== a.commits) return b.commits - a.commits;
      if (b.repos !== a.repos) return b.repos - a.repos;
      return a.language.localeCompare(b.language);
    });

  const totalCommits = globalMonthly.reduce((sum, n) => sum + n, 0);

  const coverageNote = buildCoverageNote({
    language: req.language,
    privateRepoCount,
    missingUsers,
    skippedCandidateRepos,
    truncatedCommitRepos: truncatedCommitRepos.size,
    scannedRepoCount: reposToScan.length,
    rateLimited: state.rateLimited,
    publicTeamScan,
  });

  const evidence: GitHubEvidence = {
    year: req.year,
    users,
    repos,
    totalCommits,
    monthlyCommits: globalMonthly,
    languageBreakdown,
    activeDaysEstimate: activeDays.size,
    rateLimited: state.rateLimited,
    ...(coverageNote ? { coverageNote } : {}),
  };

  if (cacheKey && !evidence.rateLimited) {
    writeToCache(cacheKey, evidence, nowFn());
  }

  return evidence;
}
