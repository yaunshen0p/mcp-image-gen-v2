# ☁️ MCP Cloud Media Generator (v5.0.0)

基于 **Model Context Protocol (MCP)** 的通用媒体生成中间件。通过 MCP 工具把请求**按你中转站的 OpenAI 兼容规范透传**给上游，提供文生图、图像编辑与图/文生视频能力，并将结果**保存到服务器本地**后返回结构化元数据。

> 💡 **设计原则：不假设、不限制、不擅自降级。**
> 服务端不对 `size` / `aspect_ratio` 等参数做枚举校验，全部按字符串透传给上游；不同中转站支持的值不同，一律以上游为准。若参数被上游拒绝，工具会返回机器可读的结构化错误（错误码 + 被拒参数 + 建议值 + 重试提示），由调用方 AI 自行修正后重调——中间件本身不做静默降级重试。

上游接口（均为 OpenAI 兼容格式）：
- `GET  /v1/models`：启动时异步探测可用模型（供 `list_models` 与自动选模使用）
- `POST /v1/images/generations`：文生图
- `POST /v1/chat/completions`：图像编辑、图/文生视频

适用于任何 OpenAI 兼容的第三方中转站（new-api、LiteLLM 等）。采用 **Streamable HTTP** 提供服务，支持 Claude Desktop、RikkaHub、Cursor 等 MCP 客户端远程调用。

---

## 🆕 v5.0.0 相对 v4 的主要改动

- ✅ **真正通用透传**：`size`、`n`、`aspect_ratio`、`video_length`、`resolution_name`、`preset` 等全部改为字符串透传，不再在服务端做枚举限制；新增 `extra_body` 可透传任意上游特有字段（`quality`、`style`、`seed` 等）。
- ✅ **模型自动发现**：新增 `list_models` 工具供 AI 查询可用模型；启动时异步探测 `GET /v1/models`，env 未显式指定的模型改用探测结果按名称启发式匹配。选模优先级：**调用传入 `model` > env 显式指定 > 探测缓存 > 内置兜底**。
- ✅ **结构化错误码**：所有错误统一返回 `isError:true` 与 `structuredContent`，含 `errorCode` / `rejectedParam` / `attemptedValue` / `suggestedValues` / `retryHint`，便于 AI 自纠重试。核心工具不再声明 `outputSchema`，确保错误结构原样送达客户端。
- ✅ **修复死参数**：`edit_image` 的 `size` 此前未真正下发，v5 起正确透传给上游。
- ✅ **可配置模型缓存**：`MODEL_LIST_TTL_MS` 控制模型列表缓存时长，`MODEL_FILTER` 用正则过滤探测到的模型。
- ✅ **版本统一**：`package.json` / `package-lock.json` / 服务启动日志 / `/health` / `/status` 统一为 `5.0.0`。

---

## ✨ 核心特性

- 🛡️ **TypeScript + Zod**：完整类型安全与参数校验（仅校验结构，不限制取值）。
- ⚡ **Streamable HTTP**：远程访问，长连接更稳定。
- 🧠 **模型发现**：启动异步探测 + `list_models` 查询，模型选择更灵活。
- 🖼️ **标准图片输入**：图像编辑/视频生成支持 OpenAI 标准 `image_url` 对象，兼容 http(s) URL 与 data URL。
- 💾 **结果落盘 + 元数据**：生成内容保存到本地，返回本地路径与 base64/url。
- 🔁 **自纠式错误**：结构化错误码 + 建议值 + 重试提示，交给调用方 AI 修正重调，中间件不静默降级。
- 🌐 **全平台部署**：Docker、Zeabur、Railway、VPS、Android Termux。

---

## 🛠️ 工具列表与参数说明

### 1. `list_models`（查询可用模型）🆕
*🔗 上游接口：`GET /v1/models`*

| 参数 | 类型 | 必填 | 默认 | 说明 |
|:---|:---|:---:|:---|:---|
| `filter` | string | 否 | - | 子串过滤，如 `image`、`flux`、`video`；留空返回全部 |
| `refresh` | boolean | 否 | `false` | 是否忽略缓存强制重新拉取上游模型列表 |

返回：`structuredContent` 含 `models`（模型 ID 数组）、`source`（`upstream` / `fallback`）、`fetchedAt`、`note`。建议在调用生成类工具前先查询，以确定 `model` 参数。

> ⚠️ 本工具仅返回模型 ID，某模型具体支持生图还是视频需根据名称自行判断；参数被拒时生成工具会返回 `suggestedValues` 供参考。

### 2. `generate_image`（图像生成）
*🔗 上游接口：`POST /v1/images/generations`*

