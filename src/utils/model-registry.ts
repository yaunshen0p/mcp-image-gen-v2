/**
 * 模型注册表
 * 启动时异步探测上游模型列表并缓存；为各用途解析出应使用的模型名。
 * 优先级：调用覆盖 > env 显式指定 > 探测缓存 > 内置兜底。
 */

import { config } from "../config.js";
import { fetchModels } from "./upstream-client.js";

type ModelKind = "image" | "edit" | "video";

const FALLBACK: Record<ModelKind, string> = {
  image: "grok-imagine-1.0",
  edit: "grok-imagine-1.0-edit",
  video: "grok-imagine-1.0-video",
};

/** 缓存状态 */
let cachedModels: string[] = [];
let fetchedAt = 0;
let initializing: Promise<void> | null = null;

/** 是否已完成一次探测（无论成功失败） */
export function isModelListReady(): boolean {
  return fetchedAt > 0;
}

/** 获取缓存的模型列表与来源 */
export function getCachedModels(): { models: string[]; fetchedAt: number } {
  return { models: cachedModels.slice(), fetchedAt };
}

/** 判断模型列表是否过期 */
function isStale(): boolean {
  return Date.now() - fetchedAt > config.modelListTtlMs;
}

/**
 * 从模型列表中按用途挑选一个候选模型。
 * 仅按名称关键词做启发式匹配（image/gen/draw > video；通配回退到第一个）。
 */
function pickModel(models: string[], kind: ModelKind): string | undefined {
  if (models.length === 0) return undefined;
  const lower = models.map((m) => ({ raw: m, key: m.toLowerCase() }));
  const patterns: Record<ModelKind, RegExp[]> = {
    image: [/image/, /imagen/, /gen.*img/, /dall/, /flux/, /seedream/, /banana/, /draw/],
    video: [/video/, /veo/, /kling/, /movie/, /animate/],
    edit: [/edit/, /kontext/, /image/],
  };
  for (const re of patterns[kind]) {
    const hit = lower.find((item) => re.test(item.key));
    if (hit) return hit.raw;
  }
  return models[0];
}

/**
 * 刷新模型列表（带 TTL 与并发去重）。
 * @param force 为 true 时忽略 TTL 强制刷新
 */
export async function refreshModels(force = false): Promise<string[]> {
  if (!force && !isStale() && cachedModels.length > 0) {
    return cachedModels.slice();
  }
  if (initializing) {
    await initializing;
    return cachedModels.slice();
  }
  initializing = (async () => {
    const models = await fetchModels();
    let filtered = models;
    if (config.modelFilter) {
      try {
        const re = new RegExp(config.modelFilter, "i");
        filtered = models.filter((m) => re.test(m));
      } catch {
        console.warn(`⚠️ MODEL_FILTER 不是合法正则，已忽略: ${config.modelFilter}`);
      }
    }
    cachedModels = filtered;
    fetchedAt = Date.now();
    if (cachedModels.length > 0) {
      console.log(`🧠 已探测到 ${cachedModels.length} 个可用模型`);
    }
  })();
  try {
    await initializing;
  } finally {
    initializing = null;
  }
  return cachedModels.slice();
}

/**
 * 启动时 fire-and-forget 探测，不阻断服务启动。
 */
export function initModelRegistry(): void {
  void refreshModels(false).catch(() => {
    // refreshModels 内部已处理错误，这里兜底避免未捕获 Promise
  });
}

/**
 * 解析某个用途应使用的模型名。
 * @param kind 用途：image / edit / video
 * @param override 调用方显式传入的 model（最高优先级）
 */
export function resolveModel(kind: ModelKind, override?: string): string {
  if (override && override.trim()) return override.trim();
  if (config.modelExplicit[kind]) return config[kind === "image" ? "imageModel" : kind === "edit" ? "editModel" : "videoModel"];
  if (cachedModels.length > 0) {
    const picked = pickModel(cachedModels, kind);
    if (picked) return picked;
  }
  return FALLBACK[kind];
}
