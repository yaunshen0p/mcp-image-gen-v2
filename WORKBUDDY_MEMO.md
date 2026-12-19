# WorkBuddy Code 交接备忘录

> 本文件是给 AI 助手看的**接手说明**。用户跨设备协作，会话历史不会持久化留存；下次在新会话中继续完善本项目时，请先读本文件 + `README.md` + `AGENTS.md`，即可还原关键上下文，无需依赖旧对话。
>
> 最后更新：2026-12-19

---

## 1. 项目定位

`mcp-image-gen-v2` 是一个 **v5.0.0 的通用 OpenAI 兼容媒体生成 MCP 中间件**（Streamable HTTP）。它把 MCP 工具调用按中转站规范透传给上游 OpenAI 兼容 API，提供文生图 / 图像编辑 / 图生视频，并把结果落盘到本地后返回结构化元数据。

上游接口（均为 OpenAI 兼容格式）：

- `GET  /v1/models`：启动时异步探测可用模型
- `POST /v1/images/generations`：文生图
- `POST /v1/chat/completions`：图像编辑、图/文生视频

适用于任意 OpenAI 兼容中转站（new-api、LiteLLM 等）。

---

## 2. 本次会话已完成的工作

### 2.1 v5.0.0 改造（代码已全部落地并通过验证）

- **通用透传**：`size` / `n` / `aspect_ratio` / `video_length` / `resolution_name` / `preset` 全部改为字符串透传，服务端不做枚举限制；新增 `extra_body` 合并任意上游字段（已知字段覆盖同名键）。
- **模型自动发现**：新增 `list_models` 工具；启动时 fire-and-forget 探测 `/v1/models` 并缓存；选模优先级 = **调用传 `model` > env 显式指定 > 探测缓存按名称匹配 > 内置兜底**；`MODEL_LIST_TTL_MS` / `MODEL_FILTER` 可配。
- **结构化错误**：所有错误统一走 `toolError()` / `toolErrorFromUpstream()`，返回 `isError:true` 与 `structuredContent`（`errorCode` / `rejectedParam` / `attemptedValue` / `suggestedValues` / `retryHint`）。**不做静默降级重试**，交给调用方 AI 自纠。9 个错误码见 `src/utils/tool-error.ts`。
- **修复死参数**：`edit_image` 的 `size` 此前未下发，v5 起真正透传。
- **版本统一**：`package.json` / `package-lock.json` / 启动日志 / `/health` / `/status` 均为 `5.0.0`。
- **保留 v1 MCP SDK**：`@modelcontextprotocol/sdk ^1.0.0`（实装 1.26.0），未升级 v2。

### 2.2 验证结果（均已通过）

- `npm run build`（tsc）通过。
- Mock 上游 + MCP 客户端 E2E：**33 项检查全通过**。覆盖 4 个工具注册、模型探测、`list_models`、b64_json 落盘 + `extra_body` 透传、`size:"bad-size"` → `PARAM_REJECTED` 结构化错误、`edit_image` 的 `size` 真正下发、`generate_video` 的 `video_config` 透传、url 下载落盘。
- HTTP 层：`/health` 返回 `{"status":"ok","version":"5.0.0"}`；`/status` 含 `list_models` 字段；无 token 访问 `/mcp` 返回 401。

### 2.3 已推送到 GitHub

- 仓库：`https://github.com/yaunshen0p/mcp-image-gen-v2`（**Public**，默认分支 `main`）
- 提交：`e208cfc` — `Release v5.0.0: universal OpenAI-compatible media generation MCP server`
- 远程 28 个文件与本地一致。

---

## 3. 关键决策（勿轻易推翻）

1. **透传优先**：服务端不假设中转站支持哪些参数值，也不做自动降级重试；参数被拒时返回机器可读错误让 AI 自纠。
2. **三个生成类工具不声明 `outputSchema`**：因为透传输出字段动态，且移除后能保证错误时的 `structuredContent` 被 SDK 原样送达客户端（E2E 已证实）；`list_models` 字段固定，保留 `outputSchema`。
3. **模型优先级**：调用覆盖 > env 显式 > 探测缓存 > 内置兜底。env 未显式指定的模型才会被探测结果覆盖。
4. **鉴权**：`MCP_AUTH_TOKEN` 在 `/mcp` 路由前置中间件完成 Bearer 校验；`INSECURE_TLS=1` 才关闭 TLS 校验。
5. 提交身份配置为 local：`user.name=yuanshen0p`、`user.email=yuanshen0p@users.noreply.github.com`（注意实际 GitHub 账号是 `yaunshen0p`，拼写不同但提交已完成，不影响功能；如需一致可后续修正）。

---

## 4. 开发环境与命令（Windows 便携 Node）

