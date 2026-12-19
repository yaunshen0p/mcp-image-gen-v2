# AGENTS.md

## 项目概述

这是一个基于 **Model Context Protocol（MCP）** 的**通用 OpenAI 兼容媒体生成中间件**。项目把 MCP 工具请求**按中转站规范透传**为上游 OpenAI 兼容格式（`/v1/images/generations`、`/v1/chat/completions`）调用，支持文生图、图像编辑与图/文生视频，并将结果保存到服务器本地后返回结构化元数据。专为云端部署设计，通过 **Streamable HTTP** 提供服务，支持 Claude Desktop、RikkaHub、Cursor 等 MCP 客户端远程连接。

**核心原则**：服务端不做参数枚举限制、不做静默降级重试。参数取值一律透传，以上游为准；参数被拒时返回机器可读的结构化错误，由调用方 AI 自行修正重调。

## 技术栈

- **运行时环境**：Node.js >= 18.0.0
- **语言**：TypeScript 5.4+
- **Web 框架**：Express.js 4.18.2
- **MCP 协议 SDK**：`@modelcontextprotocol/sdk` ^1.0.0（保留 v1，不升级 v2）
- **参数验证**：Zod ^3.23.8
- **环境配置**：dotenv ^16.4.5
- **跨域支持**：cors ^2.8.5
- **模块格式**：ES Module（`"type": "module"`）

## 核心文件结构

```
mcp-image-gen-v2/
├── src/
│   ├── index.ts                # Express 入口：CORS/JSON/路由装配、启动监听、模型探测初始化
│   ├── config.ts               # 配置管理（含 modelExplicit/TTL/filter）
│   ├── types/index.ts          # 统一类型：错误码、请求/响应、统计、输出结构
│   ├── routes/
│   │   ├── index.ts            # 路由聚合导出
│   │   ├── mcp.ts              # MCP 端点 + 可选 Bearer 鉴权 + 工具注册 + 会话管理
│   │   ├── health.ts           # /health（含版本号）
│   │   └── status.ts           # /status（HTML/JSON 状态面板）
│   ├── views/status.html.ts    # 状态面板 HTML 模板（纯函数）
│   ├── tools/
│   │   ├── generate_image.ts   # 文生图（透传 + extra_body）
│   │   ├── edit_image.ts       # 图像编辑（透传 + extra_body）
│   │   ├── generate_video.ts   # 视频生成（透传 + extra_body）
│   │   └── list_models.ts      # 查询可用模型（唯一保留 outputSchema 的工具）
│   └── utils/
│       ├── upstream-client.ts  # 统一 fetch、错误解析、GET /models
│       ├── tool-error.ts       # 结构化错误构造与重试提示
│       ├── model-registry.ts   # 模型探测缓存、TTL、选模优先级
│       ├── media-output.ts     # b64_json/url → 本地落盘
│       ├── image-input.ts      # OpenAI image_url 校验与规范化
│       └── stats.ts            # 请求/工具调用统计
├── dist/                       # tsc 编译输出
├── .env.example                # 环境变量模板
├── Dockerfile
├── package.json                # version 5.0.0
├── package-lock.json           # version 5.0.0
├── tsconfig.json
├── .github/workflows/docker-publish.yml
├── README.md
└── AGENTS.md
```

## 构建和运行

```bash
npm install
cp .env.example .env          # 填入 API_KEY / API_BASE_URL；模型名可留空
npm run build                 # tsc
npm start                     # node dist/index.js
npm run dev                   # 监听文件变化自动重启
npm run inspect               # MCP Inspector 调试
```

> Windows 便携 Node 场景：用 `npm.cmd`（非 `npm.ps1`），并确保把 node 目录加入 `PATH`。

### Docker 部署

```bash
docker build -t mcp-image-gen .
docker run -d -p 3000:3000 --env-file .env mcp-image-gen
docker run -d -p 3000:3000 -e API_KEY=sk-xxxx ghcr.io/ranbo12138/mcp-image-gen:latest
```

### 服务端点

| 端点 | 方法 | 说明 |
|------|------|------|
| `/mcp` | POST | MCP 协议主端点（初始化/工具调用），含可选 Bearer 鉴权 |
| `/mcp` | GET | SSE 通知端点 |
| `/mcp` | DELETE | 会话终止 |
| `/health` | GET | 健康检查，返回 `status` 与 `version`（5.0.0） |
| `/status` | GET | 状态面板，`Accept: text/html` 返回 HTML，否则 JSON |

## 工具实现约定

### 通用规则

- 使用 `server.registerTool(name, { title, description, inputSchema, annotations }, handler)` 注册。
- `inputSchema` 用 Zod 定义；**只校验结构，不限制取值**。生成类参数多为可选 `z.string()` / `z.number().int()`，取值交给上游判断。
- 三个生成类工具**不声明 `outputSchema`**（透传输出字段动态 + 保证错误 `structuredContent` 原样送达）；`list_models` 字段固定，保留 `outputSchema`。
- 所有错误统一走 `toolError()` / `toolErrorFromUpstream()`，返回 `isError: true` 与结构化 `structuredContent`。
- 请求体组装顺序：`{ ...extra_body, ...knownFields }`，已知字段覆盖 `extra_body` 中的同名键，避免核心字段被误覆盖。

### 统一错误码（`src/types/index.ts`）

`PARAM_REJECTED` / `MODEL_NOT_FOUND` / `AUTH_ERROR` / `RATE_LIMIT` / `UPSTREAM_ERROR` / `NETWORK_ERROR` / `TIMEOUT` / `EMPTY_RESULT` / `UNKNOWN_ERROR`。

