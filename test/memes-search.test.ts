import {
  buildSearxngUrl,
  buildWebContextFrame,
  isSearchConfigured,
  normalizeExaResults,
  normalizeSearxngResults,
  normalizeTavilyResults,
  searchProviderPlan,
} from "../app/utils/memes-search";

describe("normalizeSearxngResults", () => {
  test("maps title/url/content, caps at 5, truncates text", () => {
    const payload = {
      results: Array.from({ length: 8 }, (_, i) => ({
        title: `Hasil ${i}`,
        url: `https://contoh.id/${i}`,
        content: "x".repeat(3000),
        engine: "bing",
      })),
    };
    const out = normalizeSearxngResults(payload);
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({
      title: "Hasil 0",
      url: "https://contoh.id/0",
      text: "x".repeat(1500),
    });
  });

  test("drops non-http and duplicate urls, title falls back to url", () => {
    const out = normalizeSearxngResults({
      results: [
        { title: "A", url: "https://a.id", content: "isi" },
        { title: "duplikat", url: "https://a.id", content: "isi lain" },
        { title: "jahat", url: "javascript:alert(1)", content: "" },
        { url: "https://b.id" },
        { title: "tanpa url", content: "x" },
      ],
    });
    expect(out).toEqual([
      { title: "A", url: "https://a.id", text: "isi" },
      { title: "https://b.id", url: "https://b.id", text: "" },
    ]);
  });

  test("empty or malformed payload gives empty list", () => {
    expect(normalizeSearxngResults(null)).toEqual([]);
    expect(normalizeSearxngResults({})).toEqual([]);
    expect(normalizeSearxngResults({ results: "bukan array" })).toEqual([]);
  });
});

describe("normalizeExa/TavilyResults keep old shape", () => {
  test("exa text and tavily content", () => {
    expect(
      normalizeExaResults({
        results: [{ title: "E", url: "https://e.id", text: "isi exa" }],
      }),
    ).toEqual([{ title: "E", url: "https://e.id", text: "isi exa" }]);
    expect(
      normalizeTavilyResults({
        results: [{ title: "T", url: "https://t.id", content: "isi tavily" }],
      }),
    ).toEqual([{ title: "T", url: "https://t.id", text: "isi tavily" }]);
  });
});

describe("buildSearxngUrl", () => {
  test("adds /search with json format and id-ID language", () => {
    expect(buildSearxngUrl("https://search.ubs.ai.id", "bug bounty")).toBe(
      "https://search.ubs.ai.id/search?q=bug+bounty&format=json&language=id-ID",
    );
    expect(buildSearxngUrl("https://search.ubs.ai.id/", "x")).toContain(
      "https://search.ubs.ai.id/search?",
    );
    expect(buildSearxngUrl("https://search.ubs.ai.id/search", "x")).toContain(
      "https://search.ubs.ai.id/search?",
    );
  });

  test("rejects non-http base", () => {
    expect(() => buildSearxngUrl("ftp://search.ubs.ai.id", "x")).toThrow();
  });
});

describe("searchProviderPlan fallback order", () => {
  test("searxng primary falls back to exa when key exists", () => {
    expect(
      searchProviderPlan({
        SEARCH_PROVIDER: "searxng",
        SEARXNG_URL: "https://search.ubs.ai.id",
        SEARCH_API_KEY: "k",
      }),
    ).toEqual(["searxng", "exa", "tavily"]);
  });

  test("searxng primary falls back to tavily when asked", () => {
    expect(
      searchProviderPlan({
        SEARCH_PROVIDER: "searxng",
        SEARCH_FALLBACK_PROVIDER: "tavily",
        SEARXNG_URL: "https://search.ubs.ai.id",
        SEARCH_API_KEY: "k",
      }),
    ).toEqual(["searxng", "tavily", "exa"]);
  });

  test("searxng only, no key: single provider, configured", () => {
    const env = { SEARXNG_URL: "https://search.ubs.ai.id" };
    expect(searchProviderPlan(env)).toEqual(["searxng"]);
    expect(isSearchConfigured(env)).toBe(true);
  });

  test("old exa/tavily setups unchanged", () => {
    expect(searchProviderPlan({ SEARCH_API_KEY: "k" })).toEqual([
      "exa",
      "tavily",
    ]);
    expect(
      searchProviderPlan({ SEARCH_PROVIDER: "tavily", SEARCH_API_KEY: "k" }),
    ).toEqual(["tavily", "exa"]);
  });

  test("nothing configured means empty plan", () => {
    expect(searchProviderPlan({})).toEqual([]);
    expect(isSearchConfigured({})).toBe(false);
    expect(
      searchProviderPlan({ SEARCH_PROVIDER: "searxng" }),
    ).toEqual([]);
  });
});

describe("buildWebContextFrame", () => {
  test("empty parts means empty context", () => {
    expect(buildWebContextFrame([])).toBe("");
  });

  test("frames search as already done, forbids terminal talk", () => {
    const frame = buildWebContextFrame([
      "[Amartha](https://amartha.com/security)\nProgram bug bounty",
    ]);
    expect(frame).toContain("SUDAH dilakukan oleh aplikasi Memes");
    expect(frame).toContain("TIDAK punya tool, terminal");
    expect(frame).toContain("Dilarang bilang tool mati");
    expect(frame).toContain("Dilarang meminta user menjalankan perintah");
    expect(frame).toContain("[Amartha](https://amartha.com/security)");
    expect(frame).toContain("pertanyaan lanjutan");
  });
});
