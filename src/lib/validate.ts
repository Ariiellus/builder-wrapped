import type { StoryScript } from "./types";

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isStringPair = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every(isNonEmptyString);

const SCENE_KINDS = new Set([
  "months",
  "rank",
  "orbit",
  "receipt",
  "balance",
  "burst",
  "summary",
]);

const REQUIRED_TEXT_FIELDS: Record<string, string[]> = {
  months: ["unit", "headline", "caption", "note"],
  rank: ["unit", "headline", "suffix"],
  orbit: ["unit", "headline", "caption"],
  receipt: ["headline", "value", "note"],
  balance: ["headline", "caption", "note"],
  burst: ["value", "unit", "caption", "note"],
  summary: ["note"],
};

export type ValidationResult =
  | { ok: true }
  | { ok: false; errors: string[] };

export function validateStoryScript(script: unknown): ValidationResult {
  const errors: string[] = [];
  if (!script || typeof script !== "object") {
    return { ok: false, errors: ["Script must be an object"] };
  }

  const d = script as Partial<StoryScript>;

  if (d.language !== "es" && d.language !== "en") {
    errors.push("language must be 'es' or 'en'");
  }
  if (![d.creator, d.year, d.period, d.intro, d.intro2].every(isNonEmptyString)) {
    errors.push("Missing creator, year, period, intro, or intro2 text");
  }
  if (!Array.isArray(d.groups) || d.groups.length === 0) {
    errors.push("Provide at least one project group");
  }
  if (!Array.isArray(d.scenes) || d.scenes.length === 0) {
    errors.push("Provide at least one scene");
  } else if (d.scenes[d.scenes.length - 1]?.kind !== "summary") {
    errors.push("Final scene must have kind 'summary'");
  }

  const seenProjectNames = new Set<string>();
  if (Array.isArray(d.groups)) {
    d.groups.forEach((group, groupIdx) => {
      if (
        !isStringPair(group?.title) ||
        !Array.isArray(group?.projects) ||
        group.projects.length < 1 ||
        group.projects.length > 5 ||
        !group.projects.every(isStringPair)
      ) {
        errors.push(
          `Group ${groupIdx + 1}: use a two-line title and 1–5 [name, description] pairs`,
        );
        return;
      }
      for (const [name] of group.projects) {
        const normalized = name.trim().toLowerCase();
        if (seenProjectNames.has(normalized)) {
          errors.push(`Duplicate project name: ${name}`);
        }
        seenProjectNames.add(normalized);
      }
    });
  }

  if (Array.isArray(d.scenes)) {
    d.scenes.forEach((scene, sceneIdx) => {
      const s = scene as unknown as Record<string, unknown>;
      const kind = typeof s?.kind === "string" ? s.kind : "";
      if (!SCENE_KINDS.has(kind)) {
        errors.push(`Scene ${sceneIdx + 1}: unexpected kind '${kind}'`);
        return;
      }
      if (
        ["summary", "receipt", "balance", "burst"].includes(kind) &&
        !isStringPair(s.title)
      ) {
        errors.push(`Scene ${sceneIdx + 1} (${kind}): missing two-line title`);
      }
      if (kind === "months") {
        const series = s.series;
        if (
          !Array.isArray(series) ||
          series.length !== 12 ||
          !series.every((n) => Number.isInteger(n) && n >= 0) ||
          series.reduce((acc, n) => acc + n, 0) !== s.value
        ) {
          errors.push(
            `Scene ${sceneIdx + 1} (months): series must be 12 non-negative integers summing to value`,
          );
        }
      }
      if (["rank", "months", "orbit"].includes(kind)) {
        if (typeof s.value !== "number" || !Number.isFinite(s.value) || s.value < 0) {
          errors.push(`Scene ${sceneIdx + 1} (${kind}): expected non-negative numeric value`);
        }
      }
      if (kind === "rank") {
        const rows = s.rows;
        if (
          !Array.isArray(rows) ||
          rows.length < 1 ||
          rows.length > 5 ||
          !rows.every(
            (r) =>
              Array.isArray(r) &&
              r.length === 2 &&
              isNonEmptyString(r[0]) &&
              typeof r[1] === "number" &&
              Number.isFinite(r[1]) &&
              r[1] >= 0,
          )
        ) {
          errors.push(`Scene ${sceneIdx + 1} (rank): use 1–5 [label, number] rows`);
        }
      }
      if (["balance", "receipt", "summary"].includes(kind)) {
        const expectedLen = kind === "summary" ? 4 : 2;
        const rows = s.rows;
        if (
          !Array.isArray(rows) ||
          (kind === "balance" ? rows.length < 2 || rows.length > 5 : rows.length !== expectedLen) ||
          !rows.every(isStringPair)
        ) {
          errors.push(
            `Scene ${sceneIdx + 1} (${kind}): expected ${kind === "balance" ? "2–5" : expectedLen} [label, value] string pairs`,
          );
        }
      }
      for (const field of REQUIRED_TEXT_FIELDS[kind] ?? []) {
        if (!isNonEmptyString(s[field])) {
          errors.push(`Scene ${sceneIdx + 1} (${kind}): missing ${field}`);
        }
      }
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

export function assertValidStoryScript(script: StoryScript): void {
  const result = validateStoryScript(script);
  if (!result.ok) {
    throw new Error(`Invalid StoryScript: ${result.errors.join("; ")}`);
  }
}
