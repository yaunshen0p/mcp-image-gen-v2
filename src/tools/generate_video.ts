import { z } from 'zod';
import { config } from '../config.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { saveMediaFromText } from '../utils/media-output.js';
import { callUpstream } from '../utils/upstream-client.js';
import { resolveModel } from '../utils/model-registry.js';
import { toolError, toolErrorFromUpstream } from '../utils/tool-error.js';
import type {
  VideoGenerationResponse,
  ChatMessage,
  TextContent,
  ImageUrlContent,
  ExtraBody,
} from '../types/index.js';
import {
  ImageUrlContentSchema,
  formatZodError,
  normalizeImageUrlContent,
} from '../utils/image-input.js';

/** generate_video 工具参数（视频相关参数全部字符串透传） */
const GenerateVideoSchema = {
  prompt: z.string().describe('视频描述提示词（建议英文）。'),
  image_url: ImageUrlContentSchema.optional().describe(
    '作为起点的静态图片（可选），OpenAI 标准 image_url 对象，支持 http(s) URL 或 data URL。强烈建议提供以获得图生视频效果。'
  ),
  aspect_ratio: z.string().optional().describe('视频宽高比（可选，透传），如 16:9、9:16、1:1。'),
  video_length: z.string().optional().describe('视频时长秒数（可选，透传），如 6、10、15。'),
  resolution_name: z.string().optional().describe('分辨率（可选，透传），如 480p、720p。'),
  preset: z.string().optional().describe('风格预设（可选，透传），如 fun、normal、custom。'),
  model: z.string().optional().describe('模型 ID（可选）。可先用 list_models 查询。'),
  extra_body: z
    .record(z.unknown())
    .optional()
    .describe('任意额外请求字段（可选），合并进上游请求体，透传中转站特有参数。'),
};

export function registerGenerateVideoTool(server: McpServer) {
  server.registerTool(
    "generate_video",
    {
      title: "Generate Video",
      description:
        '将文本提示词或静态图片转换为短视频并保存到服务器本地。视频参数按中转站规范透传；被拒时返回 errorCode 与 suggestedValues，请据此重试。',
      inputSchema: GenerateVideoSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({
      prompt,
      image_url,
      aspect_ratio,
      video_length,
      resolution_name,
      preset,
      model,
      extra_body,
    }) => {
      if (!config.apiKey) {
        return toolError('AUTH_ERROR', '服务端未配置 API_KEY，无法生成视频。');
      }

      let normalizedImageUrl: ImageUrlContent | undefined;
      if (image_url) {
        const imageResult = ImageUrlContentSchema.safeParse(image_url);
        if (!imageResult.success) {
          return toolError('PARAM_REJECTED', formatZodError('generate_video 参数不合法', imageResult.error), {
            rejectedParam: 'image_url',
          });
        }
        normalizedImageUrl = normalizeImageUrlContent(imageResult.data);
      }

      const resolvedModel = resolveModel('video', model);
      console.log(
        `🎬 收到视频生成请求: Prompt="${prompt}", Image="${normalizedImageUrl?.image_url.url || 'N/A'}", model=${resolvedModel}`
      );

      let messageContent: string | Array<TextContent | ImageUrlContent>;
      if (normalizedImageUrl) {
        messageContent = [
          { type: 'text', text: prompt },
          normalizedImageUrl,
        ];
      } else {
        messageContent = prompt;
      }

      const messages: ChatMessage[] = [{ role: 'user', content: messageContent }];

      const videoConfig: Record<string, string> = {};
      if (aspect_ratio !== undefined) videoConfig.aspect_ratio = aspect_ratio;
      if (video_length !== undefined) videoConfig.video_length = video_length;
      if (resolution_name !== undefined) videoConfig.resolution_name = resolution_name;
      if (preset !== undefined) videoConfig.preset = preset;

      const knownFields: Record<string, unknown> = {
        model: resolvedModel,
        messages,
        stream: false,
      };
      if (Object.keys(videoConfig).length > 0) knownFields.video_config = videoConfig;

      const requestBody: Record<string, unknown> = {
        ...((extra_body as ExtraBody) || {}),
        ...knownFields,
      };

      const result = await callUpstream('/chat/completions', requestBody, 300_000, {
        ...requestBody,
      });

      if (!result.ok) {
        return toolErrorFromUpstream(result.error);
      }

      const data = result.data as VideoGenerationResponse;
      const resultText = data?.choices?.[0]?.message?.content;

      if (!resultText) {
        return toolError('EMPTY_RESULT', '上游返回成功，但未能提取到视频内容。');
      }

      try {
        const video = await saveMediaFromText(resultText, 'video');
        return {
          content: [
            {
              type: 'text' as const,
              text: `✅ 视频已生成并保存: ${video.localPath} (${video.mimeType}, ${video.bytes} bytes)`,
            },
          ],
          structuredContent: {
            success: true,
            video,
            model: resolvedModel,
          },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return toolError('EMPTY_RESULT', `保存视频失败: ${message}`);
      }
    }
  );
}
