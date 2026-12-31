import {
  MemesEndpoint,
  orderEndpointsForFallback,
  extractCodeBlocks,
  codeBlockFilename,
  estimateTokens,
  parseUsage,
  buildFollowUps,
  captureMemoryFact,
  truncateDocText,
} from "../app/utils/memes-features";

const ep = (id: string, baseUrl: string): MemesEndpoint => ({
  id,
  name: id,
  baseUrl,
  apiKey: "",
});

describe("orderEndpointsForFallback", () => {
  test("puts the active endpoint first, rest in saved order", () => {
    const endpoints = [
      ep("a", "https://a.example.com"),
      ep("b", "https://b.example.com"),
      ep("c", "https://c.example.com"),
    ];
    expect(
      orderEndpointsForFallback(endpoints, "b").map((e) => e.id),
    ).toEqual(["b", "a", "c"]);
  });

  test("dedupes by id and drops empty baseUrl", () => {
    const endpoints = [
      ep("a", "https://a.example.com"),
      ep("a", "https://a-duplicate.example.com"),
      ep("kosong", ""),
      ep("spasi", "   "),
      ep("b", "https://b.example.com"),
    ];
    const result = orderEndpointsForFallback(endpoints, "b");
    expect(result.map((e) => e.id)).toEqual(["b", "a"]);
    expect(result[1].baseUrl).toBe("https://a.example.com");
  });

  test("keeps saved order when active id is unknown", () => {
    const endpoints = [ep("a", "https://a.example.com"), ep("b", "https://b.example.com")];
    expect(
      orderEndpointsForFallback(endpoints, "tidak-ada").map((e) => e.id),
    ).toEqual(["a", "b"]);
    expect(orderEndpointsForFallback([], "a")).toEqual([]);
  });
});

describe("extractCodeBlocks + codeBlockFilename", () => {
  test("extracts blocks with lang, code and filename", () => {
    const md = [
      "Ini contohnya:",
      "",
      "```python",
      "print('halo dunia')",
      "```",
      "",
      "dan ini:",
      "",
      "```html",
      "<!DOCTYPE html>",
      "<html><body>Halo</body></html>",
      "```",
    ].join("\n");
    const blocks = extractCodeBlocks(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].lang).toBe("python");
    expect(blocks[0].code).toContain("print('halo dunia')");
    expect(blocks[0].filename).toBe("memes-code.py");
    expect(blocks[1].lang).toBe("html");
    expect(blocks[1].filename).toBe("index.html");
  });

  test("takes the filename from a file: comment", () => {
    const md = "```ts\n// file: komponen-tombol.tsx\nexport const Tombol = () => null;\n```";
    const blocks = extractCodeBlocks(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].filename).toBe("komponen-tombol.tsx");
    expect(
      codeBlockFilename("python", "# file: skrip_utama.py\nprint(1)"),
    ).toBe("skrip_utama.py");
  });

  test("detects package.json and falls back to language extension", () => {
    expect(
      codeBlockFilename(
        "json",
        '{\n  "name": "memes",\n  "dependencies": { "next": "14.1.1" }\n}',
      ),
    ).toBe("package.json");
    expect(codeBlockFilename("bash", "echo halo")).toBe("memes-code.sh");
    expect(codeBlockFilename("rust", "let x = 1;", 2)).toBe("memes-code-2.rs");
    expect(codeBlockFilename("aneh", "???")).toBe("memes-code.txt");
    expect(extractCodeBlocks("tidak ada kode di sini")).toEqual([]);
  });
});

describe("estimateTokens", () => {
  test("is positive for text and grows with length", () => {
    const short = estimateTokens("halo");
    const long = estimateTokens("halo dunia, ini kalimat yang jauh lebih panjang");
    expect(short).toBeGreaterThan(0);
    expect(long).toBeGreaterThan(short);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("parseUsage", () => {
  test("parses OpenAI-style usage", () => {
    expect(
      parseUsage({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
    ).toEqual({ prompt: 10, completion: 5, total: 15 });
    expect(parseUsage({ prompt_tokens: 10, completion_tokens: 5 })).toEqual({
      prompt: 10,
      completion: 5,
      total: 15,
    });
  });

  test("parses Anthropic-style usage and computes total", () => {
    expect(parseUsage({ input_tokens: 7, output_tokens: 3 })).toEqual({
      prompt: 7,
      completion: 3,
      total: 10,
    });
  });

  test("returns null when there is no valid number", () => {
    expect(parseUsage(null)).toBeNull();
    expect(parseUsage(undefined)).toBeNull();
    expect(parseUsage({})).toBeNull();
    expect(parseUsage({ prompt_tokens: "banyak" })).toBeNull();
    expect(parseUsage("bukan objek")).toBeNull();
  });
});

describe("buildFollowUps", () => {
  test("returns exactly 3 unique suggestions for an answer with code", () => {
    const result = buildFollowUps(
      "buatkan fungsi tambah",
      "Ini kodenya:\n\n```ts\nconst tambah = (a: number, b: number) => a + b;\n```",
    );
    expect(result).toHaveLength(3);
    expect(new Set(result).size).toBe(3);
    expect(result.every((s) => s.trim().length > 0)).toBe(true);
    expect(result.join(" ").toLowerCase()).toContain("kode");
  });

  test("returns exactly 3 unique suggestions for a plain answer", () => {
    const result = buildFollowUps("apa itu fotosintesis?", "Fotosintesis adalah proses tumbuhan membuat makanan dari cahaya matahari.");
    expect(result).toHaveLength(3);
    expect(new Set(result).size).toBe(3);
    expect(result.every((s) => s.trim().length > 0)).toBe(true);
  });
});

describe("captureMemoryFact", () => {
  test("captures facts from ingat/catat messages", () => {
    expect(captureMemoryFact("ingat bahwa aku suka kopi hitam")).toBe(
      "aku suka kopi hitam",
    );
    expect(captureMemoryFact("tolong ingat ya, ulang tahunku 5 Mei")).toBe(
      "ulang tahunku 5 Mei",
    );
    expect(captureMemoryFact("catat: nama kucingku Mochi")).toBe(
      "nama kucingku Mochi",
    );
    expect(captureMemoryFact("Ingat aku alergi udang")).toBe(
      "aku alergi udang",
    );
  });

  test("returns null for ordinary messages", () => {
    expect(captureMemoryFact("halo, apa kabar?")).toBeNull();
    expect(captureMemoryFact("ingatkan aku besok pagi ya")).toBeNull();
    expect(captureMemoryFact("aku ingat kejadian itu")).toBeNull();
    expect(captureMemoryFact("")).toBeNull();
  });
});

describe("truncateDocText", () => {
  test("leaves short text untouched", () => {
    expect(truncateDocText("pendek saja")).toEqual({
      text: "pendek saja",
      truncated: false,
    });
  });

  test("truncates long text at a line boundary with a marker", () => {
    const line = "baris isi dokumen yang cukup panjang";
    const text = Array.from({ length: 2000 }, () => line).join("\n");
    const result = truncateDocText(text, 1000);
    expect(result.truncated).toBe(true);
    expect(result.text).toContain("[...dipotong, dokumen terlalu panjang...]");
    expect(result.text.length).toBeLessThan(text.length);
    const body = result.text.split("\n\n[...dipotong")[0];
    expect(body.endsWith(line)).toBe(true);
  });

  test("truncates a single very long line too", () => {
    const result = truncateDocText("x".repeat(5000), 1000);
    expect(result.truncated).toBe(true);
    expect(result.text.startsWith("x".repeat(1000))).toBe(true);
  });
});
