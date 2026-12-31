"use client";
import { getHeaders } from "../client/api";
import { useAccessStore } from "../store/access";

// Memes: fetch web-search / URL context from the server route.
export function extractUrls(text: string): string[] {
  return [...new Set(text.match(/https?:\/\/[^\s<>"')]+/g) ?? [])].slice(0, 3);
}

export type MemesSource = { title: string; url: string };

export async function fetchWebContext(
  content: string,
): Promise<{
  context: string;
  searchConfigured: boolean;
  sources: MemesSource[];
}> {
  const search = useAccessStore.getState().memesSearch;
  const urls = extractUrls(content);
  if (!search && urls.length === 0)
    return { context: "", searchConfigured: true, sources: [] };
  try {
    const res = await fetch("/api/memes/context", {
      method: "POST",
      headers: { "content-type": "application/json", ...getHeaders() },
      body: JSON.stringify({ query: content.slice(0, 500), search, urls }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return { context: "", searchConfigured: true, sources: [] };
    const j = await res.json();
    const sources: MemesSource[] = Array.isArray(j.sources)
      ? j.sources.filter(
          (s: any) => s && typeof s.url === "string" && s.url.length > 0,
        )
      : [];
    return {
      context: j.context ?? "",
      searchConfigured: j.searchConfigured !== false,
      sources,
    };
  } catch {
    return { context: "", searchConfigured: true, sources: [] };
  }
}
