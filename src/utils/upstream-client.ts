/**
 * 统一上游客户端
 * 封装 fetch 调用与错误解析，供所有工具复用。
 */

import { config } from "../config.js";
import type {
  UpstreamError,
  ToolErrorCode,
  UpstreamErrorBody,
  ModelsResponse,
} from "../types/index.js";

/** callUpstream 的返回值 */
export interface UpstreamResult {
  ok: boolean;
  status: number;
  data: unknown;
  /** 规范化后的错误（仅在 !ok 时有值） */
  error: UpstreamError;
}

/** 常用参数建议值，用于 error 的 suggestedValues / retryHint */
const PARAM_SUGGESTIONS: Record<string, string[]> = {
  size: ["1024x1024", "1024x1536", "1536x1024", "512x512", "1:1", "16:9", "9:16"],
  aspect_ratio: ["1:1", "16:9", "9:16", "4:3", "3:4"],
  resolution_name: ["480p", "720p"],
  video_length: ["6", "10", "15"],
  n: ["1", "2"],
  response_format: ["b64_json", "url"],
};

/**
 * 解析上游错误文本为规范化的 UpstreamError。
 * 兼容 OpenAI 标准 { error: { message, param, code } } 与纯文本。
 */
export function parseUpstreamError(
  status: number,
  rawText: string,
  attempted?: Record<string, unknown>
): UpstreamError {
  let body: UpstreamErrorBody | undefined;
  try {
    const parsed = JSON.parse(rawText) as { error?: UpstreamErrorBody };
    body = parsed?.error;
  } catch {
    // 非 JSON，按纯文本处理
  }

  const message =
    body?.message?.trim() ||
    rawText.trim() ||
    `上游返回 HTTP ${status}`;
  const param = body?.param;
  const upstreamCode = (body?.code || "").toString().toLowerCase();

  let code: ToolErrorCode;
  if (status === 401 || status === 403) {
    code = "AUTH_ERROR";
  } else if (status === 429) {
    code = "RATE_LIMIT";
  } else if (status === 404 || /model/.test(message) || /model/.test(upstreamCode)) {
    code = "MODEL_NOT_FOUND";
  } else if (status >= 500) {
    code = "UPSTREAM_ERROR";
  } else if (param || /invalid|unsupported|not_allowed|must_be|参数|不支持/.test(message + upstreamCode)) {
    code = "PARAM_REJECTED";
  } else if (status >= 400) {
    code = "PARAM_REJECTED";
  } else {
    code = "UNKNOWN_ERROR";
  }

  const error: UpstreamError = { code, message, status };

  if (param) {
    error.rejectedParam = String(param);
    const key = String(param).replace(/^.*\./, ""); // 兼容 "video_config.aspect_ratio"
    if (attempted && attempted[key] !== undefined) {
      error.attemptedValue = String(attempted[key]);
    }
    if (PARAM_SUGGESTIONS[key]) {
      error.suggestedValues = PARAM_SUGGESTIONS[key];
    }
  }
  return error;
}

/** 网络层/超时错误（无 HTTP 响应） */
export function networkError(message: string, timeout = false): UpstreamError {
  return {
    code: timeout ? "TIMEOUT" : "NETWORK_ERROR",
    message,
    status: 0,
  };
}

/**
 * 统一调用上游 POST 端点。
 * @param path 相对路径，如 "/images/generations"（会拼到 apiBaseUrl 后）
 * @param body 请求体
 * @param timeoutMs 超时毫秒
 * @param attempted 请求体中用于错误提示的参数快照
 */
export async function callUpstream(
  path: string,
  body: Record<string, unknown>,
  timeoutMs = 120_000,
  attempted?: Record<string, unknown>
): Promise<UpstreamResult> {
  const url = `${config.apiBaseUrl}${path}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    const isTimeout = error instanceof Error && error.name === "AbortError";
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      status: 0,
      data: null,
      error: networkError(message, isTimeout),
    };
  }
  clearTimeout(timeoutId);

  const rawText = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      data: null,
      error: parseUpstreamError(response.status, rawText, attempted),
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(rawText);
  } catch {
    data = null;
  }
  return {
    ok: true,
    status: response.status,
    data,
    error: { code: "UNKNOWN_ERROR", message: "", status: response.status },
  };
}

/**
 * 拉取上游模型列表（GET {apiBaseUrl}/models）。
 * 失败返回空数组，不抛错、不阻断服务。
 */
export async function fetchModels(): Promise<string[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${config.apiBaseUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${config.apiKey}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn(`⚠️ 拉取模型列表失败: HTTP ${response.status}`);
      return [];
    }
    const data = (await response.json()) as ModelsResponse;
    const ids = (data.data || [])
      .map((item) => item?.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    return ids;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`⚠️ 拉取模型列表出错: ${message}`);
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}
