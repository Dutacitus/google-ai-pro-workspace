# Google AI Pro Workspace (V3)

面向 Google AI Pro 订阅用户的本地桌面聚合工作台：直接复用本机标准 Google Chrome 浏览器与官方网页端（100% 消耗官方订阅额度而非额外按量计费 API），在一个工作区中集中切换 **Gemini、NotebookLM (Gemini Notebook)、Flow、Flow Music、Google AI Studio (免费配音)** 与 **Colab**，并内置创作简报与 Prompt 模板引擎、实时信息密度评分、本地 FFmpeg 成片合成、云盘同步与桌面级多账号隔离。

## 核心特性

1. **原生 Chrome 登录态隔离 + 多账号额度总览 + 直达启动**：底层通过 Tauri 启动器（配置显式严格 CSP，8 秒/焦点通过轻量 `get_runtime_status` 刷新运行状态，支持暗色/浅色/跟随系统主题）拉起本机标准 Chrome + 独立 `--user-data-dir`，原生兼容 Passkey、2FA 与多账号配置目录隔离；支持**环境健康检查**、**单账号一键直达各工具**、**自动放行多文件下载**与 `⌘/Ctrl+Shift+G` 全局呼出。
2. **消费已有 Pro 订阅额度 + MV3 可靠同步**：直接运行官方网页端消耗 Pro 权益与 AI Credits；支持 **Shadow DOM + `aria-label` 额度识别**、**`chrome.storage.session` + `chrome.alarms` 挂起补偿同步**、**一键同步全部额度**、**今日/本周使用统计**与**低额度橙色预警**；超过 1 小时的读数置灰并标注时间，Flow 提交生成后按页面标注的消耗估算余额。
3. **42 套专业 Prompt 模板库 + 创作简报 + 目标工具记忆 + 快捷键**：
   - 内置 42 套双语创作模板（含 **商业广告 TVC 四维质感分镜、开机前 3 原则盲审、商业 Foley 音效规范** 等实战模板），按 **🎬 视频 (21) · 🎵 音乐 (14) · 🖼 图片 (5) · 📝 文案资料 (2)** 两级分类整理，并附带开箱即用的示例导入包 [`docs/templates-pack.example.json`](docs/templates-pack.example.json)。
   - **创作简报（按项目隔离 `briefByProject` + 300ms 防抖保存）**：支持主题、风格、主体、场景、画幅、镜头数、情绪、避坑约束及命名方案 presets；支持 **`⌘/Ctrl+K`** 秒切模板搜索、**`⌘/Ctrl+Enter`** 快捷键派发草稿。
   - **队列目标记忆与配乐识别**：拆分时自动识别配乐提示词（通常是 `---` 之后的段落），单独编号且只发往 `Flow Music`；队列区分「已发 · 待下载」与「已下载」，生成结果归集后自动关联回对应分镜。
   - **外观主题与无障碍**：支持跟随系统 / 暗色 / 浅色三态切换及 `prefers-reduced-motion` 减弱动效。
4. **无缝跨工具流水线 + 零轮询 SPA 监听**：
   - 按工作台项目记住上次用过的 Flow 项目页与 Gemini Notebook 笔记本页，派发时直接打开；派发到 Flow 后提醒确认画幅。
   - Chrome MV3 Side Panel（`React.lazy` 分片按需加载各视图）与闭式 Shadow DOM 右侧悬浮快切胶囊联动；页面脚本优先采用零轮询 Navigation API（`navigatesuccess`）感知 SPA 路由切换。
5. **本机 FFmpeg 流式成片 + 12帧抽帧精剪 + 静音/闪避混音**：
   - 支持 **FFmpeg `-progress pipe:1` 实时合成进度条与中途「取消合成」**（强杀进程并清理临时 `.tmp`/`.srt` 文件）。
   - 新增 **12 帧视觉接触表抽帧检视与逐段入出点精剪（`GENERATE_CONTACT_SHEET` / `clipTrims`）** 及 **成片 9 宫格终审视角**，可视化剔除 AI 生成尾帧崩坏或起始静态顿挫。
   - 新增 **逐片段原声静音切换（`mutedVideos`）** 与 **BGM 自动闪避（`duckBgm`，FFmpeg `sidechaincompress` 侧链压限）**，保留高质量 Foley 音效同时自动压低配乐让位旁白与核心声效。
   - 保留 **页内分块音频试听（`READ_MEDIA_CHUNK` → `<audio>` Blob 播放器）**、**音频裁剪/淡入淡出导出（`PROCESS_AUDIO`）**、SRT 字幕烧录及参数 100% 同步的 Colab Notebook 云端混剪。
