"use client";
// azure and openai, using same models. so using same LLMApi.
import {
  ApiPath,
  OPENAI_BASE_URL,
  DEFAULT_MODELS,
  OpenaiPath,
  Azure,
  REQUEST_TIMEOUT_MS,
  ServiceProvider,
} from "@/app/constant";
import {
  ChatMessageTool,
  useAccessStore,
  useAppConfig,
  useChatStore,
  usePluginStore,
} from "@/app/store";
import { collectModelsWithDefaultModel } from "@/app/utils/model";
import {
  preProcessImageContent,
  uploadImage,
  base64Image2Blob,
  streamWithThink,
} from "@/app/utils/chat";
import { cloudflareAIGatewayUrl } from "@/app/utils/cloudflare";
import { ModelSize, DalleQuality, DalleStyle } from "@/app/typing";

import {
  ChatOptions,
  getHeaders,
  LLMApi,
  LLMModel,
  LLMUsage,
  MultimodalContent,
  SpeechOptions,
} from "../api";
import Locale from "../../locales";
import { getClientConfig } from "@/app/config/client";
import {
  getMessageTextContent,
  isVisionModel,
  isDalle3 as _isDalle3,
  getTimeoutMSByModel,
} from "@/app/utils";
import { fetch } from "@/app/utils/stream";
import { parseUsage } from "@/app/utils/memes-features";
import {
  MAX_TOOL_ROUNDS,
  MEMES_TERMINAL_TOOL,
  MEMES_WEB_TOOLS,
  accumulateToolCallDeltas,
  isToolsUnsupportedError,
  parseToolArguments,
  shouldUseContextFallback,
  toolStatusText,
  type AccumulatedToolCall,
} from "@/app/utils/memes-tools";
import { parseRunCommandArgs } from "@/app/utils/memes-terminal";
import { executeMemesTerminal, executeMemesTool } from "@/app/utils/memes";

// Memes: last token usage reported by the endpoint (if any).
let lastMemesUsage: {
  prompt: number;
  completion: number;
  total: number;
} | null = null;
export function getLastMemesUsage() {
  return lastMemesUsage;
}
export function resetLastMemesUsage() {
  lastMemesUsage = null;
}

// Memes terminal tool: the loop stops here until the user approves this
// exact command (Izinkan sekali) or rejects it (Tolak). Rejection returns a
// tool result so the model continues without executing anything.
async function runMemesCommand(
  options: ChatOptions,
  args: Record<string, any>,
): Promise<{ content: string }> {
  const parsed = parseRunCommandArgs(args);
  if (!parsed) {
    return {
      content:
        "run_command gagal: argumen command kosong. Panggil lagi dengan command dan purpose yang jelas.",
    };
  }
  options.onMemesToolStatus?.("Menunggu persetujuan perintah");
  const approved = options.onMemesCommandApproval
    ? await options.onMemesCommandApproval(parsed)
    : false;
  if (!approved) {
    options.onMemesToolStatus?.("");
    return {
      content:
        "User menolak menjalankan perintah ini. Perintah tidak dijalankan. Lanjutkan tanpa eksekusi, jangan memaksa, dan jangan meminta user menjalankan perintah yang ditolak itu sendiri.",
    };
  }
  options.onMemesToolStatus?.("Menjalankan perintah di Altare");
  const result = await executeMemesTerminal(parsed.command, parsed.purpose);
  options.onMemesToolStatus?.("");
  return result;
}

export interface OpenAIListModelResponse {
  object: string;
  data: Array<{
    id: string;
    object: string;
    root: string;
  }>;
}

export interface RequestPayload {
  messages: {
    role: "developer" | "system" | "user" | "assistant" | "tool";
    content: string | MultimodalContent[] | null;
    tool_calls?: any[];
    tool_call_id?: string;
    name?: string;
  }[];
  tools?: any[];
  stream?: boolean;
  model: string;
  temperature: number;
  presence_penalty: number;
  frequency_penalty: number;
  top_p: number;
  max_tokens?: number;
  max_completion_tokens?: number;
}

export interface DalleRequestPayload {
  model: string;
  prompt: string;
  response_format: "url" | "b64_json";
  n: number;
  size: ModelSize;
  quality: DalleQuality;
  style: DalleStyle;
}

const modelsCache = new Map<string, { at: number; models: LLMModel[] }>();
const MODELS_CACHE_MS = 5 * 60 * 1000;

