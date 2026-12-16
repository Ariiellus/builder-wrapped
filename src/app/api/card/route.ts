import { NextResponse } from "next/server";
import { validateStoryScript } from "@/lib/validate";
import type { StoryScript } from "@/lib/types";

/**
 * Validates and prepares summary card payload / OG metadata.
 *
 * Owned by: feat/story-player-export
 */
export async function POST(request: Request) {
  try {
    const script = (await request.json()) as StoryScript;
    const validation = validateStoryScript(script);
    if (!validation.ok) {
      return NextResponse.json(
        { error: "Invalid StoryScript", details: validation.errors },
        { status: 400 },
      );
    }
    const summary = script.scenes[script.scenes.length - 1];
    return NextResponse.json({
      ok: true,
      creator: script.creator,
      year: script.year,
      summary,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