| 参数 | 类型 | 必填 | 默认 | 说明 |
|:---|:---|:---:|:---|:---|
| `prompt` | string | **是** | - | 图像描述提示词（建议英文） |
| `n` | integer | 否 | 上游默认 | 生成数量，按中转站规范填（如 1、2、4） |
| `size` | string | 否 | 上游默认 | 尺寸/宽高比，透传，如 `1024x1024`、`1:1`、`16:9` |
| `model` | string | 否 | 自动解析 | 模型 ID，可先用 `list_models` 查询 |
| `extra_body` | object | 否 | - | 任意额外请求字段，合并进上游请求体（如 `quality`、`style`、`seed`） |

返回：`structuredContent.images[]`，每项含 `localPath`、`mimeType`、`bytes`，以及 `url`（url 格式）或 `base64`（b64_json 格式）；另含 `model`（实际使用的模型）。

### 3. `edit_image`（图像编辑）
*🔗 上游接口：`POST /v1/chat/completions`*

| 参数 | 类型 | 必填 | 默认 | 说明 |
|:---|:---|:---:|:---|:---|
| `image_url` | object | **是** | - | OpenAI 标准结构：`{ "type": "image_url", "image_url": { "url": "..." } }`。支持 http(s) URL 与 `data:image/...;base64,...` |
| `prompt` | string | **是** | - | 修改描述 |
| `size` | string | 否 | 上游默认 | ✅ v5 起真正透传，如 `1024x1024` |
| `model` | string | 否 | 自动解析 | 模型 ID |
| `extra_body` | object | 否 | - | 任意额外请求字段 |

返回：`structuredContent.image`（本地路径 + 元数据）与 `model`。

### 4. `generate_video`（视频生成）
*🔗 上游接口：`POST /v1/chat/completions`*

> ⚠️ 多数视频模型对“纯文本生视频”效果有限，建议提供 `image_url` 做图生视频。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|:---|:---|:---:|:---|:---|
| `prompt` | string | **是** | - | 视频描述（建议英文） |
| `image_url` | object | 否 | - | 起始帧图片，格式同上 |
| `aspect_ratio` | string | 否 | 上游默认 | 宽高比，透传，如 `16:9` / `9:16` / `1:1` |
| `video_length` | string | 否 | 上游默认 | 时长秒数，透传，如 `6` / `10` / `15` |
| `resolution_name` | string | 否 | 上游默认 | 分辨率，透传，如 `480p` / `720p` |
| `preset` | string | 否 | 上游默认 | 风格预设，透传，如 `fun` / `normal` / `custom` |
| `model` | string | 否 | 自动解析 | 模型 ID |
| `extra_body` | object | 否 | - | 任意额外请求字段（视频类参数也可放这里透传） |

返回：`structuredContent.video`（本地路径 + 元数据）与 `model`。

### 调用示例

`generate_image`（透传 + extra_body）：
```json
{
  "prompt": "A cinematic product shot of a silver coffee machine, soft studio light.",
  "size": "1536x1024",
  "n": 1,
  "model": "grok-imagine-1.0",
  "extra_body": { "quality": "high", "seed": 42 }
}
```

`edit_image`（Base64 Data URL）：
```json
{
  "image_url": { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,/9j/..." } },
  "prompt": "Add cinematic lighting and a shallow depth of field.",
  "size": "1024x1024"
}
```

`generate_video`（图生视频）：
```json
{
  "prompt": "Animate this still image into a subtle camera push-in.",
  "image_url": { "type": "image_url", "image_url": { "url": "https://example.com/keyframe.png" } },
  "aspect_ratio": "16:9",
  "video_length": "6",
  "resolution_name": "720p"
}
```

---

## ❌ 结构化错误与自纠重试

参数被上游拒绝时，工具返回 `isError: true`，`structuredContent` 结构如下：

```json
{
  "success": false,
  "errorCode": "PARAM_REJECTED",
  "message": "上游返回的具体错误信息",
  "rejectedParam": "size",
  "attemptedValue": "bad-size",
  "suggestedValues": ["1024x1024", "1024x1536", "1536x1024", "512x512", "1:1", "16:9", "9:16"],
  "retryHint": "该参数不被上游接受。请改用 suggestedValues 中的值，或去掉可选参数后重试。"
}
```

调用方 AI 应读取 `errorCode` / `suggestedValues` / `retryHint`，修正参数后重新调用。中间件**不做自动降级重试**，避免掩盖问题。

### 错误码表

| `errorCode` | 触发场景 | 建议处理 |
|:---|:---|:---|
| `PARAM_REJECTED` | 上游拒绝某参数（如非法 `size` / `aspect_ratio`） | 改用 `suggestedValues` 中的值，或去掉该可选参数 |
| `MODEL_NOT_FOUND` | 模型不存在/无权限（HTTP 404 或错误含 model） | 调用 `list_models` 查询后换用正确的 `model` |
| `AUTH_ERROR` | HTTP 401/403，或服务未配置 `API_KEY` | 检查服务端 `API_KEY` 配置 |
| `RATE_LIMIT` | HTTP 429 | 稍后重试 |
| `UPSTREAM_ERROR` | HTTP ≥ 500 | 稍后重试 |
| `NETWORK_ERROR` | 网络请求失败 | 检查 `API_BASE_URL` 与网络连通性 |
| `TIMEOUT` | 请求超时（生图 120s / 视频 300s） | 稍后重试，或缩短提示词降低耗时 |
| `EMPTY_RESULT` | 上游返回为空或无法解析出媒体 | 简化参数后重试 |
| `UNKNOWN_ERROR` | 无法识别的错误 | 按 `message` 调整参数后重试 |