工作区根目录：`c:\Users\Administrator\CodeBuddy\20261219052234-86m3imzr`

- 便携 Node：`node-v26.15.1-win-x64`
- Git：`C:\Program Files\Git\cmd\git.exe`（不在默认 PATH，需手动加）
- **PowerShell 禁止 `npm.ps1`**，必须用 `npm.cmd`；且需把 node 目录加入 PATH。

构建命令（可直接复制）：

```powershell
$nodeDir='C:\Users\Administrator\CodeBuddy\20261219052234-86m3imzr\node-v26.15.1-win-x64'; $env:PATH="$nodeDir;$env:PATH"; Set-Location 'C:\Users\Administrator\CodeBuddy\20261219052234-86m3imzr\mcp-image-gen-v2'; & "$nodeDir\npm.cmd" run build
```

推送命令（若需重新推送且遇到 workflow 拒绝，见 §5）：

```powershell
$env:PATH='C:\Users\Administrator\CodeBuddy\20261219052234-86m3imzr\gh-cli\bin;C:\Program Files\Git\cmd;'+$env:PATH
```

---

## 5. GitHub 上传踩坑记录（下次遇到同类问题直接照做）

1. **浏览器登录 ≠ 命令行认证**：git push 不共享浏览器 cookie，必须用 token 或 SSH key。
2. **账号拼写**：用户口述 `yuanshen0p`，设备码授权实际登录 `yaunshen0p`，已确认以 `yaunshen0p` 为准。
3. **设备码登录流程**：
   - 下载 GitHub CLI（如 v2.77.0 windows amd64 zip），解压后用 `gh auth login --web --git-protocol https --hostname github.com`。
   - 输出一次性码 + `https://github.com/login/device`，用户在浏览器/手机浏览器输入并授权。
   - `gh auth refresh --hostname github.com --scopes workflow` 可补充权限（会再次走设备码）；**注意 `gh auth refresh` 不支持 `--web` 参数**。
   - PowerShell 会把 gh 写到 stderr 的提示当 `NativeCommandError`，退出码常误报为 1；以输出里的 `Authentication complete.` / `Logged in as ...` 为准，并用 `gh auth status` 复核。
4. **workflow scope 必须**：token 缺 `workflow` 时，推送含 `.github/workflows/*.yml` 会被拒：`refusing to allow an OAuth App to create or update workflow ... without workflow scope`。所需 scope：`gist, read:org, repo, workflow`。
5. **凭据缓存冲突（关键）**：系统 Git Credential Manager 缓存了旧 token，即使 gh token 已刷新仍被拒。解决办法是临时清空 helper 列表、只用 gh 新 token：
   ```powershell
   git -c credential.helper= -c credential.helper='!gh auth git-credential' push -u origin main
   ```
   本次会话末尾已删除临时 gh 与本地 `credential.helper` 配置；系统 manager 里可能仍是旧 token（无 workflow scope）。**下次若推送 workflow 文件再次被拒，重新下载 gh 并用上面的 `-c` 命令，或用有 workflow scope 的凭据。**
6. 远程 URL 保持不含凭据：`https://github.com/yaunshen0p/mcp-image-gen-v2.git`。

---

## 6. 文件地图（关键路径）

- `src/index.ts`：Express 入口，CORS/路由装配，启动时 `initModelRegistry()`。
- `src/config.ts`：全部环境变量；新增 `modelExplicit` / `modelListTtlMs` / `modelFilter`。
- `src/routes/mcp.ts`：MCP 端点 + Bearer 鉴权 + 4 个工具注册 + 会话管理。
- `src/tools/generate_image.ts` / `edit_image.ts` / `generate_video.ts` / `list_models.ts`：工具实现。
- `src/utils/upstream-client.ts`：`callUpstream()` / `parseUpstreamError()` / `fetchModels()`。
- `src/utils/tool-error.ts`：结构化错误与重试提示。
- `src/utils/model-registry.ts`：模型探测缓存、TTL、选模优先级。
- `src/utils/media-output.ts`：b64_json / url 落盘（本次未改，E2E 已回归）。
- `README.md` / `AGENTS.md` / `.env.example`：已同步到 v5。

---

## 7. 下次继续时的建议

- 若用户要新增功能，优先遵循 §3 的决策（透传、结构化错误、模型优先级），不要引入服务端枚举限制或静默降级。
- 改动后务必重新 `npm run build`，并按需用 mock 上游跑一次工具调用回归（尤其错误路径与落盘）。
- 如再次改动 `.github/workflows/*` 并推送，先按 §5.5 处理凭据，避免被 workflow scope 拒绝。
- 本备忘录随仓库推送；如项目状态有实质变化，请同步更新本文件顶部日期与第 2、3 节。
