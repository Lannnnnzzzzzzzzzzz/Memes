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

// Memes tool call: check whether a search provider is configured server-side.
export async function checkMemesSearchConfigured(): Promise<boolean> {
  try {
    const res = await fetch("/api/memes/context", {
      method: "POST",
      headers: { "content-type": "application/json", ...getHeaders() },
      body: JSON.stringify({ check: true }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const j = await res.json();
    return j.searchConfigured === true;
  } catch {
    return false;
  }
}

// Memes tool call execution: model asks, Memes runs web_search/read_url
// against SearXNG (or fallback provider) via the authenticated server route.
export async function executeMemesTool(
  name: string,
  args: Record<string, any>,
): Promise<{ content: string; sources: MemesSource[] }> {
  try {
    const res = await fetch("/api/memes/context", {
      method: "POST",
      headers: { "content-type": "application/json", ...getHeaders() },
      body: JSON.stringify({
        tool: name,
        query: typeof args.query === "string" ? args.query : "",
        url: typeof args.url === "string" ? args.url : "",
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      return {
        content: `${name} gagal: HTTP ${res.status} dari server Memes`,
        sources: [],
      };
    }
    const j = await res.json();
    const sources: MemesSource[] = Array.isArray(j.sources)
      ? j.sources.filter(
          (s: any) => s && typeof s.url === "string" && s.url.length > 0,
        )
      : [];
    return { content: String(j.content ?? ""), sources };
  } catch (e: any) {
    return { content: `${name} gagal: ${e.message}`, sources: [] };
  }
}

// Memes terminal tool: check whether SSH env is configured server-side.
// The run_command tool is only offered when the user toggle is ON and this
// returns true.
export async function checkMemesTerminalConfigured(): Promise<boolean> {
  try {
    const res = await fetch("/api/memes/terminal", {
      method: "POST",
      headers: { "content-type": "application/json", ...getHeaders() },
      body: JSON.stringify({ check: true }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const j = await res.json();
    return j.terminalConfigured === true;
  } catch {
    return false;
  }
}

// Memes terminal tool execution: only called after the user approved this
// exact command in the approval card. Same access-code auth as the context
// route (getHeaders). Server enforces the Altare service blocklist.
export async function executeMemesTerminal(
  command: string,
  purpose: string,
): Promise<{ content: string }> {
  try {
    const res = await fetch("/api/memes/terminal", {
      method: "POST",
      headers: { "content-type": "application/json", ...getHeaders() },
      body: JSON.stringify({ command, purpose }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      return {
        content: `run_command gagal: HTTP ${res.status} dari server Memes`,
      };
    }
    const j = await res.json();
    return { content: String(j.content ?? "") };
  } catch (e: any) {
    return { content: `run_command gagal: ${e.message}` };
  }
}
