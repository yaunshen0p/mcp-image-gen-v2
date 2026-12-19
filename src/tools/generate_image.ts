import { z } from "zod";
import { config } from "../config.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { saveImages } from "../utils/media-output.js";
import { callUpstream } from "../utils/upstream-client.js";
import { resolveModel } from "../utils/model-registry.js";
import { toolError, toolErrorFromUpstream } from "../utils/tool-error.js";
import type { ImageGenerationResponse, ExtraBody } from "../types/index.js";

/**
 * generate_image 工具参数
 * 所有取值均按中转站规范透传，不在服务端做枚举限制。
 */
const GenerateImageSchema = {
  prompt: z.string().describe("图像描述提示词（建议英文）。"),
  n: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("生成数量（可选）。取值按你的中转站规范，如 1、2、4。"),
  size: z
    .string()
    .optional()
    .describe(
      "图片尺寸/宽高比（可选，透传给上游）。按中转站规范填，如 1024x1024、1536x1024、1:1、16:9。不填则由上游使用默认值。"
    ),
  model: z
    .string()
    .optional()
    .describe("模型 ID（可选）。可先用 list_models 查询；不填则按 env 或探测结果解析。"),
  extra_body: z
    .record(z.unknown())
    .optional()
    .describe(
      "任意额外请求字段（可选），会合并进上游请求体。用于透传中转站特有参数，如 quality、style、seed 等。"
    ),
};

// 不声明 outputSchema：透传模式下输出字段动态，且需保证错误 structuredContent 能被 SDK 原样返回。
export function registerGenerateImageTool(server: McpServer) {
  server.registerTool(
    "generate_image",
    {
      title: "Generate Image",
      description:
        "调用云端 AI 模型生成图像并保存到服务器本地。所有参数按你的中转站规范透传；若参数被拒，工具会返回 errorCode 与 suggestedValues，请据此修正后重试。兼容上游返回 url 或 b64_json。",
      inputSchema: GenerateImageSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ prompt, n, size, model, extra_body }) => {
      if (!config.apiKey) {
        return toolError("AUTH_ERROR", "服务端未配置 API_KEY，无法生成图像。");
      }

      console.log(`🎨 收到生图请求: "${prompt}" [size=${size ?? "default"}, model=${model ?? "auto"}]`);

      const resolvedModel = resolveModel("image", model);
      const knownFields: Record<string, unknown> = {
        model: resolvedModel,
        prompt,
        response_format: config.imageResponseFormat,
        stream: false,
      };
      if (n !== undefined) knownFields.n = n;
      if (size !== undefined) knownFields.size = size;

      // 浅合并：extra_body 先展开，已定义的已知字段覆盖之
      const requestBody: Record<string, unknown> = {
        ...((extra_body as ExtraBody) || {}),
        ...knownFields,
      };

      const result = await callUpstream(
        "/images/generations",
        requestBody,
        120_000,
        { ...requestBody }
      );

      if (!result.ok) {
        return toolErrorFromUpstream(result.error);
      }

      const data = result.data as ImageGenerationResponse;
      const items = Array.isArray(data?.data) ? data.data : [];
      const images = await saveImages(items);

      if (images.length === 0) {
        return toolError("EMPTY_RESULT", "上游返回为空或无法解析（既无 url 也无 b64_json）。");
      }

      const summary = images
        .map((img, i) => `🖼️ 图片 ${i + 1}: ${img.localPath} (${img.mimeType}, ${img.bytes} bytes)`)
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `✅ 已生成并保存 ${images.length} 张图片:\n${summary}`,
          },
        ],
        structuredContent: {
          success: true,
          images,
          model: resolvedModel,
        },
      };
    }
  );
}
