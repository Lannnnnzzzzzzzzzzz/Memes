import {
  MAX_TOOL_ROUNDS,
  MEMES_WEB_TOOLS,
  accumulateToolCallDeltas,
  isToolsUnsupportedError,
  parseToolArguments,
  questionNeedsWeb,
  shouldUseContextFallback,
  toolStatusText,
  type AccumulatedToolCall,
} from "../app/utils/memes-tools";

describe("MEMES_WEB_TOOLS definitions", () => {
  test("web_search and read_url, OpenAI-compatible shape", () => {
    expect(MEMES_WEB_TOOLS.map((t) => t.function.name)).toEqual([
      "web_search",
      "read_url",
    ]);
    for (const t of MEMES_WEB_TOOLS) {
      expect(t.type).toBe("function");
      expect(t.function.parameters.type).toBe("object");
    }
    expect(MEMES_WEB_TOOLS[0].function.parameters.required).toEqual([
      "query",
    ]);
    expect(MEMES_WEB_TOOLS[1].function.parameters.required).toEqual(["url"]);
  });
});

describe("accumulateToolCallDeltas", () => {
  test("fragmented id/name/arguments accumulate into one call", () => {
    const acc: AccumulatedToolCall[] = [];
    accumulateToolCallDeltas(acc, [
      {
        index: 0,
        id: "call_1",
        type: "function",
        function: { name: "web_search", arguments: "" },
      },
    ]);
    accumulateToolCallDeltas(acc, [
      { index: 0, function: { arguments: '{"query":"bug ' } },
    ]);
    accumulateToolCallDeltas(acc, [
      { index: 0, function: { arguments: 'bounty amartha"}' } },
    ]);
    expect(acc).toHaveLength(1);
    expect(acc[0].id).toBe("call_1");
    expect(acc[0].function.name).toBe("web_search");
    expect(parseToolArguments(acc[0].function.arguments)).toEqual({
      query: "bug bounty amartha",
    });
  });

  test("multiple calls distinguished by index, out of order", () => {
    const acc: AccumulatedToolCall[] = [];
    accumulateToolCallDeltas(acc, [
      {
        index: 1,
        id: "call_2",
        function: { name: "read_url", arguments: '{"url":"https://a.id"}' },
      },
      {
        index: 0,
        id: "call_1",
        function: { name: "web_search", arguments: '{"query":"x"}' },
      },
    ]);
    expect(acc.map((c) => c.function.name)).toEqual([
      "web_search",
      "read_url",
    ]);
    expect(acc.map((c) => c.id)).toEqual(["call_1", "call_2"]);
  });

  test("malformed deltas ignored", () => {
    const acc: AccumulatedToolCall[] = [];
    accumulateToolCallDeltas(acc, null);
    accumulateToolCallDeltas(acc, undefined);
    accumulateToolCallDeltas(acc, [null, "x", 42] as any);
    expect(acc).toEqual([]);
  });
});

describe("parseToolArguments", () => {
  test("object passthrough, json string, garbage gives empty", () => {
    expect(parseToolArguments({ query: "x" })).toEqual({ query: "x" });
    expect(parseToolArguments('{"url":"https://a.id"}')).toEqual({
      url: "https://a.id",
    });
    expect(parseToolArguments("bukan json")).toEqual({});
    expect(parseToolArguments("")).toEqual({});
    expect(parseToolArguments(undefined)).toEqual({});
    expect(parseToolArguments('"string"')).toEqual({});
  });
});

describe("fallback decision", () => {
  test("round limit is 4", () => {
    expect(MAX_TOOL_ROUNDS).toBe(4);
  });

  test("tools rejected by endpoint triggers fallback", () => {
    expect(
      isToolsUnsupportedError(
        '400 {"error":"tools is not supported by this model"}',
      ),
    ).toBe(true);
    expect(isToolsUnsupportedError("unknown parameter: tools")).toBe(true);
    expect(isToolsUnsupportedError("invalid api key")).toBe(false);
    expect(isToolsUnsupportedError("rate limit exceeded")).toBe(false);
  });

  test("never called tool for web question triggers fallback", () => {
    expect(questionNeedsWeb("cari scope bug bounty amartha")).toBe(true);
    expect(questionNeedsWeb("halo apa kabar")).toBe(false);
    expect(
      shouldUseContextFallback({
        toolsOffered: true,
        toolUsed: false,
        toolsRejected: false,
        lastUserText: "cari reward program amartha",
      }),
    ).toBe(true);
    expect(
      shouldUseContextFallback({
        toolsOffered: true,
        toolUsed: true,
        toolsRejected: false,
        lastUserText: "cari reward program amartha",
      }),
    ).toBe(false);
    expect(
      shouldUseContextFallback({
        toolsOffered: false,
        toolUsed: false,
        toolsRejected: true,
        lastUserText: "cari reward program amartha",
      }),
    ).toBe(false);
    expect(
      shouldUseContextFallback({
        toolsOffered: true,
        toolUsed: false,
        toolsRejected: false,
        lastUserText: "halo apa kabar",
      }),
    ).toBe(false);
  });

  test("status text without emoji", () => {
    expect(toolStatusText("web_search", { query: "amartha" })).toBe(
      "Mencari di SearXNG: amartha",
    );
    expect(toolStatusText("read_url", { url: "https://a.id" })).toBe(
      "Membaca halaman: https://a.id",
    );
  });
});
