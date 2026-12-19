/**
 * 媒体落盘公共模块
 * 统一处理上游返回的 b64_json / url 两种格式，保存到本地并生成元数据。
 */

import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "../config.js";

/** 落盘后的媒体元数据 */
export interface SavedMedia {
  /** 本地文件绝对路径 */
  localPath: string;
  /** MIME 类型，如 image/png */
  mimeType: string;
  /** 上游原始 URL（如果是 url 格式） */
  url?: string;
  /** base64 数据（如果是 b64_json 格式） */
  base64?: string;
  /** 文件字节数 */
  bytes: number;
}

/** 上游 images/generations 返回的单条数据 */
export interface UpstreamImageItem {
  url?: string;
  b64_json?: string;
}

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const EXT_BY_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
};

/** 从 base64 前缀猜测图片 MIME（无 content-type 时的兜底） */
function guessImageMime(base64: string): string {
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("UklGR")) return "image/webp";
  if (base64.startsWith("R0lGOD")) return "image/gif";
  return "image/png";
}

/** 根据 MIME 推断扩展名 */
function extForMime(mimeType: string): string {
  const clean = mimeType.split(";")[0].trim().toLowerCase();
  return EXT_BY_MIME[clean] || ".png";
}

/** 从 URL 推断 MIME（下载后无 content-type 时兜底） */
function mimeFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const ext = path.extname(pathname);
    return MIME_BY_EXT[ext] || "image/png";
  } catch {
    return "image/png";
  }
}

/** 生成安全的文件名前缀：时间戳 + 短 UUID */
function filePrefix(): string {
  const ts = new Date()
    .toISOString()
    .replace(/[-:T]/g, "")
    .slice(0, 14);
  return `${ts}-${randomUUID().slice(0, 8)}`;
}

/**
 * 下载 URL 为 Buffer，带大小与超时限制。
 */
async function downloadBuffer(url: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`下载失败: HTTP ${response.status} ${response.statusText}`);
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > config.maxDownloadBytes) {
      throw new Error(
        `文件过大 (${declared} bytes)，超过上限 ${config.maxDownloadBytes} bytes`
      );
    }
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > config.maxDownloadBytes) {
      throw new Error(
        `文件过大 (${arrayBuffer.byteLength} bytes)，超过上限 ${config.maxDownloadBytes} bytes`
      );
    }
    const mimeType =
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ||
      mimeFromUrl(url);
    return { buffer: Buffer.from(arrayBuffer), mimeType };
  } finally {
    clearTimeout(timeoutId);
  }
}

/** 将 Buffer 落盘并返回元数据 */
async function saveBuffer(
  buffer: Buffer,
  mimeType: string,
  meta: { url?: string; base64?: string }
): Promise<SavedMedia> {
  await mkdir(config.imageOutputDir, { recursive: true });
  const ext = extForMime(mimeType);
  const fileName = `${filePrefix()}${ext}`;
  const localPath = path.join(config.imageOutputDir, fileName);
  await writeFile(localPath, buffer);
  const info = await stat(localPath);
  return {
    localPath,
    mimeType: mimeType.split(";")[0].trim().toLowerCase(),
    bytes: info.size,
    ...meta,
  };
}

/**
 * 把上游返回的图片项列表解析并落盘。
 * 兼容 b64_json（含 data URL）与 url 两种格式。
 */
export async function saveImages(items: UpstreamImageItem[]): Promise<SavedMedia[]> {
  const results: SavedMedia[] = [];
  for (const item of items) {
    try {
      if (item.b64_json) {
        const base64 = item.b64_json.replace(/\s/g, "");
        const buffer = Buffer.from(base64, "base64");
        const mimeType = guessImageMime(base64);
        results.push(await saveBuffer(buffer, mimeType, { base64 }));
      } else if (item.url) {
        if (item.url.startsWith("data:")) {
          const match = item.url.match(/^data:([^;,]+);base64,(.*)$/is);
          if (!match) throw new Error("data URL 格式不合法");
          const mimeType = match[1].toLowerCase();
          const base64 = match[2].replace(/\s/g, "");
          const buffer = Buffer.from(base64, "base64");
          results.push(await saveBuffer(buffer, mimeType, { base64 }));
        } else {
          const { buffer, mimeType } = await downloadBuffer(item.url);
          results.push(await saveBuffer(buffer, mimeType, { url: item.url }));
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`⚠️ 单张图片处理失败，已跳过: ${message}`);
    }
  }
  return results;
}

/**
 * 从 chat/completions 的文本内容里提取媒体地址（URL 或 data URL）并落盘。
 * 供 edit_image / generate_video 复用。
 */
export async function saveMediaFromText(
  text: string,
  kind: "image" | "video"
): Promise<SavedMedia> {
  const dataUrlMatch = text.match(/data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)/i);
  if (dataUrlMatch) {
    const mimeType = dataUrlMatch[1].toLowerCase();
    const base64 = dataUrlMatch[2].replace(/\s/g, "");
    const buffer = Buffer.from(base64, "base64");
    return saveBuffer(buffer, mimeType, { base64 });
  }

  const urlMatch = text.match(/https?:\/\/[^\s"'<>)]+/i);
  if (urlMatch) {
    const { buffer, mimeType } = await downloadBuffer(urlMatch[0]);
    return saveBuffer(buffer, mimeType, { url: urlMatch[0] });
  }

  // 纯 base64（无 data: 前缀），按图片处理
  const trimmed = text.trim();
  if (kind === "image" && /^[A-Za-z0-9+/=\s]+$/.test(trimmed) && trimmed.length > 100) {
    const base64 = trimmed.replace(/\s/g, "");
    const buffer = Buffer.from(base64, "base64");
    return saveBuffer(buffer, guessImageMime(base64), { base64 });
  }

  throw new Error(`未能从返回内容中提取${kind === "image" ? "图片" : "视频"}地址`);
}