6. **Colab 与云盘接力**：笔记本按工作台勾选的视频、顺序、片段裁剪区间 (`clipTrims`)、静音列表 (`mutedVideos`)、旁白、配乐、BGM 自动闪避 (`duckBgm`) 与转场设置合成，滤镜链与本机保持一致；云盘可用时自动补传本机素材并写入剪辑笔记本；没有 Drive 桌面版时改为引导上传。笔记本在运行时本地磁盘渲染、校验后写回云盘，缓存 Whisper 模型，默认在落盘后释放运行时节省计算单元。导出后直接打开云盘里的笔记本；工作台之后的改动实时写入项目目录，重跑即生效，不必重新导出；手填字幕一并烧录；成片同步回本机后侧边栏提示播放。
7. **分镜队列自动批量派发 + 单镜多抽 (`×1/×2/×3`) + 限流感知**：支持队列逐条自动派发（画面 → `Flow`，配乐 → `Flow Music`）与 **单条分镜多抽次数切换（`×1` / `×2` / `×3`，仅最后一次抽卡完成后标记已发）**、基准间隔与随机抖动冷却、可选等待上一条下载完成与「⏭ 立即下一条」跳过等待；每次派发前后通过 `detectPageAlert` 仅探测可见告警条/弹窗（绝不误判输入框正文），遇到限流、队列满、内容策略拦截或登录失效时立即自动暂停。
8. **本地 MCP Server (`native_host --mcp`) + TVC 导演技能**：通过单条 stdio JSON-RPC 2.0 服务向 Claude Desktop / Cursor / Codex 开放 10 个工作区工具（项目管理、媒体列表、额度读取、文本归档读写、`workspace_push_storyboard` 支持 `repeatCount`、`workspace_inspect_clip_frames` 直接返回 JPEG 接触表图像供视觉质检、`workspace_compose_video` 支持 `clipTrims`/`mutedVideos`/`duckBgm`、`workspace_process_audio`、`workspace_doctor`）；配套 [`docs/skills/commercial-tvc-workspace/SKILL.md`](docs/skills/commercial-tvc-workspace/SKILL.md) 商业广告三层门控工作流 Skill；桌面启动器「首次配置 / 高级」内可直接查看并复制标准 MCP 配置 JSON。
9. **三端联动脱敏诊断体检 (`pnpm workspace:doctor`)**：桌面启动器顶部 `🩺 体检`、扩展设置页「🩺 全链路体检」与命令行 `pnpm workspace:doctor`（`pnpm run doctor` / `native_host --doctor [--json]`）统一覆盖浏览器、FFmpeg、Native Messaging 清单、扩展版本一致性、账号快照、云盘状态与最近 50 行日志，自动将用户主目录、Cookie、Bearer / API Key / OAuth Token 与邮箱遮蔽为占位符，一键复制脱敏诊断包。

## 项目结构

