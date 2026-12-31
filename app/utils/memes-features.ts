import { estimateTokenLength } from "./token";

// Memes: pure feature logic (fallback endpoints, code blocks, tokens,
// usage parsing, follow-up suggestions, memory capture, doc extraction).
// Everything here runs in the browser; no server, no new dependencies.

export type MemesEndpoint = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
};

/**
 * Order endpoints for fallback: the active one first, the rest in their
 * saved order. Duplicates (same id) and endpoints without a baseUrl
 * are dropped.
 */
export function orderEndpointsForFallback(
  endpoints: MemesEndpoint[],
  activeId: string,
): MemesEndpoint[] {
  const seen = new Set<string>();
  const usable: MemesEndpoint[] = [];
  for (const ep of endpoints ?? []) {
    if (!ep || !ep.baseUrl || !ep.baseUrl.trim()) continue;
    if (seen.has(ep.id)) continue;
    seen.add(ep.id);
    usable.push(ep);
  }
  const active = usable.find((ep) => ep.id === activeId);
  if (!active) return usable;
  return [active, ...usable.filter((ep) => ep.id !== activeId)];
}

const LANG_EXTENSIONS: Record<string, string> = {
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  js: "js",
  javascript: "js",
  jsx: "jsx",
  mjs: "mjs",
  cjs: "cjs",
  python: "py",
  py: "py",
  bash: "sh",
  sh: "sh",
  shell: "sh",
  zsh: "sh",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  json: "json",
  jsonc: "json",
  md: "md",
  markdown: "md",
  sql: "sql",
  go: "go",
  golang: "go",
  rust: "rs",
  rs: "rs",
  java: "java",
  c: "c",
  h: "h",
  cpp: "cpp",
  "c++": "cpp",
  cxx: "cpp",
  hpp: "hpp",
  php: "php",
  yaml: "yml",
  yml: "yml",
  toml: "toml",
  xml: "xml",
  vue: "vue",
  svelte: "svelte",
  kotlin: "kt",
  kt: "kt",
  kts: "kts",
  swift: "swift",
  ruby: "rb",
  rb: "rb",
  csharp: "cs",
  cs: "cs",
  "c#": "cs",
  dart: "dart",
  lua: "lua",
  r: "r",
  scala: "scala",
  perl: "pl",
  pl: "pl",
  haskell: "hs",
  hs: "hs",
  text: "txt",
  txt: "txt",
  plaintext: "txt",
};

function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+/, "")
    .replace(/[.-]+$/, "");
  return cleaned;
}

function extensionForLang(lang: string): string {
  const key = (lang ?? "").trim().toLowerCase();
  return LANG_EXTENSIONS[key] ?? "txt";
}

/**
 * Pick a sensible filename for a code block. Detection order:
 * explicit `// file: name.ts` comment, HTML document, package.json,
 * function/component/class name, then a generic memes-code name.
 */
