# Google AI Pro Workspace (V3)

面向 Google AI Pro 订阅用户的本地桌面聚合工作台：直接复用本机标准 Google Chrome 浏览器与官方网页端（100% 消耗官方订阅额度而非额外按量计费 API），在一个工作区中集中切换 **Gemini、NotebookLM (Gemini Notebook)、Flow、Flow Music、Google AI Studio (免费配音)** 与 **Colab**，并内置创作简报与 Prompt 模板引擎、实时信息密度评分、本地 FFmpeg 成片合成、云盘同步与桌面级多账号隔离。

## 核心特性

1. **原生 Chrome 登录态隔离 + 多账号额度总览 + 直达启动**：底层通过 Tauri 启动器（配置显式严格 CSP，8 秒/焦点通过轻量 `get_runtime_status` 刷新运行状态，支持暗色/浅色/跟随系统主题）拉起本机标准 Chrome + 独立 `--user-data-dir`，原生兼容 Passkey、2FA 与多账号配置目录隔离；支持**环境健康检查**、**单账号一键直达各工具**、**自动放行多文件下载**与 `⌘/Ctrl+Shift+G` 全局呼出。
2. **消费已有 Pro 订阅额度 + MV3 可靠同步**：直接运行官方网页端消耗 Pro 权益与 AI Credits；支持 **Shadow DOM + `aria-label` 额度识别**、**`chrome.storage.session` + `chrome.alarms` 挂起补偿同步**、**一键同步全部额度**、**今日/本周使用统计**与**低额度橙色预警**；超过 1 小时的读数置灰并标注时间，Flow 提交生成后按页面标注的消耗估算余额。
3. **39 套专业 Prompt 模板库 + 创作简报 + 目标工具记忆 + 快捷键**：
   - 内置 39 套双语创作模板，按 **🎬 视频 · 🎵 音乐 · 🖼 图片 · 📝 文案资料** 两级分类整理，并附带开箱即用的示例导入包 [`docs/templates-pack.example.json`](docs/templates-pack.example.json)。
   - **创作简报（按项目隔离 `briefByProject` + 300ms 防抖保存）**：支持主题、风格、主体、场景、画幅、镜头数、情绪、避坑约束及命名方案 presets；支持 **`⌘/Ctrl+K`** 秒切模板搜索、**`⌘/Ctrl+Enter`** 快捷键派发草稿。
   - **队列目标记忆与配乐识别**：拆分时自动识别配乐提示词（通常是 `---` 之后的段落），单独编号且只发往 `Flow Music`；队列区分「已发 · 待下载」与「已下载」，生成结果归集后自动关联回对应分镜。
   - **外观主题与无障碍**：支持跟随系统 / 暗色 / 浅色三态切换及 `prefers-reduced-motion` 减弱动效。
4. **无缝跨工具流水线 + 零轮询 SPA 监听**：
   - 按工作台项目记住上次用过的 Flow 项目页与 Gemini Notebook 笔记本页，派发时直接打开；派发到 Flow 后提醒确认画幅。
   - Chrome MV3 Side Panel（`React.lazy` 分片按需加载各视图）与闭式 Shadow DOM 右侧悬浮快切胶囊联动；页面脚本优先采用零轮询 Navigation API（`navigatesuccess`）感知 SPA 路由切换。
5. **本机 FFmpeg 流式成片 + 扩展内音频试听/裁剪工作室**：
   - 支持 **FFmpeg `-progress pipe:1` 实时合成进度条与中途「取消合成」**（强杀进程并清理临时 `.tmp`/`.srt` 文件）。
   - 新增 **页内分块音频试听（`READ_MEDIA_CHUNK` → `<audio>` Blob 播放器）** 与 **音频裁剪/淡入淡出导出（`PROCESS_AUDIO` → MP3/WAV）**；同时保留旁白 + 配乐双轨 `amix` 混音、SRT 字幕烧录及 Colab AI 联动。
6. **Colab 与云盘接力**：笔记本按工作台勾选的视频、顺序、旁白、配乐与画幅/转场设置合成，混音与本机合成一致；云盘可用时自动补传本机素材并写入剪辑笔记本；没有 Drive 桌面版时改为引导上传。笔记本在运行时本地磁盘渲染、校验后写回云盘，缓存 Whisper 模型，默认在落盘后释放运行时节省计算单元。导出后直接打开云盘里的笔记本；工作台之后的改动实时写入项目目录，重跑即生效，不必重新导出；手填字幕一并烧录；成片同步回本机后侧边栏提示播放。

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
│   └── templates-pack.example.json   # 示例提示词模板包（可直接导入模板库）
├── scripts/
│   ├── smoke-check-extension.mjs     # 扩展产物与 React.lazy 分包完整性校验
│   ├── prepare-sidecar.mjs           # 编译并同步 Tauri Sidecar (native_host)
│   └── install-local-app.mjs         # 安装桌面端到 /Applications 并校验 4 份扩展产物一致
├── packages/
│   ├── shared/                       # 模块化共享层 (tools-utils / media-utils / template-engine / backup-sanitizer)
│   ├── extension/                    # Chrome MV3 扩展 (background/* + content/* + adapters/* + sidepanel/hooks|components)
│   └── desktop-launcher/
│       ├── native-host/              # 模块化 Rust Native Host (streaming FFmpeg compose/cancel + read_media_chunk + process_audio)
│       └── src-tauri/                # 模块化 Tauri v2 桌面启动器 (models/storage/process/chrome_prefs/native_sync/commands/tray)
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
REPRODUCIBLE_BUILD=1 pnpm build:ext  # 生成无时间戳的可复现扩展产物（CI 默认启用）
pnpm smoke:ext                       # 校验扩展 Manifest/入口文件及 React.lazy 分包完整性
pnpm build:desktop                   # 构建生产级扩展 + Sidecar + 桌面安装包
pnpm install:macos                   # 构建并安装到 /Applications + 校验 4 份扩展完全同步
```

> 安装完新版本后，若 Chrome 已在运行，只需在扩展侧边栏点击 **「设置 → ↻ 重载扩展」** 即可热加载最新版本，无需重启浏览器。

## 远程热更新规则配置

将 `docs/remote-rules.example.json` 托管到 GitHub Raw 或 Cloudflare Worker（`https://` 地址），直接在扩展侧边栏右上角 **“设置”** 中填入地址并点击 **“同步规则”** 即可生效，扩展也会在启动时及每 6 小时自动拉取最新规则。
