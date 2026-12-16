import { describe, expect, it } from "vitest";
import { EXAMPLE_EVIDENCE } from "../example-script";
import { buildStoryScript } from "../story-builder";
import type { GitHubEvidence, WrappedRequest } from "../types";
import { validateStoryScript } from "../validate";

const request: WrappedRequest = { usernames: ["Ada"], year: 2025, language: "en" };
const builder = (login: string, name: string | null = null) => ({
  ...EXAMPLE_EVIDENCE.users[0], login, name,
});
const repo: GitHubEvidence["repos"][number] = {
  ...EXAMPLE_EVIDENCE.repos[0],
  owner: "ada",
  fullName: "ada/large",
  name: "large",
  description: "A project with more commits",
  commitsInYear: 12,
  commitsByContributor: { ada: 12 },
  monthlyCommits: [0, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0],
};
const evidence: GitHubEvidence = {
  ...EXAMPLE_EVIDENCE,
  users: [{ ...EXAMPLE_EVIDENCE.users[0], login: "ada", name: "Ada Lovelace" }],
  repos: [
    { ...repo, fullName: "ada/small", name: "small", description: null, commitsInYear: 3, commitsByContributor: { ada: 3 }, monthlyCommits: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    repo,
  ],
  totalCommits: 15,
  monthlyCommits: [3, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0],
  languageBreakdown: [{ language: "TypeScript", repos: 2, commits: 15 }],
  activeDaysEstimate: 7,
  rateLimited: false,
};

describe("buildStoryScript", () => {
  it.each([
    ["en", "Jan — Dec 2025", "repositories", "June led the year", "Estimated active days"],
    ["es", "Ene — dic 2025", "repositorios", "Junio lideró el año", "Días activos estimados"],
  ] as const)("builds a valid single-builder story in %s", (language, period, repositories, headline, activeDays) => {
    const original = structuredClone(evidence);
    const req = { ...request, language };
    const script = buildStoryScript(evidence, req);

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script).toMatchObject({ language, year: "2025", period, creator: "Ada Lovelace" });
    expect(script.intro).toBe(`2 ${repositories}`);
    expect(script.groups[0].projects.map(([name]) => name)).toEqual(["large", "small"]);
    expect(script.scenes.map(({ kind }) => kind)).toEqual(["months", "rank", "orbit", "burst", "summary"]);
    expect(script.scenes[0]).toMatchObject({ value: 15, series: evidence.monthlyCommits, headline });
    expect(script.scenes[1]).toMatchObject({ value: 15, rows: [["large", 12], ["small", 3]] });
    expect(script.scenes.at(-1)).toMatchObject({
      kind: "summary",
      rows: [[language === "en" ? "Repositories" : "Repositorios", "2"], ["Commits", "15"], [activeDays, "7"], [language === "en" ? "Builders" : "Personas", "1"]],
    });
    expect(evidence).toEqual(original);
    expect(buildStoryScript(evidence, req)).toEqual(script);
  });

  it("compares builders by author even when they commit in someone else's repository", () => {
    const script = buildStoryScript({
      ...evidence,
      users: [...evidence.users, builder("Grace")],
      repos: [...evidence.repos, { ...repo, owner: "org", fullName: "org/compiler", name: "compiler", commitsInYear: 21, commitsByContributor: { grace: 21 } }],
      totalCommits: 36,
      rateLimited: true,
    }, { ...request, usernames: ["Ada", "Grace"] });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.creator).toBe("Ada Lovelace + Grace");
    expect(script.scenes.find((scene) => scene.kind === "balance")).toMatchObject({
      rows: [["Grace", "21"], ["ada", "15"]],
      caption: "Recorded commits by author",
      note: "Coverage is partial",
    });
    expect(script.scenes[0]).toMatchObject({ value: 15, caption: "Monthly data may be incomplete" });
    expect(script.scenes.find((scene) => scene.kind === "orbit")).toMatchObject({
      caption: "GitHub coverage is partial",
    });
  });

  it("includes all builders in comparisons with more than two", () => {
    const script = buildStoryScript({
      ...evidence,
      users: [...evidence.users, builder("Grace"), builder("Linus"), builder("Margaret"), builder("Katherine")],
      repos: [
        ...evidence.repos,
        { ...repo, owner: "Grace", fullName: "Grace/compiler", name: "compiler", commitsInYear: 10, commitsByContributor: { grace: 10 } },
        { ...repo, owner: "Linus", fullName: "Linus/kernel", name: "kernel", commitsInYear: 8, commitsByContributor: { linus: 8 } },
      ],
    }, { ...request, language: "es", usernames: ["Linus", "Ada", "Grace", "Margaret", "Katherine"] });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.scenes.find((scene) => scene.kind === "balance")).toMatchObject({
      rows: [["ada", "15"], ["Grace", "10"], ["Linus", "8"], ["Margaret", "0"], ["Katherine", "0"]],
    });
  });

  it("does not count an unresolved username as a builder", () => {
    const script = buildStoryScript(evidence, { ...request, usernames: ["ADA", "Missing"] });
    expect(script.creator).toBe("Ada Lovelace");
    expect(script.scenes.some(({ kind }) => kind === "balance")).toBe(false);
    expect(script.scenes.at(-1)).toMatchObject({ rows: expect.arrayContaining([["Builders", "1"]]) });
  });

  it("groups ranked repositories and keeps clipped names globally unique", () => {
    const base = "an-extraordinarily-long-repository-name";
    const script = buildStoryScript({
      ...evidence,
      repos: Array.from({ length: 12 }, (_, index) => ({
        ...repo,
        fullName: `ada/${base}-${index}`,
        name: `${index % 2 === 0 ? base : base.toUpperCase()}-${index}`,
        description: "A description that is considerably too long to present on one line",
        commitsInYear: index,
      })),
    }, request);

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.groups.map((group) => group.projects.length)).toEqual([5, 5]);
    const projects = script.groups.flatMap((group) => group.projects);
    expect(new Set(projects.map(([name]) => name.toLowerCase())).size).toBe(10);
    expect(projects.every(([name, description]) => name.length <= 23 && description.length <= 37)).toBe(true);
    expect(script.scenes.find((scene) => scene.kind === "rank")).toMatchObject({
      rows: projects.slice(0, 5).map(([name], index) => [name, 11 - index]),
    });
    expect(script.intro).toBe("12 repositories");
    expect(script.scenes.at(-1)).toMatchObject({
      rows: expect.arrayContaining([["Repositories", "12"]]),
      note: "2 more repositories not shown",
    });
  });

  it("only gives team story chapters and summary counts to repositories with recorded commits", () => {
    const script = buildStoryScript({
      ...evidence,
      users: [...evidence.users, { ...evidence.users[0], login: "grace", name: "Grace Hopper" }],
      repos: [
        { ...repo, commitsInYear: 1 },
        ...Array.from({ length: 30 }, (_, i) => ({ ...repo, name: `unscanned-${i}`, commitsInYear: 0 })),
      ],
      totalCommits: 1,
      activeDaysEstimate: 1,
      monthlyCommits: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    }, { ...request, usernames: ["ada", "grace"] });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.intro).toBe("1 repository");
    expect(script.groups.flatMap(({ projects }) => projects.map(([name]) => name))).toEqual(["large"]);
    expect(script.scenes[0]).toMatchObject({ note: "1 commit in January" });
    expect(script.scenes.find(({ kind }) => kind === "orbit")).toMatchObject({ value: 1, unit: "repository" });
    expect(script.scenes.find(({ kind }) => kind === "burst")).toMatchObject({ value: "1", unit: "active day" });
    expect(script.scenes.at(-1)).toMatchObject({
      rows: [["Repos with recorded commits", "1"], ["Recorded commits", "1"], ["Estimated active days", "1"], ["Builders", "2"]],
    });
  });

  it("reports an empty year without inventing a repository or a peak month", () => {
    const script = buildStoryScript({
      ...evidence,
      repos: [],
      totalCommits: 0,
      monthlyCommits: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      activeDaysEstimate: 0,
    }, { ...request, language: "es" });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.groups[0].projects).toEqual([["Sin repositorios", "No se encontraron repositorios"]]);
    expect(script.scenes[0]).toMatchObject({ kind: "months", value: 0, headline: "Sin commits registrados" });
    expect(script.scenes[1]).toMatchObject({ kind: "rank", value: 0, rows: [["Sin repositorios", 0]] });
    expect(script.scenes.at(-1)).toMatchObject({
      rows: [["Repositorios", "0"], ["Commits", "0"], ["Días activos estimados", "0"], ["Personas", "1"]],
    });
  });

  it.each([
    ["en", "Partial GitHub data", "No repository data"],
    ["es", "Datos parciales de GitHub", "Sin datos de repositorios"],
  ] as const)("labels rate-limited data in the %s story, including in shared stories and cards", (language, label, empty) => {
    const script = buildStoryScript({
      ...evidence,
      repos: [],
      totalCommits: 0,
      monthlyCommits: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      activeDaysEstimate: 0,
      rateLimited: true,
    }, { ...request, language });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.intro2).toBe(label);
    expect(script.groups[0].projects).toEqual([[empty, label]]);
    expect(script.scenes.at(-1)).toMatchObject({ kind: "summary", note: label });
  });

  it.each([
    ["en", "Partial GitHub data"],
    ["es", "Datos parciales de GitHub"],
  ] as const)("labels incomplete upstream data in the %s summary card", (language, label) => {
    const script = buildStoryScript({ ...evidence, upstreamIncomplete: true }, { ...request, language });

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.scenes.at(-1)).toMatchObject({
      kind: "summary",
      rows: expect.arrayContaining([["Commits", "15"]]),
      note: label,
    });
  });

  it("validates with sparse activity and zero-commit repositories", () => {
    const script = buildStoryScript({
      ...evidence,
      repos: [{ ...repo, commitsInYear: 0 }],
      monthlyCommits: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
      totalCommits: 1,
    }, request);

    expect(validateStoryScript(script)).toEqual({ ok: true });
    expect(script.scenes[0]).toMatchObject({ kind: "months", value: 1, headline: "December led the year" });
    expect(script.scenes[1]).toMatchObject({ kind: "rank", value: 0, rows: [["large", 0]] });
  });

  it("validates a mixed input with private and public repository metadata", () => {
    const repos = [
      { ...evidence.repos[0], visibility: "private" },
      { ...evidence.repos[1], visibility: "public" },
    ];
    const script = buildStoryScript({ ...evidence, repos }, request);

    expect(validateStoryScript(script)).toEqual({ ok: true });
  });
});