export function codeBlockFilename(
  lang: string,
  code: string,
  index: number = 0,
): string {
  const ext = extensionForLang(lang);
  const body = code ?? "";

  // 1) Explicit filename comment: // file: x.ts, # file: x.py,
  //    /* file: x.css */, <!-- file: x.html -->
  const fileComment = body.match(
    /(?:\/\/|#|\/\*|<!--)\s*file:\s*([^\s*<>]+)/i,
  );
  if (fileComment) {
    const named = sanitizeFilename(fileComment[1]);
    if (named) {
      return named.includes(".") ? named : `${named}.${ext}`;
    }
  }

  // 2) HTML document.
  if (/<!doctype\s+html/i.test(body) || /<html[\s>]/i.test(body)) {
    return "index.html";
  }

  // 3) package.json (JSON carrying dependencies).
  const trimmed = body.trim();
  if (
    trimmed.startsWith("{") &&
    /"(?:dev)?[Dd]ependencies"\s*:/.test(body) &&
    (ext === "json" || /"name"\s*:/.test(body))
  ) {
    return "package.json";
  }

  // 4) Function / component / class name from the code itself.
  const namePatterns = [
    /export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
    /export\s+default\s+class\s+([A-Za-z_$][\w$]*)/,
    /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
    /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+([A-Z][\w$]*)\s*=\s*(?:async\s*)?\(/,
    /(?:^|\n)\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/,
    /(?:^|\n)\s*def\s+([A-Za-z_][\w]*)\s*\(/,
    /(?:^|\n)\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)\s*\(/,
    /(?:^|\n)\s*fn\s+([A-Za-z_][\w]*)\s*\(/,
  ];
  for (const pattern of namePatterns) {
    const match = body.match(pattern);
    if (match) {
      const named = sanitizeFilename(match[1]);
      if (named) return `${named}.${ext}`;
    }
  }

  // 5) Generic name, suffixed when it is not the first block.
  return index > 0 ? `memes-code-${index}.${ext}` : `memes-code.${ext}`;
}

/** Parse fenced code blocks (```lang ... ```) out of markdown text. */
export function extractCodeBlocks(
  md: string,
): { lang: string; code: string; filename: string }[] {
  const blocks: { lang: string; code: string; filename: string }[] = [];
  if (!md) return blocks;
  const fence = /(```|~~~)([^\n`~]*)\n([\s\S]*?)(?:\1|$)/g;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(md)) !== null) {
    const lang = (match[2] ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    const code = (match[3] ?? "").replace(/\n$/, "");
    blocks.push({
      lang,
      code,
      filename: codeBlockFilename(lang, code, blocks.length),
    });
    if (match[0].length === 0) fence.lastIndex++;
  }
  return blocks;
}

/** Download text content as a file in the browser. No-op off-browser. */
export function downloadTextFile(filename: string, content: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = sanitizeFilename(filename) || "memes-code.txt";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Rough token estimate for a piece of text (never negative). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(0, Math.ceil(estimateTokenLength(text)));
}

/**
 * Normalize a provider usage object. Accepts OpenAI-style
 * {prompt_tokens, completion_tokens, total_tokens} and Anthropic-style
 * {input_tokens, output_tokens}. Returns null when no valid number exists.
 */
export function parseUsage(
  raw: any,
): { prompt: number; completion: number; total: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const num = (value: any): number | null =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value
      : null;

  const prompt = num(raw.prompt_tokens) ?? num(raw.input_tokens);
  const completion = num(raw.completion_tokens) ?? num(raw.output_tokens);
  const total = num(raw.total_tokens);

  if (prompt === null && completion === null && total === null) return null;

  const p = prompt ?? 0;
  const c = completion ?? 0;
  return { prompt: p, completion: c, total: total ?? p + c };
}

/**
 * Three contextual follow-up question suggestions (Bahasa Indonesia),
 * picked with local heuristics only — no API call.
 */
export function buildFollowUps(
  lastUser: string,
  lastAssistant: string,
): string[] {
  const answer = (lastAssistant ?? "").trim();
  void lastUser;

  let suggestions: string[];
  if (/```|~~~/.test(answer)) {
    suggestions = [
      "Jelaskan kode di atas baris per baris dong",
      "Bisa dibuat versi yang lebih sederhana?",
      "Kasih contoh pemakaiannya di proyek nyata",
    ];
  } else if (
    (answer.match(/^\s*(?:[-*•]|\d+[.)])\s+/gm) ?? []).length >= 2 ||
    /\blangkah(?:-langkah)?\b/i.test(answer)
  ) {
    suggestions = [
      "Jelaskan langkah pertamanya lebih detail dong",
      "Kasih contoh nyatanya biar kebayang",
      "Ringkas jadi poin-poin pentingnya aja",
    ];
  } else if (answer.length < 280) {
    suggestions = [
      "Jelaskan lebih detail dong",
      "Kasih contohnya biar lebih jelas",
      "Kenapa bisa begitu?",
    ];
  } else {
    suggestions = [
      "Bisa kasih contoh nyatanya?",
      "Apa langkah selanjutnya yang sebaiknya aku lakukan?",
      "Ringkas jawaban tadi jadi poin-poin penting dong",
    ];
  }

  return [...new Set(suggestions.filter((s) => s.trim().length > 0))].slice(
    0,
    3,
  );
}

/**
 * Capture a memory fact from messages like "ingat bahwa ...",
 * "tolong ingat ...", "catat ya ...". Returns null otherwise.
 */
export function captureMemoryFact(text: string): string | null {
  if (!text) return null;
  const match = text.match(
    /^\s*(?:tolong\s+)?(?:ingat|catat)(?:\s+ya)?(?:\s*[:,-]\s*|\s+)(?:bahwa\s+)?([\s\S]+)$/i,
  );
  if (!match) return null;
  const fact = match[1].trim().slice(0, 300).trim();
  return fact.length > 0 ? fact : null;
}

/** Truncate long document text, preferring a line boundary. */
export function truncateDocText(
  text: string,
  max: number = 30000,
): { text: string; truncated: boolean } {
  const body = text ?? "";
  if (body.length <= max) return { text: body, truncated: false };
  let cut = body.slice(0, max);
  const lastNewline = cut.lastIndexOf("\n");
  if (lastNewline > max / 2) {
    cut = cut.slice(0, lastNewline);
  }
  return {
    text: `${cut}\n\n[...dipotong, dokumen terlalu panjang...]`,
    truncated: true,
  };
}

// ---------------------------------------------------------------------------
// Document text extraction (browser-only, no dependencies)
// ---------------------------------------------------------------------------

const MAX_DOC_BYTES = 10 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "csv", "tsv", "json", "jsonl", "log",
  "xml", "yaml", "yml", "toml", "ini", "env", "cfg", "conf", "properties",
  "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "java", "c", "h", "cpp",
  "hpp", "cs", "go", "rs", "rb", "php", "swift", "kt", "kts", "scala",
  "sh", "bash", "zsh", "html", "htm", "css", "scss", "less", "sql", "vue",
  "svelte", "r", "pl", "lua", "hs", "ex", "erl", "clj", "dart", "groovy",
  "ps1", "bat", "dockerfile", "makefile", "gradle", "diff", "patch", "tex",
  "bib", "rst", "adoc", "org",
]);

async function inflateBytes(
  bytes: Uint8Array,
  format: "deflate" | "deflate-raw",
): Promise<Uint8Array> {
  const Decompression = (globalThis as any).DecompressionStream;
  if (!Decompression) {
    throw new Error(
      "Browser ini tidak mendukung pembacaan dokumen terkompresi (DecompressionStream tidak tersedia). Coba browser yang lebih baru ya.",
    );
  }
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new Decompression(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Read one entry out of a ZIP archive (store + deflate only). */
async function readZipEntry(
  buffer: ArrayBuffer,
  wantedName: string,
): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder();

  type Entry = {
    name: string;
    method: number;
    compressedSize: number;
    localOffset: number;
  };
  const entries: Entry[] = [];

  // Locate the End Of Central Directory record.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }

  if (eocd >= 0) {
    const count = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    for (let n = 0; n < count && offset + 46 <= bytes.length; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(
        bytes.subarray(offset + 46, offset + 46 + nameLen),
      );
      entries.push({ name, method, compressedSize, localOffset });
      offset += 46 + nameLen + extraLen + commentLen;
    }
  } else {
    // Fallback: walk local file headers sequentially.
    let offset = 0;
    while (offset + 30 <= bytes.length) {
      if (view.getUint32(offset, true) !== 0x04034b50) break;
      const method = view.getUint16(offset + 8, true);
      const compressedSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const name = decoder.decode(
        bytes.subarray(offset + 30, offset + 30 + nameLen),
      );
      entries.push({ name, method, compressedSize, localOffset: offset });
      if (compressedSize === 0 && method !== 0) break; // sizes in data descriptor
      offset += 30 + nameLen + extraLen + compressedSize;
    }
  }

  const entry = entries.find((e) => e.name === wantedName);
  if (!entry) return null;

  const local = entry.localOffset;
  if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) {
    return null;
  }
  const nameLen = view.getUint16(local + 26, true);
  const extraLen = view.getUint16(local + 28, true);
  const dataStart = local + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(
    dataStart,
    dataStart + entry.compressedSize,
  );

  if (entry.method === 0) return compressed.slice();
  if (entry.method === 8) return inflateBytes(compressed, "deflate-raw");
  throw new Error(
    `Dokumen memakai metode kompresi ZIP (${entry.method}) yang belum didukung. Coba simpan ulang dokumennya ya.`,
  );
}

async function extractDocxText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const documentXml = await readZipEntry(buffer, "word/document.xml");
  if (!documentXml) {
    throw new Error(
      "File .docx ini tidak bisa dibaca (isi dokumen tidak ditemukan). Pastikan filenya tidak rusak ya.",
    );
  }
  const xml = new TextDecoder().decode(documentXml);
  const text = decodeXmlEntities(
    xml
      .replace(/<w:tab[^>]*\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  );
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function unescapePdfString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\" || i + 1 >= raw.length) {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next >= "0" && next <= "7") {
      let octal = next;
      while (
        octal.length < 3 &&
        i + 1 + octal.length < raw.length &&
        raw[i + 1 + octal.length] >= "0" &&
        raw[i + 1 + octal.length] <= "7"
      ) {
        octal += raw[i + 1 + octal.length];
      }
      out += String.fromCharCode(parseInt(octal, 8));
      i += octal.length;
      continue;
    }
    i++;
    switch (next) {
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "\n":
      case "\r":
        break; // line continuation
      default:
        out += next; // \( \) \\ and anything else, literally
    }
  }
  return out;
}

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) {
    bytes.push(parseInt(padded.slice(i, i + 2), 16));
  }
  // UTF-16BE with BOM.
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.map((b) => String.fromCharCode(b)).join("");
}

function extractPdfContentText(content: string): string {
  const pieces: string[] = [];
  // Walk the content stream in order: literal/hex strings shown with
  // Tj, TJ, ' or ", plus line-break operators T*, Td, TD.
  const token =
    /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]]|\](?!\s*TJ))*\]\s*TJ|<([0-9a-fA-F\s]+)>\s*Tj|\bT\*|\b-?[\d.]+\s+-?[\d.]+\s+T[dD]\b/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(content)) !== null) {
    const raw = match[0];
    if (raw === "T*" || /\sT[dD]$/.test(raw)) {
      pieces.push("\n");
      continue;
    }
    if (match[1] !== undefined) {
      pieces.push(decodePdfHexString(match[1]));
      continue;
    }
    if (raw.startsWith("[")) {
      const inner = raw.slice(1, raw.lastIndexOf("]"));
      const parts: string[] = [];
      const partRe = /\((?:\\.|[^\\()])*\)|<([0-9a-fA-F\s]+)>|(-?[\d.]+)/g;
      let part: RegExpExecArray | null;
      while ((part = partRe.exec(inner)) !== null) {
        if (part[0].startsWith("(")) {
          parts.push(unescapePdfString(part[0].slice(1, -1)));
        } else if (part[1] !== undefined) {
          parts.push(decodePdfHexString(part[1]));
        } else if (part[2] !== undefined && parseFloat(part[2]) < -120) {
          parts.push(" "); // big kerning gap ≈ word space
        }
      }
      pieces.push(parts.join(""));
      continue;
    }
    // Literal string with Tj / ' / ".
    const literal = raw.match(/^\(((?:\\.|[^\\()])*)\)/);
    if (literal) pieces.push(unescapePdfString(literal[1]));
  }
  return pieces.join(" ");
}

async function extractPdfText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const latin = bytesToLatin1(bytes);
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const texts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin)) !== null) {
    const rawLatin = match[1];
    const rawBytes = new Uint8Array(rawLatin.length);
    for (let i = 0; i < rawLatin.length; i++) {
      rawBytes[i] = rawLatin.charCodeAt(i) & 0xff;
    }
    let content: string | null = null;
    try {
      content = bytesToLatin1(await inflateBytes(rawBytes, "deflate"));
    } catch {
      try {
        content = bytesToLatin1(await inflateBytes(rawBytes, "deflate-raw"));
      } catch {
        content = rawLatin; // uncompressed stream
      }
    }
    if (content && /(?:Tj|TJ)\b/.test(content)) {
      const text = extractPdfContentText(content);
      if (text.trim()) texts.push(text);
    }
  }
  return texts
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extract plain text from a document entirely in the browser.
 * Supports text/code files, .docx and text-based .pdf (max 10 MB).
 */
export async function extractDocumentText(
  file: File,
): Promise<{ name: string; text: string; truncated: boolean }> {
  if (file.size > MAX_DOC_BYTES) {
    throw new Error(
      "Dokumennya terlalu besar, maksimal 10 MB ya. Coba file yang lebih kecil.",
    );
  }

  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  let text: string;

  if (ext === "docx") {
    text = await extractDocxText(file);
  } else if (ext === "pdf") {
    text = await extractPdfText(file);
    if (text.trim().length < 20) {
      throw new Error(
        "PDF ini sepertinya hasil scan atau tidak punya teks yang bisa dibaca, jadi isinya tidak bisa diambil. Coba PDF yang teksnya bisa diseleksi ya.",
      );
    }
  } else if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith("text/")) {
    text = await file.text();
  } else {
    throw new Error(
      `Format .${ext} belum didukung. Yang bisa dibaca: txt, md, csv, json, file kode, docx, dan pdf.`,
    );
  }

  if (text.trim().length < 20) {
    throw new Error(
      "Isi dokumennya kosong atau terlalu sedikit untuk dibaca. Coba file lain ya.",
    );
  }

  const { text: finalText, truncated } = truncateDocText(text);
  return { name: file.name, text: finalText, truncated };
}
