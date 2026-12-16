import { EXAMPLE_EVIDENCE } from "./example-script";
import type { GitHubEvidence, WrappedRequest } from "./types";

/**
 * Fetches public GitHub profiles, repositories, and yearly commit activity
 * for one or more usernames.
 *
 * Owned by: feat/github-ingestion
 */
export async function fetchGitHubEvidence(
  req: WrappedRequest,
): Promise<GitHubEvidence> {
  return {
    ...EXAMPLE_EVIDENCE,
    year: req.year,
    coverageNote: "Skeleton stub — replace in feat/github-ingestion",
  };
}
