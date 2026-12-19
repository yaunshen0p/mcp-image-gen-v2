/**
 * 配置管理模块
 * 统一管理环境变量和配置项
 */

import "dotenv/config";
import path from "node:path";

export interface ServerConfig {
  port: number;
  apiBaseUrl: string;
  apiKey: string | undefined;
  imageModel: string;
  editModel: string;
  videoModel: string;
  /** env 是否显式指定了各模型（用于决定探测缓存的覆盖优先级） */
  modelExplicit: { image: boolean; edit: boolean; video: boolean };
  modelListTtlMs: number;
  modelFilter: string | undefined;
  imageOutputDir: string;
  imageResponseFormat: "url" | "b64_json";
  allowedOrigins: string[] | "*";
  mcpAuthToken: string | undefined;
  insecureTls: boolean;
  maxDownloadBytes: number;
}

function parseResponseFormat(value: string | undefined): "url" | "b64_json" {
  return value?.trim().toLowerCase() === "url" ? "url" : "b64_json";
}

function parseOrigins(value: string | undefined): string[] | "*" {
  if (!value || value.trim() === "*") return "*";
  const items = value.split(",").map((item) => item.trim()).filter(Boolean);
  return items.length > 0 ? items : "*";
}

export const config: ServerConfig = {
  port: Number.parseInt(process.env.PORT || "3000", 10),
  apiBaseUrl: (process.env.API_BASE_URL || "https://new-api.zonde306.site/v1").replace(/\/+$/, ""),
  apiKey: process.env.API_KEY,
  imageModel: process.env.IMAGE_MODEL || "grok-imagine-1.0",
  editModel: process.env.EDIT_MODEL || "grok-imagine-1.0-edit",
  videoModel: process.env.VIDEO_MODEL || "grok-imagine-1.0-video",
  modelExplicit: {
    image: Boolean(process.env.IMAGE_MODEL),
    edit: Boolean(process.env.EDIT_MODEL),
    video: Boolean(process.env.VIDEO_MODEL),
  },
  modelListTtlMs: Number.parseInt(process.env.MODEL_LIST_TTL_MS || "3600000", 10),
  modelFilter: process.env.MODEL_FILTER || undefined,
  imageOutputDir: path.resolve(process.env.IMAGE_OUTPUT_DIR || "./generated"),
  imageResponseFormat: parseResponseFormat(process.env.IMAGE_RESPONSE_FORMAT),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
  mcpAuthToken: process.env.MCP_AUTH_TOKEN,
  insecureTls:
    process.env.INSECURE_TLS === "1" || process.env.INSECURE_TLS?.toLowerCase() === "true",
  maxDownloadBytes: Number.parseInt(process.env.MAX_DOWNLOAD_MB || "50", 10) * 1024 * 1024,
};

console.log("🔧 环境变量加载状态:");
console.log(`   API_KEY: ${config.apiKey ? "已设置" : "❌ 未设置"}`);
console.log(`   API_BASE_URL: ${config.apiBaseUrl}`);
console.log(`   IMAGE_MODEL: ${config.imageModel}`);
console.log(`   EDIT_MODEL: ${config.editModel}`);
console.log(`   VIDEO_MODEL: ${config.videoModel}`);
console.log(`   MODEL_LIST_TTL_MS: ${config.modelListTtlMs}`);
console.log(`   MODEL_FILTER: ${config.modelFilter || "未设置"}`);
console.log(`   IMAGE_OUTPUT_DIR: ${config.imageOutputDir}`);
console.log(`   IMAGE_RESPONSE_FORMAT: ${config.imageResponseFormat}`);
console.log(`   ALLOWED_ORIGINS: ${config.allowedOrigins === "*" ? "*" : config.allowedOrigins.join(",")}`);
console.log(`   MCP_AUTH_TOKEN: ${config.mcpAuthToken ? "已设置" : "未设置（不鉴权）"}`);
console.log(`   INSECURE_TLS: ${config.insecureTls ? "⚠️ 已开启" : "关闭"}`);
console.log(`   PORT: ${config.port}`);

if (!config.apiKey) {
  console.warn("⚠️ 警告: 未检测到 API_KEY 环境变量。生成功能将无法工作。");
}
