/**
 * list_models 工具
 * 查询上游可用的图像/视频模型列表，供 AI 决定 generate_image 等工具的 model 参数。
 */

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "../config.js";
import { refreshModels, getCachedModels } from "../utils/model-registry.js";

const ListModelsSchema = {
  filter: z
    .string()
    .optional()
    .describe("可选子串过滤，如 'image'、'flux'、'video'；留空返回全部模型。"),
  refresh: z
    .boolean()
    .optional()
    .describe("是否强制重新拉取上游模型列表（默认使用缓存）。"),
};

const ListModelsOutputSchema = z.object({
  success: z.boolean(),
  models: z.array(z.string()).describe("可用模型 ID 列表"),
  source: z.enum(["upstream", "fallback"]).describe("模型来源：上游探测或空回退"),
  fetchedAt: z.string().optional().describe("模型列表拉取时间（ISO）"),
  note: z.string().describe("使用说明"),
});

export function registerListModelsTool(server: McpServer) {
  server.registerTool(
    "list_models",
    {
      title: "List Models",
      description:
        "查询上游中转站可用的模型列表。在调用 generate_image/edit_image/generate_video 前可先用本工具确定 model 参数。注意：各模型具体支持生图还是视频需根据名称判断，本工具仅返回 ID。",
      inputSchema: ListModelsSchema,
      outputSchema: ListModelsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ filter, refresh }) => {
      let models = await refreshModels(Boolean(refresh));
      const { fetchedAt } = getCachedModels();

      if (filter && filter.trim()) {
        const needle = filter.trim().toLowerCase();
        models = models.filter((m) => m.toLowerCase().includes(needle));
      }

      const source = models.length > 0 ? "upstream" : "fallback";
      const note =
        models.length > 0
          ? "将这些模型 ID 作为 generate_image/edit_image/generate_video 的 model 参数传入。若某模型参数被拒，工具会返回 errorCode 与 suggestedValues，请据此重试。"
          : "未能从上游获取到模型列表。请检查 API_KEY 与 API_BASE_URL，或直接在 env 中配置 IMAGE_MODEL/EDIT_MODEL/VIDEO_MODEL。";

      return {
        content: [
          {
            type: "text" as const,
            text:
              `✅ 可用模型 (${models.length})${filter ? ` [filter=${filter}]` : ""}:\n` +
              (models.length > 0 ? models.map((m) => `  - ${m}`).join("\n") : "  (空)") +
              `\nℹ️ ${note}`,
          },
        ],
        structuredContent: {
          success: true,
          models,
          source,
          fetchedAt: fetchedAt > 0 ? new Date(fetchedAt).toISOString() : undefined,
          note,
        },
      };
    }
  );
}