export class ChatGPTApi implements LLMApi {
  private disableListModels = false;

  path(path: string): string {
    const accessStore = useAccessStore.getState();

    let baseUrl = "";

    const isAzure = path.includes("deployments");
    if (accessStore.useCustomConfig) {
      if (isAzure && !accessStore.isValidAzure()) {
        throw Error(
          "incomplete azure config, please check it in your settings page",
        );
      }

      baseUrl = isAzure ? accessStore.azureUrl : accessStore.openaiUrl;
    }

    if (baseUrl.length === 0) {
      const isApp = !!getClientConfig()?.isApp;
      const apiPath = isAzure ? ApiPath.Azure : ApiPath.OpenAI;
      baseUrl = isApp ? OPENAI_BASE_URL : apiPath;
    }

    if (baseUrl.endsWith("/")) {
      baseUrl = baseUrl.slice(0, baseUrl.length - 1);
    }
    if (
      !baseUrl.startsWith("http") &&
      !isAzure &&
      !baseUrl.startsWith(ApiPath.OpenAI)
    ) {
      baseUrl = "https://" + baseUrl;
    }

    console.log("[Proxy Endpoint] ", baseUrl, path);

    // try rebuild url, when using cloudflare ai gateway in client
    return cloudflareAIGatewayUrl([baseUrl, path].join("/"));
  }

  async extractMessage(res: any) {
    if (res.error) {
      return "```\n" + JSON.stringify(res, null, 4) + "\n```";
    }
    // dalle3 model return url, using url create image message
    if (res.data) {
      let url = res.data?.at(0)?.url ?? "";
      const b64_json = res.data?.at(0)?.b64_json ?? "";
      if (!url && b64_json) {
        // uploadImage
        url = await uploadImage(base64Image2Blob(b64_json, "image/png"));
      }
      return [
        {
          type: "image_url",
          image_url: {
            url,
          },
        },
      ];
    }
    return res.choices?.at(0)?.message?.content ?? res;
  }

