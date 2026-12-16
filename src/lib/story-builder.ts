import { EXAMPLE_SCRIPT } from "./example-script";
import type { GitHubEvidence, StoryScript, WrappedRequest } from "./types";

/**
 * Converts normalized GitHubEvidence into a validated Builder Wrapped StoryScript.
 *
 * Owned by: feat/story-builder
 */
export function buildStoryScript(
  evidence: GitHubEvidence,
  req: WrappedRequest,
): StoryScript {
  const creator =
    evidence.users.length > 0
      ? evidence.users.map((u) => u.name || u.login).join(" + ")
      : req.usernames.join(" + ") || EXAMPLE_SCRIPT.creator;

  return {
    ...EXAMPLE_SCRIPT,
    language: req.language,
    creator,
    year: String(req.year),
    period:
      req.language === "en"
        ? `Jan — Dec ${req.year}`
        : `Ene — dic ${req.year}`,
  };
}
