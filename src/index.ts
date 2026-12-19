/**
 * MCP 媒体生成服务器
 * 使用 StreamableHTTPServerTransport 实现远程访问
 */

import "dotenv/config";

// 仅在显式开启 INSECURE_TLS 时跳过 SSL 证书验证（用于自签名证书场景）
if (process.env.INSECURE_TLS === "1" || process.env.INSECURE_TLS?.toLowerCase() === "true") {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  console.warn("⚠️ INSECURE_TLS 已开启：已禁用 SSL 证书验证，请勿在生产环境使用。");
}

import express from "express";
import cors from "cors";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { config } from "./config.js";
import { createMcpRouter, createHealthRouter, createStatusRouter } from "./routes/index.js";
import { initModelRegistry } from "./utils/model-registry.js";

// ============================================================================
// Express 服务器设置
// ============================================================================

const app = express();

// CORS：默认允许 "*"，可通过 ALLOWED_ORIGINS 配置白名单
const corsOptions: cors.CorsOptions = {
  origin: config.allowedOrigins === "*" ? "*" : config.allowedOrigins,
  exposedHeaders: ["Mcp-Session-Id"],
  allowedHeaders: ["Content-Type", "Mcp-Session-Id", "Authorization"],
};
app.use(cors(corsOptions));

app.use(express.json({ limit: "10mb" }));

// MCP 传输层会话管理
const transports: Map<string, StreamableHTTPServerTransport> = new Map();

// ============================================================================
// 注册路由
// ============================================================================

// MCP 端点（内含可选 Bearer 鉴权）
app.use(createMcpRouter(transports));

// 健康检查
app.use(createHealthRouter());

// 状态面板
app.use(createStatusRouter(transports));

// ============================================================================
// 启动服务器
// ============================================================================

app.listen(config.port, "0.0.0.0", () => {
  // 启动时异步探测上游模型列表，不阻断服务启动
  initModelRegistry();
  console.log(`✨ MCP Media Server v5.0.0 运行在端口 ${config.port} (0.0.0.0)`);
  console.log(`👉 MCP Endpoint: http://localhost:${config.port}/mcp`);
  console.log(`👉 Health Check: http://localhost:${config.port}/health`);
  console.log(`👉 Status Panel: http://localhost:${config.port}/status`);
  console.log(`📁 媒体输出目录: ${config.imageOutputDir}`);
});
