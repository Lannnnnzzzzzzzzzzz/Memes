// Memes: pure helpers for serverless web search providers.
// Kept dependency-free so normalization and fallback order are unit-testable.

export type SearchProvider = "searxng" | "exa" | "tavily";

export interface SearchResult {
  title: string;
  url: string;
  text: string;
}

export interface SearchEnv {
  [key: string]: string | undefined;
  SEARCH_PROVIDER?: string;
  SEARCH_API_KEY?: string;
  SEARCH_FALLBACK_PROVIDER?: string;
  SEARXNG_URL?: string;
  SEARXNG_TOKEN?: string;
}

export const MAX_SEARCH_RESULTS = 5;
const MAX_RESULT_CHARS = 1500;

function cleanResults(
  raw: { title?: unknown; url?: unknown; text?: unknown }[],
  limit = MAX_SEARCH_RESULTS,
): SearchResult[] {
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const r of raw) {
    const url = typeof r.url === "string" ? r.url.trim() : "";
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const title =
      typeof r.title === "string" && r.title.trim() ? r.title.trim() : url;
    const text = typeof r.text === "string" ? r.text.slice(0, MAX_RESULT_CHARS) : "";
    out.push({ title, url, text });
    if (out.length >= limit) break;
  }
  return out;
}

/** Normalize a SearXNG `format=json` payload into Memes search results. */
export function normalizeSearxngResults(
  payload: any,
  limit = MAX_SEARCH_RESULTS,
): SearchResult[] {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return cleanResults(
    results.map((r: any) => ({
      title: r?.title,
      url: r?.url,
      text: r?.content ?? r?.snippet ?? "",
    })),
    limit,
  );
}

export function normalizeExaResults(payload: any): SearchResult[] {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return cleanResults(
    results.map((r: any) => ({ title: r?.title, url: r?.url, text: r?.text ?? "" })),
  );
}

export function normalizeTavilyResults(payload: any): SearchResult[] {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return cleanResults(
    results.map((r: any) => ({
      title: r?.title,
      url: r?.url,
      text: r?.content ?? "",
    })),
  );
}

/** Build the SearXNG JSON search URL from a configured base URL. */
export function buildSearxngUrl(baseUrl: string, query: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "").replace(/\/search$/i, "");
  const url = new URL(`${base}/search`);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("SEARXNG_URL harus http/https");
  }
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("language", "id-ID");
  return url.toString();
}

function asProvider(value?: string): SearchProvider | null {
  const v = (value ?? "").trim().toLowerCase();
  return v === "searxng" || v === "exa" || v === "tavily" ? v : null;
}

/**
 * Ordered list of providers to try, based on what is actually configured.
 * Primary comes from SEARCH_PROVIDER (default: searxng when only SEARXNG_URL
 * is set, otherwise exa). Remaining configured providers act as fallback,
 * so a dead SearXNG falls back to Exa/Tavily when SEARCH_API_KEY exists.
 */
export function searchProviderPlan(env: SearchEnv): SearchProvider[] {
  const hasKey = !!env.SEARCH_API_KEY?.trim();
  const hasSearxng = !!env.SEARXNG_URL?.trim();
  const available = (p: SearchProvider) =>
    p === "searxng" ? hasSearxng : hasKey;

  const primary =
    asProvider(env.SEARCH_PROVIDER) ??
    (hasSearxng && !hasKey ? "searxng" : "exa");
  const fallbackApi =
    asProvider(env.SEARCH_FALLBACK_PROVIDER) === "tavily" ? "tavily" : "exa";

  const order: SearchProvider[] = [primary];
  for (const p of ["searxng", fallbackApi, "exa", "tavily"] as SearchProvider[]) {
    if (!order.includes(p)) order.push(p);
  }
  return order.filter(available);
}

export function isSearchConfigured(env: SearchEnv): boolean {
  return searchProviderPlan(env).length > 0;
}

/**
 * Frame web-search context for the model. The search has ALREADY been run by
 * Memes (SearXNG/Exa/Tavily); the model has no tools, terminal, env, or access
 * to the user's machine, and must answer from this context with sources.
 */
export function buildWebContextFrame(parts: string[]): string {
  if (parts.length === 0) return "";
  return [
    "HASIL PENCARIAN WEB DARI MEMES (sudah dijalankan untukmu):",
    "Pencarian di bawah ini SUDAH dilakukan oleh aplikasi Memes lewat search engine-nya (SearXNG/provider lain) sebelum pesan ini dikirim kepadamu. Kamu adalah model bahasa di dalam aplikasi chat Memes. Kamu TIDAK punya tool, terminal, shell, environment variable, file system, atau akses ke mesin user, dan kamu tidak sedang menjalankannya.",
    "ATURAN WAJIB:",
    "1. Dilarang bilang tool mati, tool dilarang, tidak bisa eksekusi, atau sejenisnya.",
    "2. Dilarang meminta user menjalankan perintah, script, env, curl, atau mengirim output terminal apa pun.",
    "3. Jawab pertanyaan user dari hasil pencarian di bawah ini. Cantumkan sumbernya sebagai link markdown klik-able, misalnya [Judul](https://contoh.com).",
    "4. Bila hasil pencarian belum cukup menjawab, sebutkan bagian mana yang belum ketemu, lalu sarankan pertanyaan lanjutan yang bisa user tanyakan di chat ini. Bukan perintah terminal.",
    "5. Jangan mengarang fakta di luar hasil pencarian untuk hal yang ditanyakan dari web.",
    "",
    "--- HASIL PENCARIAN ---",
    parts.join("\n\n---\n\n"),
    "--- AKHIR HASIL PENCARIAN ---",
  ].join("\n");
}
