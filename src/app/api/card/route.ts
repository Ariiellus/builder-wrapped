import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import { NextResponse } from "next/server";
import { validateStoryScript } from "@/lib/validate";
import type { StoryScript } from "@/lib/types";

export const runtime = "edge";

/** Server fallback. Browser downloads use the full canvas renderer. */
export async function POST(request: Request) {
  try {
    const payload = await request.text();
    if (payload.length > 200_000) return NextResponse.json({ error: "Story is too large" }, { status: 413 });
    const script = JSON.parse(payload) as StoryScript;
    const validation = validateStoryScript(script);
    if (!validation.ok) {
      return NextResponse.json(
        { error: "Invalid StoryScript", details: validation.errors },
        { status: 400 },
      );
    }
    const summary = script.scenes[script.scenes.length - 1];
    if (summary.kind !== "summary") return NextResponse.json({ error: "Missing summary" }, { status: 400 });
    return new ImageResponse(
      h("div", { style: { display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#f6f5ef", color: "#1b182c", padding: "100px 85px", fontFamily: "sans-serif" } },
        h("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 36 } }, h("span", {}, "BUILDER WRAPPED"), h("span", {}, script.year)),
        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "center", marginTop: 100, marginBottom: 90, width: 180, height: 180, borderRadius: 90, background: "#d4fc51", fontSize: 110, color: "#5a2bde" } }, "✳"),
        h("div", { style: { display: "flex", flexDirection: "column", fontSize: 112, fontWeight: 800, lineHeight: 1.05, letterSpacing: -5 } }, ...summary.title.map((line, index) => h("span", { key: index }, line))),
        h("div", { style: { fontSize: 38, marginTop: 40, marginBottom: 90 } }, script.creator),
        ...summary.rows.map(([label, value], index) => h("div", { key: index, style: { display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "2px solid #1b182c", padding: "26px 0", gap: 24 } }, h("span", { style: { fontSize: 40, maxWidth: 600 } }, label), h("span", { style: { fontSize: 60, fontWeight: 700 } }, value))),
        h("div", { style: { display: "flex", marginTop: "auto", borderRadius: 16, background: "#d4fc51", padding: "24px 30px", fontSize: 32 } }, summary.note),
      ),
      { width: 1080, height: 1920, headers: { "Content-Disposition": 'attachment; filename="card.png"', "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
