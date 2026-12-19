import { z } from 'zod';
import { config } from '../config.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { saveMediaFromText } from '../utils/media-output.js';
import { callUpstream } from '../utils/upstream-client.js';
import { resolveModel } from '../utils/model-registry.js';
import { toolError, toolErrorFromUpstream } from '../utils/tool-error.js';
import type { ImageEditResponse, ChatMessage, ExtraBody } from '../types/index.js';
import {
  ImageUrlContentSchema,
  formatZodError,
  normalizeImageUrlContent,
} from '../utils/image-input.js';

/** edit_image 工具参数（透传，不限制枚举） */
const EditImageSchema = {
  image_url: ImageUrlContentSchema.describe(
    '基础图片，必须使用 OpenAI 标准 image_url 对象，支持 http(s) URL 或 data URL。'
  ),
  prompt: z.string().describe('描述如何修改图片的详细提示词（建议英文）。'),
  size: z
    .string()
    .optional()
    .describe('输出尺寸（可选，透传给上游），如 1024x1024。按中转站规范填写。'),
  model: z.string().optional().describe('模型 ID（可选）。可先用 list_models 查询。'),
  extra_body: z
    .record(z.unknown())
    .optional()
    .describe('任意额外请求字段（可选），合并进上游请求体，透传中转站特有参数。'),
};

export function registerEditImageTool(server: McpServer) {
  server.registerTool(
    "edit_image",
    {
      title: "Edit Image",
      description:
        '根据图片和提示词修改/重绘图片，结果保存到服务器本地。参数按中转站规范透传；被拒时返回 errorCode 与 suggestedValues。image_url 必须是 OpenAI 标准对象格式。',
      inputSchema: EditImageSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ image_url, prompt, size, model, extra_body }) => {
      if (!config.apiKey) {
        return toolError('AUTH_ERROR', '服务端未配置 API_KEY，无法修改图像。');
      }

      const imageResult = ImageUrlContentSchema.safeParse(image_url);
      if (!imageResult.success) {
        return toolError('PARAM_REJECTED', formatZodError('edit_image 参数不合法', imageResult.error), {
          rejectedParam: 'image_url',
        });
      }

      const normalizedImageUrl = normalizeImageUrlContent(imageResult.data);
      const resolvedModel = resolveModel('edit', model);

      console.log(
        `🎨 收到修图请求: URL="${normalizedImageUrl.image_url.url}", model=${resolvedModel}`
      );

      const messages: ChatMessage[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            normalizedImageUrl,
          ],
        },
      ];

      const knownFields: Record<string, unknown> = {
        model: resolvedModel,
        messages,
        stream: false,
      };
      // 修复旧版死参数：size 真正下发
      if (size !== undefined) knownFields.size = size;

      const requestBody: Record<string, unknown> = {
        ...((extra_body as ExtraBody) || {}),
        ...knownFields,
      };

      const result = await callUpstream('/chat/completions', requestBody, 120_000, {
        ...requestBody,
      });

      if (!result.ok) {
        return toolErrorFromUpstream(result.error);
      }

      const data = result.data as ImageEditResponse;
      const resultText = data?.choices?.[0]?.message?.content;

      if (!resultText) {
        return toolError('EMPTY_RESULT', '上游返回成功，但未能提取到图片内容。');
      }

      try {
        const image = await saveMediaFromText(resultText, 'image');
        return {
          content: [
            {
              type: 'text' as const,
              text: `✅ 编辑完成，图片已保存: ${image.localPath} (${image.mimeType}, ${image.bytes} bytes)`,
            },
          ],
          structuredContent: {
            success: true,
            image,
            model: resolvedModel,
          },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return toolError('EMPTY_RESULT', `保存编辑结果失败: ${message}`);
      }
    }
  );
}