> 备注：`list_models` 保留了 `outputSchema`，因为它的成功返回字段是固定的；三个生成类工具为透传模式移除了 `outputSchema`，以保证错误时的 `structuredContent` 能被 SDK 原样返回。

---

## 🚀 快速开始

```bash
cp .env.example .env
# 编辑 .env，填入 API_KEY / API_BASE_URL（模型名可留空，启动时自动探测）
npm install
npm run build
npm start
```

启动后：

- MCP 端点：`http://localhost:3000/mcp`
- 健康检查：`http://localhost:3000/health`（返回 `version: 5.0.0`）
- 状态面板：`http://localhost:3000/status`

### 部署

Docker：
```bash
docker build -t mcp-image-gen .
docker run -d -p 3000:3000 --env-file .env mcp-image-gen
```

Zeabur / Railway：导入仓库 → 配置环境变量 → 部署，获得公网地址（如 `https://xxx/mcp`）。

---

## ⚙️ 环境变量配置

见 [.env.example](./.env.example)。要点：

| 变量名 | 必填 | 默认 | 说明 |
|:---|:---:|:---|:---|
| `API_KEY` | **必填** | - | 中转站 API 密钥 (`sk-...`) |
| `API_BASE_URL` | 选填 | new-api 示例地址 | 必须以 `/v1` 结尾（探测模型用 `${API_BASE_URL}/models`） |
| `IMAGE_MODEL` / `EDIT_MODEL` / `VIDEO_MODEL` | 选填 | 见内置兜底 | 显式指定则不参与探测覆盖；留空则用探测结果按名称匹配 |
| `MODEL_LIST_TTL_MS` | 选填 | `3600000` | 模型列表缓存有效期（毫秒），默认 1 小时 |
| `MODEL_FILTER` | 选填 | 空 | 正则，过滤探测到的模型 ID（如 `image\|flux`），非法正则会被忽略 |
| `IMAGE_RESPONSE_FORMAT` | 选填 | `b64_json` | 请求上游的格式，`url` 亦可；两种返回都能解析并落盘 |
| `IMAGE_OUTPUT_DIR` | 选填 | `./generated` | 媒体落盘目录 |
| `MAX_DOWNLOAD_MB` | 选填 | `50` | 单文件下载大小上限（MB） |
| `MCP_AUTH_TOKEN` | 选填 | 空 | 配置后启用 Bearer 鉴权 |
| `ALLOWED_ORIGINS` | 选填 | `*` | CORS 来源白名单，逗号分隔 |
| `INSECURE_TLS` | 选填 | `0` | 设为 1 关闭证书校验（仅自签名场景） |
| `PORT` | 选填 | `3000` | 监听端口 |

---

## 🔌 客户端接入

Claude Desktop / 支持 Streamable HTTP 的客户端配置：
```json
{
  "mcpServers": {
    "cloud-media-generator": {
      "url": "https://你的域名或IP/mcp"
    }
  }
}
```

若配置了 `MCP_AUTH_TOKEN`，需在客户端附带 `Authorization: Bearer <token>` 头（字段依客户端而定）。

---

## 📊 服务端点

| 路径 | 方法 | 说明 |
|:---|:---:|:---|
| `/mcp` | POST | MCP 主通讯端点 |
| `/mcp` | GET | SSE 消息流（长连接） |
| `/mcp` | DELETE | 会话终止 |
| `/health` | GET | 健康检查（含版本号） |
| `/status` | GET | 状态监控面板（HTML / JSON） |

---

## 📝 版本历史

- **v5.0.0** - 通用参数透传 + `extra_body`、`list_models` 模型发现、结构化错误码与自纠重试、修复 `edit_image` 的 `size` 死参数、版本统一。
- **v4.0.0** - 双格式兼容（b64_json/url）、本地落盘 + 元数据、安全加固、依赖清理。
- **v3.1.1** - 优化图片解析，支持 OpenAI 标准 `image_url` 与 Base64 Data URL。
- **v3.1.0** - 新增 `edit_image` / `generate_video`，分离两类上游接口。
- **v3.0.0** - TypeScript 重构，引入 Streamable HTTP 与 Zod 校验。
- **v2.0.x** - SSE 传输层、宽高比参数。
- **v1.0.x** - 初代版本。

## 💡 致谢

本项目最初基于 [grok2api](https://github.com/zonde306/grok2api) 渠道联调验证。

## 📄 License

MIT
