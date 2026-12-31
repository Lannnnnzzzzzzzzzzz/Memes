import { NextRequest, NextResponse } from "next/server";
import { lookup } from "dns/promises";
import { isIP } from "net";
import { auth } from "../../auth";
import { ModelProvider } from "@/app/constant";
import {
  SearchProvider,
  SearchResult,
  buildSearxngUrl,
  isSearchConfigured,
  normalizeExaResults,
  normalizeSearxngResults,
  normalizeTavilyResults,
  searchProviderPlan,
  buildWebContextFrame,
} from "@/app/utils/memes-search";

// Memes: serverless web search (SearXNG/Exa/Tavily) + URL reading, SSRF guard.
// Env: SEARCH_PROVIDER=searxng|exa|tavily (default exa, or searxng when only
// SEARXNG_URL is set), SEARXNG_URL + optional SEARXNG_TOKEN for self-hosted
// SearXNG, SEARCH_API_KEY for Exa/Tavily (also the fallback when SearXNG
// fails; SEARCH_FALLBACK_PROVIDER=tavily picks Tavily instead of Exa).
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_URLS = 3;
const MAX_BYTES = 200_000;
const MAX_CHARS = 8_000;

function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    return (
      v === "::1" ||
      v.startsWith("fe80") ||
      v.startsWith("fc") ||
      v.startsWith("fd") ||
      v.startsWith("::ffff:127.") ||
      v.startsWith("::ffff:10.") ||
      v.startsWith("::ffff:192.168.")
    );
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("protocol");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("host");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error("private ip");
  } else {
    const addrs = await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
      throw new Error("private dns");
    }
  }
  return url;
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CHARS);
}

async function readUrl(raw: string) {
  let url = await assertPublicUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { "user-agent": "Memes/1.0 (+url-reader)" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("redirect");
      url = await assertPublicUrl(new URL(loc, url).toString());
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const text = htmlToText(buf.subarray(0, MAX_BYTES).toString("utf-8"));
    return { url: url.toString(), text };
  }
  throw new Error("too many redirects");
}

async function searchWith(
  provider: SearchProvider,
  query: string,
): Promise<SearchResult[]> {
  if (provider === "searxng") {
    const base = process.env.SEARXNG_URL?.trim();
    if (!base) throw new Error("SEARXNG_URL kosong");
    const token = process.env.SEARXNG_TOKEN?.trim();
    let res: Response;
    try {
      res = await fetch(buildSearxngUrl(base, query), {
        headers: {
          accept: "application/json",
          "user-agent": "Memes/1.0 (+web-search)",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e: any) {
      throw new Error(`searxng tidak terjangkau (${e.message})`);
    }
    if (!res.ok) throw new Error(`searxng tidak terjangkau (HTTP ${res.status})`);
    return normalizeSearxngResults(await res.json().catch(() => null));
  }
  const key = process.env.SEARCH_API_KEY;
  if (!key) throw new Error("SEARCH_API_KEY kosong");
  if (provider === "tavily") {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: 5, include_answer: false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`tavily HTTP ${res.status}`);
    return normalizeTavilyResults(await res.json());
  }
  const res = await fetch("https://api.exa.ai/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify({ query, numResults: 5, contents: { text: { maxCharacters: 1500 } } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`exa HTTP ${res.status}`);
  return normalizeExaResults(await res.json());
}

async function webSearch(query: string): Promise<SearchResult[] | null> {
  const plan = searchProviderPlan(process.env);
  if (!plan.length) return null;
  const errors: string[] = [];
  for (const provider of plan) {
    try {
      const results = await searchWith(provider, query);
      if (results.length) return results;
      errors.push(`${provider}: tidak ada hasil`);
    } catch (e: any) {
      errors.push(e.message);
    }
  }
  // Every provider answered with zero results: that is a valid empty search.
  if (errors.every((e) => e.endsWith("tidak ada hasil"))) return [];
  throw new Error(errors.join("; "));
}

export async function POST(req: NextRequest) {
  const authResult = auth(req, ModelProvider.GPT);
  if (authResult.error) return NextResponse.json(authResult, { status: 401 });
  const body = await req.json().catch(() => ({}));

  // Memes tool call execution: model asks, Memes runs it here.
  if (body.check) {
    return NextResponse.json({
      searchConfigured: isSearchConfigured(process.env),
    });
  }
  if (body.tool === "web_search") {
    const q = String(body.query ?? "").slice(0, 500).trim();
    if (!q) {
      return NextResponse.json({
        content: "web_search gagal: query kosong",
        sources: [],
        searchConfigured: isSearchConfigured(process.env),
      });
    }
    try {
      const results = await webSearch(q);
      if (results === null) {
        return NextResponse.json({
          content:
            "web_search tidak tersedia: provider search belum dikonfigurasi di server Memes (SEARXNG_URL / SEARCH_API_KEY kosong).",
          sources: [],
          searchConfigured: false,
        });
      }
      const sources = results.map((r) => ({ title: r.title, url: r.url }));
      const content = results.length
        ? results
            .map((r, i) => `${i + 1}. [${r.title}](${r.url})\n${r.text}`)
            .join("\n\n")
        : `Tidak ada hasil untuk query: ${q}`;
      return NextResponse.json({
        content,
        sources,
        searchConfigured: true,
      });
    } catch (e: any) {
      return NextResponse.json({
        content: `web_search gagal: ${e.message}`,
        sources: [],
        searchConfigured: isSearchConfigured(process.env),
      });
    }
  }
  if (body.tool === "read_url") {
    const raw = String(body.url ?? "").slice(0, 2000).trim();
    try {
      const page = await readUrl(raw);
      return NextResponse.json({
        content: `Isi halaman ${page.url}:\n${page.text}`,
        sources: [{ title: page.url, url: page.url }],
        searchConfigured: isSearchConfigured(process.env),
      });
    } catch (e: any) {
      return NextResponse.json({
        content: `read_url gagal untuk ${raw}: ${e.message}`,
        sources: [],
        searchConfigured: isSearchConfigured(process.env),
      });
    }
  }
  const query = String(body.query ?? "").slice(0, 500);
  const urls: string[] = Array.isArray(body.urls) ? body.urls.slice(0, MAX_URLS) : [];
  const parts: string[] = [];
  const sources: { title: string; url: string }[] = [];

  if (body.search && query) {
    try {
      const results = await webSearch(query);
      if (results === null) {
        return NextResponse.json({ context: "", sources, searchConfigured: false });
      }
      for (const r of results) {
        sources.push({ title: r.title, url: r.url });
        parts.push(`[${r.title}](${r.url})\n${r.text}`);
      }
    } catch (e: any) {
      parts.push(`(pencarian web gagal: ${e.message})`);
    }
  }
  for (const u of urls) {
    try {
      const page = await readUrl(u);
      sources.push({ title: page.url, url: page.url });
      parts.push(`Isi halaman ${page.url}:\n${page.text}`);
    } catch (e: any) {
      parts.push(`(gagal membaca ${u}: ${e.message})`);
    }
  }
  const context = buildWebContextFrame(parts);
  return NextResponse.json({ context, sources, searchConfigured: isSearchConfigured(process.env) });
}