  async speech(options: SpeechOptions): Promise<ArrayBuffer> {
    const requestPayload = {
      model: options.model,
      input: options.input,
      voice: options.voice,
      response_format: options.response_format,
      speed: options.speed,
    };

    console.log("[Request] openai speech payload: ", requestPayload);

    const controller = new AbortController();
    options.onController?.(controller);

    try {
      const speechPath = this.path(OpenaiPath.SpeechPath);
      const speechPayload = {
        method: "POST",
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
        headers: getHeaders(),
      };

      // make a fetch request
      const requestTimeoutId = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS,
      );

      const res = await fetch(speechPath, speechPayload);
      clearTimeout(requestTimeoutId);
      return await res.arrayBuffer();
    } catch (e) {
      console.log("[Request] failed to make a speech request", e);
      throw e;
    }
  }

  async chat(options: ChatOptions) {
    const modelConfig = {
      ...useAppConfig.getState().modelConfig,
      ...useChatStore.getState().currentSession().mask.modelConfig,
      ...{
        model: options.config.model,
        providerName: options.config.providerName,
      },
    };

    let requestPayload: RequestPayload | DalleRequestPayload;

    const isDalle3 = _isDalle3(options.config.model);
    const isO1OrO3 =
      options.config.model.startsWith("o1") ||
      options.config.model.startsWith("o3") ||
      options.config.model.startsWith("o4-mini");
    const isGpt5 = options.config.model.startsWith("gpt-5");
    if (isDalle3) {
      const prompt = getMessageTextContent(
        options.messages.slice(-1)?.pop() as any,
      );
      requestPayload = {
        model: options.config.model,
        prompt,
        // URLs are only valid for 60 minutes after the image has been generated.
        response_format: "b64_json", // using b64_json, and save image in CacheStorage
        n: 1,
        size: options.config?.size ?? "1024x1024",
        quality: options.config?.quality ?? "standard",
        style: options.config?.style ?? "vivid",
      };
    } else {
      // Memes: if the user attached images, send multimodal content even
      // when the custom model name is not in the vision regex list. The
      // image is a browser-local data URL; nothing is stored server-side.
      const hasAttachedImages = options.messages.some(
        (m) =>
          Array.isArray(m.content) &&
          m.content.some((part: any) => part?.type === "image_url"),
      );
      const visionModel =
        isVisionModel(options.config.model) || hasAttachedImages;
      const messages: ChatOptions["messages"] = [];
      for (const v of options.messages) {
        const content = visionModel
          ? await preProcessImageContent(v.content)
          : getMessageTextContent(v);
        if (!(isO1OrO3 && v.role === "system"))
          messages.push({ role: v.role, content });
      }

      // O1 not support image, tools (plugin in ChatGPTNextWeb) and system, stream, logprobs, temperature, top_p, n, presence_penalty, frequency_penalty yet.
      requestPayload = {
        messages,
        stream: options.config.stream,
        model: modelConfig.model,
        temperature: !isO1OrO3 && !isGpt5 ? modelConfig.temperature : 1,
        presence_penalty: !isO1OrO3 ? modelConfig.presence_penalty : 0,
        frequency_penalty: !isO1OrO3 ? modelConfig.frequency_penalty : 0,
        top_p: !isO1OrO3 ? modelConfig.top_p : 1,
        // max_tokens: Math.max(modelConfig.max_tokens, 1024),
        // Please do not ask me why not send max_tokens, no reason, this param is just shit, I dont want to explain anymore.
      };

      if (isGpt5) {
        // Remove max_tokens if present
        delete requestPayload.max_tokens;
        // Add max_completion_tokens (or max_completion_tokens if that's what you meant)
        requestPayload["max_completion_tokens"] = modelConfig.max_tokens;
      } else if (isO1OrO3) {
        // by default the o1/o3 models will not attempt to produce output that includes markdown formatting
        // manually add "Formatting re-enabled" developer message to encourage markdown inclusion in model responses
        // (https://learn.microsoft.com/en-us/azure/ai-services/openai/how-to/reasoning?tabs=python-secure#markdown-output)
        requestPayload["messages"].unshift({
          role: "developer",
          content: "Formatting re-enabled",
        });

        // o1/o3 uses max_completion_tokens to control the number of tokens (https://platform.openai.com/docs/guides/reasoning#controlling-costs)
        requestPayload["max_completion_tokens"] = modelConfig.max_tokens;
      }

      // add max_tokens to vision model
      if (visionModel && !isO1OrO3 && !isGpt5) {
        requestPayload["max_tokens"] = Math.max(modelConfig.max_tokens, 4000);
      }
    }

    console.log("[Request] openai payload: ", requestPayload);

    const shouldStream = !isDalle3 && !!options.config.stream;
    const controller = new AbortController();
    options.onController?.(controller);

    try {
      let chatPath = "";
      if (modelConfig.providerName === ServiceProvider.Azure) {
        // find model, and get displayName as deployName
        const { models: configModels, customModels: configCustomModels } =
          useAppConfig.getState();
        const {
          defaultModel,
          customModels: accessCustomModels,
          useCustomConfig,
        } = useAccessStore.getState();
        const models = collectModelsWithDefaultModel(
          configModels,
          [configCustomModels, accessCustomModels].join(","),
          defaultModel,
        );
        const model = models.find(
          (model) =>
            model.name === modelConfig.model &&
            model?.provider?.providerName === ServiceProvider.Azure,
        );
        chatPath = this.path(
          (isDalle3 ? Azure.ImagePath : Azure.ChatPath)(
            (model?.displayName ?? model?.name) as string,
            useCustomConfig ? useAccessStore.getState().azureApiVersion : "",
          ),
        );
      } else {
        chatPath = this.path(
          isDalle3 ? OpenaiPath.ImagePath : OpenaiPath.ChatPath,
        );
      }
      if (shouldStream) {
        const [pluginTools, pluginFuncs] = usePluginStore
          .getState()
          .getAsTools(
            useChatStore.getState().currentSession().mask?.plugin || [],
          );
        // Memes: model polos + tool call dari Memes. Model meminta
        // web_search/read_url, Memes mengeksekusi ke SearXNG. run_command
        // hanya dikirim bila toggle Terminal user ON dan env server
        // terkonfigurasi, dan berhenti menunggu persetujuan per perintah.
        const memesToolsOn = !!options.memesWebTools && !isDalle3;
        const memesTerminalOn = !!options.memesTerminalTools && !isDalle3;
        let memesToolUsed = false;
        let memesFallbackUsed = false;
        const memesFuncs: Record<string, Function> = {};
        if (memesToolsOn) {
          for (const name of ["web_search", "read_url"]) {
            memesFuncs[name] = async (args: Record<string, any>) => {
              memesToolUsed = true;
              options.onMemesToolStatus?.(toolStatusText(name, args));
              const result = await executeMemesTool(name, args);
              if (result.sources.length > 0) {
                options.onMemesSources?.(result.sources);
              }
              options.onMemesToolStatus?.("");
              return { content: result.content };
            };
          }
        }
        if (memesTerminalOn) {
          memesFuncs["run_command"] = async (args: Record<string, any>) => {
            memesToolUsed = true;
            return runMemesCommand(options, args);
          };
        }
        const tools = [
          ...(pluginTools as any[]),
          ...(memesToolsOn ? MEMES_WEB_TOOLS : []),
          ...(memesTerminalOn ? [MEMES_TERMINAL_TOOL] : []),
        ];
        const funcs = { ...pluginFuncs, ...memesFuncs };
        const lastUserText = getMessageTextContent(
          [...options.messages].reverse().find((m) => m.role === "user") as any,
        );
        const tryContextFallback = async (
          payload: any,
          toolsRejected: boolean,
        ): Promise<boolean> => {
          if (memesFallbackUsed || !options.onMemesContextFallback) {
            return false;
          }
          if (
            !shouldUseContextFallback({
              toolsOffered: memesToolsOn,
              toolUsed: memesToolUsed,
              toolsRejected,
              lastUserText,
            })
          ) {
            return false;
          }
          const context = await options.onMemesContextFallback();
          if (!context) return false;
          memesFallbackUsed = true;
          options.onMemesToolStatus?.(
            "Mode cadangan: konteks pencarian disuntikkan (endpoint/model tidak memakai tool call)",
          );
          payload.messages = [
            ...payload.messages,
            { role: "system", content: context },
          ];
          return true;
        };
        // console.log("getAsTools", tools, funcs);
        streamWithThink(
          chatPath,
          requestPayload,
          getHeaders(),
          tools as any,
          funcs,
          controller,
          // parseSSE
          (text: string, runTools: ChatMessageTool[]) => {
            // console.log("parseSSE", text, runTools);
            const json = JSON.parse(text);
            if (json.usage) {
              lastMemesUsage = parseUsage(json.usage) ?? lastMemesUsage;
            }
            const choices = json.choices as Array<{
              delta: {
                content: string;
                tool_calls: ChatMessageTool[];
                reasoning_content: string | null;
              };
            }>;

            if (!choices?.length) return { isThinking: false, content: "" };

            const tool_calls = choices[0]?.delta?.tool_calls;
            if (tool_calls?.length > 0) {
              accumulateToolCallDeltas(
                runTools as AccumulatedToolCall[],
                tool_calls,
              );
            }

            const reasoning = choices[0]?.delta?.reasoning_content;
            const content = choices[0]?.delta?.content;

            // Skip if both content and reasoning_content are empty or null
            if (
              (!reasoning || reasoning.length === 0) &&
              (!content || content.length === 0)
            ) {
              return {
                isThinking: false,
                content: "",
              };
            }

            if (reasoning && reasoning.length > 0) {
              return {
                isThinking: true,
                content: reasoning,
              };
            } else if (content && content.length > 0) {
              return {
                isThinking: false,
                content: content,
              };
            }

            return {
              isThinking: false,
              content: "",
            };
          },
          // processToolMessage, include tool_calls message and tool call results
          (
            requestPayload: RequestPayload,
            toolCallMessage: any,
            toolCallResult: any[],
          ) => {
            // @ts-ignore
            requestPayload?.messages?.splice(
              // @ts-ignore
              requestPayload?.messages?.length,
              0,
              toolCallMessage,
              ...toolCallResult,
            );
          },
          {
            ...options,
            maxToolRounds: MAX_TOOL_ROUNDS,
            onStreamHttpError: async (
              status: number,
              errText: string,
              payload: any,
            ) => {
              if (!memesToolsOn || status !== 400) return false;
              if (!isToolsUnsupportedError(errText)) return false;
              return tryContextFallback(payload, true);
            },
            onFinish: async (message: string, res: Response) => {
              if (
                memesToolsOn &&
                !memesToolUsed &&
                !memesFallbackUsed &&
                shouldUseContextFallback({
                  toolsOffered: true,
                  toolUsed: false,
                  toolsRejected: false,
                  lastUserText,
                }) &&
                options.onMemesContextFallback
              ) {
                // Model answered a web-needing question without calling
                // the tool: honest fallback, one context-injected retry.
                const payload: any = requestPayload;
                if (await tryContextFallback(payload, false)) {
                  streamWithThink(
                    chatPath,
                    payload,
                    getHeaders(),
                    pluginTools as any,
                    pluginFuncs,
                    controller,
                    (text: string) => {
                      const json = JSON.parse(text);
                      if (json.usage) {
                        lastMemesUsage =
                          parseUsage(json.usage) ?? lastMemesUsage;
                      }
                      const c = json.choices?.[0]?.delta?.content ?? "";
                      return { isThinking: false, content: c };
                    },
                    () => {},
                    { ...options, maxToolRounds: MAX_TOOL_ROUNDS },
                  );
                  return;
                }
              }
              options.onFinish(message, res);
            },
          },
        );
      } else {
        // Memes: non-streaming tool call loop (max MAX_TOOL_ROUNDS total,
        // web_search/read_url and run_command share the same budget).
        const payload: any = requestPayload;
        const memesToolsOn = !!options.memesWebTools && !isDalle3;
        const memesTerminalOn = !!options.memesTerminalTools && !isDalle3;
        const memesAnyToolsOn = memesToolsOn || memesTerminalOn;
        const memesToolDefs = [
          ...(memesToolsOn ? MEMES_WEB_TOOLS : []),
          ...(memesTerminalOn ? [MEMES_TERMINAL_TOOL] : []),
        ];
        let memesToolUsed = false;
        let memesFallbackUsed = false;
        const lastUserText = getMessageTextContent(
          [...options.messages].reverse().find((m) => m.role === "user") as any,
        );
        const runOnce = async (withTools: boolean) => {
          const chatPayload = {
            method: "POST",
            body: JSON.stringify({
              ...payload,
              tools: withTools ? memesToolDefs : undefined,
            }),
            signal: controller.signal,
            headers: getHeaders(),
          };
          const requestTimeoutId = setTimeout(
            () => controller.abort(),
            getTimeoutMSByModel(options.config.model),
          );
          const res = await fetch(chatPath, chatPayload);
          clearTimeout(requestTimeoutId);
          const resJson = await res.json().catch(() => ({}));
          if (resJson?.usage) {
            lastMemesUsage = parseUsage(resJson.usage) ?? lastMemesUsage;
          }
          return { res, resJson };
        };
        const applyFallback = async (toolsRejected: boolean) => {
          if (memesFallbackUsed || !options.onMemesContextFallback) {
            return false;
          }
          if (
            !shouldUseContextFallback({
              toolsOffered: memesToolsOn,
              toolUsed: memesToolUsed,
              toolsRejected,
              lastUserText,
            })
          ) {
            return false;
          }
          const context = await options.onMemesContextFallback();
          if (!context) return false;
          memesFallbackUsed = true;
          options.onMemesToolStatus?.(
            "Mode cadangan: konteks pencarian disuntikkan (endpoint/model tidak memakai tool call)",
          );
          payload.messages = [
            ...payload.messages,
            { role: "system", content: context },
          ];
          return true;
        };

        let { res, resJson } = await runOnce(memesAnyToolsOn);
        if (
          memesToolsOn &&
          res.status === 400 &&
          isToolsUnsupportedError(JSON.stringify(resJson)) &&
          (await applyFallback(true))
        ) {
          ({ res, resJson } = await runOnce(false));
        }
        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          const toolCalls = resJson?.choices?.[0]?.message?.tool_calls ?? [];
          if (!memesAnyToolsOn || !toolCalls.length) break;
          payload.messages = [
            ...payload.messages,
            {
              role: "assistant",
              content: resJson.choices[0].message.content ?? null,
              tool_calls: toolCalls,
            },
          ];
          for (const call of toolCalls) {
            const name = call?.function?.name ?? "";
            const args = parseToolArguments(call?.function?.arguments);
            memesToolUsed = true;
            options.onMemesToolStatus?.(toolStatusText(name, args));
            options.onBeforeTool?.({
              id: call.id,
              type: call.type,
              function: { name, arguments: call?.function?.arguments },
            });
            const result =
              name === "run_command" && memesTerminalOn
                ? { ...(await runMemesCommand(options, args)), sources: [] }
                : (name === "web_search" || name === "read_url") && memesToolsOn
                ? await executeMemesTool(name, args)
                : { content: `Tool tidak dikenal: ${name}`, sources: [] };
            if (result.sources.length > 0) {
              options.onMemesSources?.(result.sources);
            }
            options.onAfterTool?.({
              id: call.id,
              type: call.type,
              function: { name, arguments: call?.function?.arguments },
              content: result.content,
              isError: false,
            });
            options.onMemesToolStatus?.("");
            payload.messages.push({
              role: "tool",
              tool_call_id: call.id,
              name,
              content: result.content,
            });
          }
          const lastRound = round === MAX_TOOL_ROUNDS - 1;
          if (lastRound) {
            payload.messages.push({
              role: "system",
              content:
                "Batas putaran tool tercapai. Jawab sekarang dari hasil tool yang sudah ada, cantumkan sumbernya, jangan panggil tool lagi.",
            });
          }
          ({ res, resJson } = await runOnce(!lastRound));
        }
        if (
          memesToolsOn &&
          !memesToolUsed &&
          !resJson?.error &&
          (await applyFallback(false))
        ) {
          ({ res, resJson } = await runOnce(false));
        }
        const message = await this.extractMessage(resJson);
        options.onFinish(message, res);
      }
    } catch (e) {
      console.log("[Request] failed to make a chat request", e);
      options.onError?.(e as Error);
    }
  }
  async usage() {
    const formatDate = (d: Date) =>
      `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, "0")}-${d
        .getDate()
        .toString()
        .padStart(2, "0")}`;
    const ONE_DAY = 1 * 24 * 60 * 60 * 1000;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startDate = formatDate(startOfMonth);
    const endDate = formatDate(new Date(Date.now() + ONE_DAY));

    const [used, subs] = await Promise.all([
      fetch(
        this.path(
          `${OpenaiPath.UsagePath}?start_date=${startDate}&end_date=${endDate}`,
        ),
        {
          method: "GET",
          headers: getHeaders(),
        },
      ),
      fetch(this.path(OpenaiPath.SubsPath), {
        method: "GET",
        headers: getHeaders(),
      }),
    ]);

    if (used.status === 401) {
      throw new Error(Locale.Error.Unauthorized);
    }

    if (!used.ok || !subs.ok) {
      throw new Error("Failed to query usage from openai");
    }

    const response = (await used.json()) as {
      total_usage?: number;
      error?: {
        type: string;
        message: string;
      };
    };

    const total = (await subs.json()) as {
      hard_limit_usd?: number;
    };

    if (response.error && response.error.type) {
      throw Error(response.error.message);
    }

    if (response.total_usage) {
      response.total_usage = Math.round(response.total_usage) / 100;
    }

    if (total.hard_limit_usd) {
      total.hard_limit_usd = Math.round(total.hard_limit_usd * 100) / 100;
    }

    return {
      used: response.total_usage,
      total: total.hard_limit_usd,
    } as LLMUsage;
  }

  async models(): Promise<LLMModel[]> {
    // Memes: import models automatically from the configured endpoint
    // (server BASE_URL via /api/openai, or the user's custom endpoint).
    // Falls back silently to the built-in list on any failure.
    if (this.disableListModels) {
      return DEFAULT_MODELS.slice();
    }
    const cacheKey = this.path(OpenaiPath.ListModelPath);
    const cached = modelsCache.get(cacheKey);
    if (cached && Date.now() - cached.at < MODELS_CACHE_MS) {
      return cached.models;
    }
    try {
      const res = await fetch(cacheKey, {
        method: "GET",
        headers: { ...getHeaders() },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const resJson = (await res.json()) as OpenAIListModelResponse;
      const ids = (resJson.data ?? [])
        .map((m) => m.id)
        .filter((id) => typeof id === "string" && id.length > 0);
      if (ids.length === 0) return DEFAULT_MODELS.slice();

      let seq = 1000;
      const remote: LLMModel[] = ids.map((id) => ({
        name: id,
        available: true,
        sorted: seq++,
        provider: {
          id: "openai",
          providerName: "OpenAI",
          providerType: "openai",
          sorted: 1,
        },
      }));
      // merge: remote first, built-ins that are not already listed stay
      const seen = new Set(remote.map((m) => m.name));
      const merged = [
        ...remote,
        ...DEFAULT_MODELS.filter((m) => !seen.has(m.name)),
      ];
      modelsCache.set(cacheKey, { at: Date.now(), models: merged });
      console.log("[Models] imported", ids.length, "from endpoint");
      return merged;
    } catch (e) {
      console.log("[Models] import failed, using built-in list", e);
      return DEFAULT_MODELS.slice();
    }
  }
}
export { OpenaiPath };