结构化错误字段：`success:false`、`errorCode`、`message`、`rejectedParam?`、`attemptedValue?`、`suggestedValues?`、`retryHint`。各码的通用 `retryHint` 在 `src/utils/tool-error.ts` 的 `CODE_HINTS` 中集中维护。

### `generate_image`

- 上游：`POST /images/generations`；超时 120s。
- 参数：`prompt`（必填）、`n`（可选整数）、`size`（可选字符串）、`model`（可选）、`extra_body`（可选对象）。
- 请求体：`model` / `prompt` / `response_format` / `stream:false` + 可选 `n` / `size` + `extra_body`。
- 解析 `data[]` 中的 `url` 或 `b64_json` 落盘；空结果返回 `EMPTY_RESULT`。

### `edit_image`

- 上游：`POST /chat/completions`；超时 120s。
- 参数：`image_url`（必填，OpenAI 标准对象）、`prompt`（必填）、`size`（可选，**v5 起真正透传**）、`model`、`extra_body`。
- `image_url` 结构非法返回 `PARAM_REJECTED`（`rejectedParam:'image_url'`）。
- 从 `choices[0].message.content` 提取媒体并落盘。

### `generate_video`

- 上游：`POST /chat/completions`；超时 300s。
- 参数：`prompt`（必填）、`image_url`（可选）、`aspect_ratio` / `video_length` / `resolution_name` / `preset`（全部字符串透传）、`model`、`extra_body`。
- 视频参数归入 `video_config` 下发；从 `choices[0].message.content` 提取媒体落盘。

### `list_models`

- 上游：`GET /models`（启动时已异步探测，`refresh:true` 强制刷新）。
- 参数：`filter`（子串过滤）、`refresh`（强制刷新）。
- 返回：`models`、`source`（upstream/fallback）、`fetchedAt`、`note`。

### 模型选择优先级（`src/utils/model-registry.ts`）

**调用传入 `model` > env 显式指定（`IMAGE_MODEL`/`EDIT_MODEL`/`VIDEO_MODEL`）> 探测缓存按名称匹配 > 内置兜底**。

- 启动时 `initModelRegistry()` 以 fire-and-forget 方式探测，不阻断服务启动；带 TTL 与并发去重。
- 启发式匹配：image/imagen/dall/flux/... → image；video/veo/kling/... → video；edit/kontext/image → edit；无命中回退第一个模型。
- `MODEL_FILTER` 用正则（忽略大小写）过滤探测结果，非法正则告警并忽略。

## 配置管理

所有配置集中在 `src/config.ts`，通过环境变量覆盖默认值（完整列表见 `.env.example`）：

| 环境变量 | 必填 | 默认值 | 说明 |
|----------|------|--------|------|
| PORT | 否 | 3000 | 服务监听端口 |
| API_KEY | 是 | - | 上游 API 密钥 |
| API_BASE_URL | 否 | new-api 示例地址 | 必须以 `/v1` 结尾 |
| IMAGE_MODEL / EDIT_MODEL / VIDEO_MODEL | 否 | 内置兜底 | 显式指定则固定使用 |
| MODEL_LIST_TTL_MS | 否 | 3600000 | 模型列表缓存毫秒数 |
| MODEL_FILTER | 否 | 空 | 过滤模型的正则 |
| IMAGE_RESPONSE_FORMAT | 否 | b64_json | 请求上游的返回格式 |
| IMAGE_OUTPUT_DIR | 否 | ./generated | 媒体落盘目录 |
| MAX_DOWNLOAD_MB | 否 | 50 | 下载大小上限 |
| MCP_AUTH_TOKEN | 否 | 空 | 配置后启用 Bearer 鉴权 |
| ALLOWED_ORIGINS | 否 | * | CORS 白名单 |
| INSECURE_TLS | 否 | 0 | 1 关闭证书校验（仅自签名场景） |

## 日志输出规范

控制台日志使用 Emoji 前缀区分：`🔧` 环境加载、`🔌` MCP 连接、`✨` 启动/会话、`✅` 成功、`❌` 异常、`🎨` 图像请求、`🎬` 视频请求、`🧠` 模型探测、`⚠️` 警告。

## 架构要点

- 强制绑定 `0.0.0.0`，确保外部可访问。
- CORS `exposedHeaders: ['Mcp-Session-Id']`、`allowedHeaders` 含 `Authorization`，支持浏览器客户端与鉴权。
- StreamableHTTPServerTransport 内置会话管理，`transports: Map<sessionId, transport>`。
- 可选 Bearer 鉴权在 `/mcp` 路由前置中间件完成（配置 `MCP_AUTH_TOKEN` 时生效）。
- Docker 健康检查可用 Node.js 内置 `fetch` 访问 `/health`。

## CI/CD

GitHub Actions 推送 `main` 分支时构建并发布 Docker 镜像到 GHCR，标签为 `latest` + Git SHA。

## 版本历史

- **v5.0.0（当前版本）** - 通用参数透传 + `extra_body`、`list_models` 模型发现、结构化错误码与自纠重试、修复 `edit_image` 的 `size` 死参数、版本统一 5.0.0。
- **v4.0.0** - 双格式兼容（b64_json/url）、本地落盘 + 元数据、安全加固、依赖清理。
- **v3.x** - TypeScript + McpServer 高级 API + StreamableHTTP，新增编辑/视频工具。
- **v2.x** - JavaScript ES Module + SSEServerTransport + JSON Schema。
- **v1.x** - 初代版本。
