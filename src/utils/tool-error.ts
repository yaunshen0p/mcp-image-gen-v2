/**
 * 结构化错误返回构造
 * 所有工具的错误路径统一走这里，向 AI 返回机器可读的 errorCode 与重试提示。
 */

import type { ToolErrorCode, ToolErrorOutput, UpstreamError } from "../types/index.js";

/** 各错误码的通用重试提示 */
const CODE_HINTS: Record<ToolErrorCode, string> = {
  PARAM_REJECTED:
    "该参数不被上游接受。请改用 suggestedValues 中的值，或去掉可选参数后重试。",
  MODEL_NOT_FOUND:
    "模型不存在或不可用。请调用 list_models 查询可用模型，再用正确的 model 参数重试。",
  AUTH_ERROR: "API Key 无效或无权限。请检查服务端 API_KEY 配置后重试。",
  RATE_LIMIT: "上游限流。请稍后重试。",
  UPSTREAM_ERROR: "上游服务暂时不可用。请稍后重试。",
  NETWORK_ERROR: "网络请求失败。请检查 API_BASE_URL 与网络连通性后重试。",
  TIMEOUT: "请求超时。请稍后重试，或缩短提示词降低生成耗时。",
  EMPTY_RESULT: "上游返回为空或格式无法解析。请简化参数后重试。",
  UNKNOWN_ERROR: "上游返回了无法识别的错误。请根据 message 调整参数后重试。",
};

/** 构造结构化错误结果 */
export function toolError(
  code: ToolErrorCode,
  message: string,
  extras: Partial<Pick<UpstreamError, "rejectedParam" | "attemptedValue" | "suggestedValues">> = {}
) {
  const structuredContent: ToolErrorOutput = {
    success: false,
    errorCode: code,
    message,
    rejectedParam: extras.rejectedParam,
    attemptedValue: extras.attemptedValue,
    suggestedValues: extras.suggestedValues,
    retryHint: CODE_HINTS[code],
  };

  // content 用人类/模型可读文本，包含关键字段
  const lines = [`❌ [${code}] ${message}`];
  if (extras.rejectedParam) {
    lines.push(`   被拒参数: ${extras.rejectedParam}`);
  }
  if (extras.attemptedValue !== undefined) {
    lines.push(`   尝试值: ${extras.attemptedValue}`);
  }
  if (extras.suggestedValues && extras.suggestedValues.length > 0) {
    lines.push(`   建议值: ${extras.suggestedValues.join(", ")}`);
  }
  lines.push(`   ↻ ${structuredContent.retryHint}`);

  return {
    content: [{ type: "text" as const, text: lines.join("\n") }],
    isError: true as const,
    structuredContent,
  };
}

/** 从 UpstreamError 直接构造错误结果 */
export function toolErrorFromUpstream(error: UpstreamError) {
  return toolError(error.code, error.message, {
    rejectedParam: error.rejectedParam,
    attemptedValue: error.attemptedValue,
    suggestedValues: error.suggestedValues,
  });
}
