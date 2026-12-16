import type { StoryScript, WrappedRequest } from "./types";

/**
 * Client-side export utilities for card.png, offline story.html, vertical video, and share URLs.
 *
 * Owned by: feat/story-player-export
 */
export function buildShareUrl(origin: string, req: WrappedRequest): string {
  const url = new URL("/", origin);
  if (req.usernames.length > 0) {
    url.searchParams.set("users", req.usernames.join(","));
  }
  url.searchParams.set("year", String(req.year));
  url.searchParams.set("lang", req.language);
  return url.toString();
}

export async function downloadCardPng(_script: StoryScript): Promise<void> {
  throw new Error("downloadCardPng is implemented in feat/story-player-export");
}

export async function downloadStoryHtml(_script: StoryScript): Promise<void> {
  throw new Error("downloadStoryHtml is implemented in feat/story-player-export");
}
