// Memes: tool call web search. Model polos, Memes yang menyediakan tool.
// Model meminta web_search/read_url, Memes mengeksekusi ke SearXNG
// (atau provider cadangan), hasil tool dikembalikan ke model.

export const MAX_TOOL_ROUNDS = 4;

export const MEMES_WEB_TOOLS = [
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Cari informasi di web lewat search engine Memes (SearXNG). Pakai bila butuh info terbaru, fakta dari web, scope/reward program bug bounty, atau hal di luar pengetahuanmu. Hasil berisi judul, URL, dan cuplikan; cantumkan sumbernya di jawaban.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Kata kunci pencarian, spesifik dan singkat.",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_url",
      description:
        "Baca isi satu halaman web publik dari URL. Pakai untuk membaca halaman program/dokumentasi yang URL-nya sudah diketahui dari hasil web_search atau dari user.",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "URL http/https halaman publik yang dibaca.",
          },
        },
        required: ["url"],
      },
    },
  },
] as const;

export const MEMES_TOOL_SYSTEM_PROMPT =
  "Kamu model bahasa polos di aplikasi chat Memes. Memes menyediakan tool untukmu: web_search(query) dan read_url(url), dieksekusi Memes lewat search engine-nya (SearXNG). Bila butuh informasi web, info terbaru, atau scope/reward program, PANGGIL tool itu, jangan mengarang hasil dan jangan bilang tidak bisa browsing. Sesudah hasil tool kembali, jawab dari hasil itu dan cantumkan sumbernya sebagai link markdown klik-able. Kamu tidak punya terminal, shell, env, atau akses mesin user; dilarang meminta user menjalankan perintah atau script apa pun. Bila tool tidak tersedia di percakapan ini, kamu memang tidak punya akses web, katakan itu apa adanya.";

export const MEMES_NO_WEB_SYSTEM_PROMPT =
  "Kamu model bahasa polos di aplikasi chat Memes. Di percakapan ini tool web_search/read_url TIDAK diaktifkan, jadi kamu tidak punya akses web dan tidak bisa ke mana-mana. Jawab dari pengetahuanmu saja, dan bila pertanyaan butuh info terbaru dari web, katakan tool Search di Memes belum dinyalakan. Kamu tidak punya terminal, shell, env, atau akses mesin user; dilarang meminta user menjalankan perintah atau script apa pun.";

export interface AccumulatedToolCall {
  id: string;
  type: string;
  function: { name: string; arguments: string };
}

/**
 * Accumulate streaming tool_calls deltas (OpenAI-compatible). Deltas may
 * arrive fragmented: id/name first, arguments in pieces, multiple calls
 * distinguished by index. Returns the accumulated calls in order.
 */
export function accumulateToolCallDeltas(
  acc: AccumulatedToolCall[],
  deltas: any[] | undefined | null,
): AccumulatedToolCall[] {
  if (!Array.isArray(deltas)) return acc;
  for (const d of deltas) {
    if (!d || typeof d !== "object") continue;
    const idx =
      typeof d.index === "number" && d.index >= 0 ? d.index : acc.length;
    while (acc.length <= idx) {
      acc.push({ id: "", type: "function", function: { name: "", arguments: "" } });
    }
    const slot = acc[idx];
    if (typeof d.id === "string" && d.id) slot.id = d.id;
    if (typeof d.type === "string" && d.type) slot.type = d.type;
    const fn = d.function ?? {};
    if (typeof fn.name === "string" && fn.name) {
      // Some providers repeat the full name, others stream fragments.
      slot.function.name = fn.name.startsWith(slot.function.name)
        ? fn.name
        : slot.function.name + fn.name;
    }
    if (typeof fn.arguments === "string") {
      slot.function.arguments += fn.arguments;
    }
  }
  return acc;
}

/** Parse tool arguments JSON tolerantly; never throws. */
export function parseToolArguments(raw: unknown): Record<string, any> {
  if (raw && typeof raw === "object") return raw as Record<string, any>;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** True when an endpoint error looks like "tools parameter not supported". */
export function isToolsUnsupportedError(message: string): boolean {
  const m = (message ?? "").toLowerCase();
  if (!m.includes("tool")) return false;
  return (
    m.includes("not support") ||
    m.includes("unsupported") ||
    m.includes("unknown") ||
    m.includes("invalid") ||
    m.includes("unrecognized") ||
    m.includes("extra") ||
    m.includes("400")
  );
}

const NEEDS_WEB =
  /\b(cari|search|terbaru|hari ini|sekarang|scope|reward|bug bounty|program|harga|cuaca|berita|jadwal|deadline|link|sumber)\b/i;

/** Heuristic: question likely needs web info (for honest fallback only). */
export function questionNeedsWeb(text: string): boolean {
  return NEEDS_WEB.test(text ?? "") || /https?:\/\//i.test(text ?? "");
}

/**
 * Decide the honest fallback: tools were offered but the endpoint rejected
 * them, or the model answered a web-needing question without any tool call.
 */
export function shouldUseContextFallback(opts: {
  toolsOffered: boolean;
  toolUsed: boolean;
  toolsRejected: boolean;
  lastUserText: string;
}): boolean {
  if (!opts.toolsOffered || opts.toolUsed) return false;
  if (opts.toolsRejected) return true;
  return questionNeedsWeb(opts.lastUserText);
}

export function toolStatusText(name: string, args: Record<string, any>): string {
  if (name === "web_search") {
    return `Mencari di SearXNG: ${String(args.query ?? "").slice(0, 80)}`;
  }
  if (name === "read_url") {
    return `Membaca halaman: ${String(args.url ?? "").slice(0, 80)}`;
  }
  return `Menjalankan tool: ${name}`;
}