```text
google-ai-workspace/
├── .github/workflows/
│   ├── ci.yml                        # 跨平台 CI 矩阵 (ubuntu / macos / windows) + Smoke 检查
│   └── release.yml                   # Tag 触发自动化打包与 Draft Release 发布
├── docs/
│   ├── ARCHITECTURE.md               # 完整架构设计与安全工程说明
│   ├── GoogleAIWorkspace_Composer.ipynb
│   ├── remote-rules.example.json     # 远程热更新规则示例
│   ├── templates-pack.example.json   # 示例提示词模板包（可直接导入模板库）
│   └── skills/
│       └── commercial-tvc-workspace/ # Agent 商业广告三层制片与抽帧质检 Skill
├── scripts/
│   ├── smoke-check-extension.mjs     # 扩展产物与 React.lazy 分包完整性校验
│   ├── prepare-sidecar.mjs           # 编译并同步 Tauri Sidecar (native_host)
│   ├── run-native-host.mjs           # 按参数透传执行 native_host (--doctor / --mcp)
│   └── install-local-app.mjs         # 安装桌面端到 /Applications 并校验 4 份扩展产物一致
├── packages/
│   ├── shared/                       # 模块化共享层 (tools-utils / media-utils / template-engine / backup-sanitizer / doctor-sanitizer)
│   ├── extension/                    # Chrome MV3 扩展 (background/* + content/* + adapters/* + sidepanel/hooks|components)
│   └── desktop-launcher/
│       ├── native-host/              # 模块化 Rust Native Host (streaming FFmpeg compose + mcp + inbox + doctor)
│       └── src-tauri/                # 模块化 Tauri v2 桌面启动器 (models/storage/process/chrome_prefs/native_sync/doctor/commands/tray)
├── eslint.config.mjs                 # ESLint 10 Flat Config (typescript-eslint + react-hooks)
├── vitest.config.mts                 # Happy-DOM 单元测试与 React UI 组件测试配置
└── package.json
```

## 快速开始

### 前置依赖

- Node.js >= 22.12（与 Vitest 5 引擎要求一致：`^22.12.0 || ^24.0.0 || >=26.0.0`）& pnpm >= 9
- Rust 工具链（`rustup` / `cargo` + `clippy`）
- 本机已安装标准版 Google Chrome（可选安装 `ffmpeg` / `ffprobe` 启用本机合成）

### 1. 安装依赖

```bash
pnpm install
```

### 2. 开发模式运行

```bash
pnpm dev:desktop   # 构建扩展 + 准备 Sidecar + 启动 Tauri 桌面端
pnpm dev:ext       # 仅调试 Chrome 扩展（开启 HMR 热更新）
```

### 3. 首次启动与绑定（仅需操作一次）

1. 在启动器中点击主账号 **“启动”**，打开独立配置目录的真实 Chrome 窗口并登录 Google AI Pro 账号。
2. 正式版 Google Chrome 137+ 已忽略 `--load-extension`（Chromium / Chrome for Testing 仍支持）。首次使用请点击启动器 **“打开扩展目录”**，在 `chrome://extensions` 开启开发者模式后加载该目录（配置目录持久化后无需重复登录）。
3. 复制扩展 ID 粘贴回启动器并点击 **“绑定通道”**，完成 `NativeMessagingHosts` 注册。

### 4. 代码检查、测试、可复现构建与本机同步安装

```bash
pnpm typecheck                       # 全仓 TypeScript 严格类型检查
pnpm lint                            # ESLint 零警告校验 (no-explicit-any / react-hooks)
pnpm test                            # Vitest (.test.ts / .test.tsx UI 测试) + Rust 单元与并发测试
pnpm workspace:doctor                # 运行全链路脱敏环境体检（支持 -- --json，或 pnpm run doctor）
pnpm mcp:server                      # 启动本地 stdio MCP Server (native_host --mcp)
REPRODUCIBLE_BUILD=1 pnpm build:ext  # 生成无时间戳的可复现扩展产物（CI 默认启用）
pnpm smoke:ext                       # 校验扩展 Manifest/入口文件及 React.lazy 分包完整性
pnpm build:desktop                   # 构建生产级扩展 + Sidecar + 桌面安装包
pnpm install:macos                   # 构建并安装到 /Applications + 校验 4 份扩展完全同步
```

> 安装完新版本后，若 Chrome 已在运行，只需在扩展侧边栏点击 **「设置 → ↻ 重载扩展」** 即可热加载最新版本，无需重启浏览器。

## 远程热更新规则配置

将 `docs/remote-rules.example.json` 托管到 GitHub Raw 或 Cloudflare Worker（`https://` 地址），直接在扩展侧边栏右上角 **“设置”** 中填入地址并点击 **“同步规则”** 即可生效，扩展也会在启动时及每 6 小时自动拉取最新规则。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源发布。
