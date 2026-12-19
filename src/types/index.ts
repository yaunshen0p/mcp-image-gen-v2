/**
 * 统一类型定义模块
 * 集中管理所有共享的 TypeScript 接口和类型
 */

// ============================================================================
// 错误码与错误结构
// ============================================================================

/** 工具级结构化错误码 */
export type ToolErrorCode =
  | "PARAM_REJECTED"
  | "MODEL_NOT_FOUND"
  | "AUTH_ERROR"
  | "RATE_LIMIT"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "EMPTY_RESULT"
  | "UNKNOWN_ERROR";

/** 从上游错误体解析出的规范化错误 */
export interface UpstreamError {
  code: ToolErrorCode;
  message: string;
  status: number;
  rejectedParam?: string;
  attemptedValue?: string;
  suggestedValues?: string[];
}

/** 工具返回给客户端的结构化错误内容 */
export interface ToolErrorOutput {
  success: false;
  errorCode: ToolErrorCode;
  message: string;
  rejectedParam?: string;
  attemptedValue?: string;
  suggestedValues?: string[];
  retryHint: string;
  [key: string]: unknown;
}

// ============================================================================
// API 响应类型
// ============================================================================

/** 图像生成 API 响应格式 */
export interface ImageGenerationResponse {
  data?: Array<{
    url?: string;
    b64_json?: string;
  }>;
  error?: {
    message?: string;
    type?: string;
    param?: string | null;
    code?: string | null;
  };
}

/** 上游通用错误体（chat/completions 与 images 共用） */
export interface UpstreamErrorBody {
  message?: string;
  type?: string;
  param?: string | null;
  code?: string | null;
}

/** 图像编辑 API 响应格式 */
export interface ImageEditResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: UpstreamErrorBody;
}

/** 视频生成 API 响应格式 */
export interface VideoGenerationResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: UpstreamErrorBody;
}

/** /v1/models 响应格式 */
export interface ModelsResponse {
  data?: Array<{ id?: string }>;
  error?: UpstreamErrorBody;
}

// ============================================================================
// 统计类型
// ============================================================================

/** 工具调用统计 */
export interface ToolCallStats {
  generate_image: number;
  edit_image: number;
  generate_video: number;
  list_models: number;
}

/** 服务器统计信息 */
export interface Stats {
  startTime: number;
  totalRequests: number;
  toolCalls: ToolCallStats;
}

// ============================================================================
// MCP 相关类型
// ============================================================================

/** MCP 工具响应内容 */
export interface ToolContent {
  type: "text";
  text: string;
}

/** MCP 工具响应 */
export interface ToolResponse {
  content: ToolContent[];
  isError?: boolean;
}

// ============================================================================
// 工具输出 Schema 类型（用于 structuredContent）
// ============================================================================

/** 落盘后的媒体元数据 */
export interface SavedMediaOutput {
  localPath: string;
  mimeType: string;
  bytes: number;
  url?: string;
  base64?: string;
}

/** 图像生成输出 */
export interface ImageGenerationOutput {
  success: boolean;
  images: SavedMediaOutput[];
  model?: string;
  error?: string;
}

/** 图像编辑输出 */
export interface ImageEditOutput {
  success: boolean;
  image: SavedMediaOutput;
  model?: string;
  error?: string;
}

/** 视频生成输出 */
export interface VideoGenerationOutput {
  success: boolean;
  video: SavedMediaOutput;
  model?: string;
  error?: string;
}

// ============================================================================
// API 请求类型
// ============================================================================

/** 消息内容类型 */
export interface TextContent {
  type: "text";
  text: string;
}

export interface ImageUrlContent {
  type: "image_url";
  image_url: {
    url: string;
  };
}

export type MessageContent = string | Array<TextContent | ImageUrlContent>;

/** 聊天消息 */
export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: MessageContent;
}

/** 视频配置 */
export interface VideoConfig {
  aspect_ratio?: "16:9" | "9:16" | "1:1" | "2:3" | "3:2";
  video_length?: "6" | "10" | "15";
  resolution_name?: "480p" | "720p";
  preset?: "fun" | "normal" | "spicy" | "custom";
}

/** 额外透传字段（可覆盖任意上游参数） */
export type ExtraBody = Record<string, unknown>;

/** 图像生成请求体（可选字段以适配不同中转站规范） */
export interface ImageGenerationRequest {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  response_format?: "url" | "b64_json";
  stream: boolean;
  [key: string]: unknown;
}

/** 聊天完成请求体 */
export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  stream: boolean;
  video_config?: VideoConfig;
  size?: string;
  [key: string]: unknown;
}
