# Google AI Pro Workspace (V3)

面向 Google AI Pro 订阅用户的本地桌面聚合工作台：直接复用本机标准 Google Chrome 浏览器与官方网页端（100% 消耗官方订阅额度而非额外按量计费 API），在一个工作区中集中切换 **Gemini、NotebookLM (Gemini Notebook)、Flow、Flow Music、Google AI Studio (免费配音)** 与 **Colab**，并内置创作简报与 Prompt 模板引擎、实时信息密度评分、本地 FFmpeg 成片合成、云盘同步与桌面级多账号隔离。

## 核心特性

1. **原生 Chrome 登录态隔离 + 多账号额度总览 + 直达启动**：底层通过 Tauri 启动器拉起本机标准 Chrome + 独立 `--user-data-dir`，原生兼容 Passkey、2FA 与多账号配置目录隔离；启动器内置**环境健康检查（Chrome / 原生通道 / 扩展安装 / FFmpeg 状态）**、**单账号一键直达各工具**、**启动自动放行 Flow / Music / AI Studio / NotebookLM 多文件下载**、**系统托盘工具直达菜单**与全局快捷键 `⌘/Ctrl+Shift+G` 呼出。
2. **消费已有 Pro 订阅额度 + 增强同步**：直接运行官方网页端消耗 Pro 权益与 AI Credits；支持 **Shadow DOM + `aria-label` 前/后缀额度识别**、**多阶段冷启动同步**、**一键同步全部额度**、**今日/本周使用次数统计**、**积分消耗明细**与**低额度橙色预警**。
3. **39 套专业 Prompt 模板库（视频 / 音乐 / 图片 / 文案资料分类）+ 结构化创作简报 + 实时质量评分**：
   - 内置 39 套双语创作模板，按 **🎬 视频（18 套：连贯分镜 / 衔接润色 / Flow 单镜）· 🎵 音乐（14 套：Gemini 写编曲词 / Flow Music 风格直出）· 🖼 图片（5 套：Gemini 写图词 / 关键帧与角色三视图 / 海报 / 静物）· 📝 文案资料（2 套）** 两级分类整理，支持参考主流 AI 音乐软件的多曲风制作工作流，并自动静默升级未魔改的旧版内置模板（`LEGACY_DEFAULT_TEMPLATE_CONTENTS`），同时完整保留用户手改模板与自建模板。
   - **创作简报（按项目隔离 `briefByProject` + 300ms 防抖自动保存）**：支持主题、风格、主体、场景、画幅（16:9 / 9:16 / 1:1 / 2.39:1）、镜头数、情绪与多选避坑约束；支持把常用设定保存为**命名简报方案（`briefPresets`）**一键套用。
   - **双语引擎与 1 键译英**：根据 `outputLang` 或目标工具自动推断输出语言（`flow` / `flowmusic` 默认纯英文并自动翻译中文预设词）；检测到 EN 模板中含中文字符时，一键点击 **「✨ 用 Gemini 译为英文」** 即可送往 Gemini 润色成纯正英文提示词。
   - **实时信息密度评分（`evaluatePromptQuality`）**、收藏置顶、独立自定义模板 JSON 导出/导入，以及全量工作台配置备份 `version: 2`（兼容恢复 `v1`）。
4. **无缝跨工具流水线 + 网页悬浮快切胶囊 + 派发前预检**：
   - Chrome MV3 Side Panel 与闭式 Shadow DOM 右侧悬浮快切胶囊联动，支持**智能分层右键菜单**、**`⚡ 抓并拆队列`**、**「✨ 衔接优化」/「↕ 生成过渡镜」**，以及可选的**派发后自动点击发送（Shift 单次反转）**。
   - **派发前就绪预检**：复用到已有标签页且无可见输入框时，通过 `INSPECT_PAGE_COMPAT` 与 URL 规则快速识别登录页或项目列表首页，即时提示跳转指引并提供「页面诊断」快捷入口。
5. **本机 FFmpeg 多模态成片 + 非破坏式列表管理**：
   - 自动捕获 Flow / Flow Music / Whisk / AI Studio (WAV) / NotebookLM 播客音频，自动探测真实时长与分辨率（`ffprobe`）；支持**旁白 + 配乐双轨 `amix` 混音**、**SRT/草稿字幕烧录**、**图文/播客转视频 (`COMPOSE_IMAGE_VIDEO`)**、多种转场与画幅比例及 **Google Colab AI 剪辑模板**联动。
   - 素材「从列表移出（×）」默认非破坏式隐藏（`hiddenMediaByProject`，保留本地原文件），支持「撤销」与「全部恢复」。

## 项目结构

```text
google-ai-workspace/
├── .github/workflows/
│   └── ci.yml                        # GitHub Actions (typecheck / lint / vitest / cargo clippy+test)
├── docs/
│   ├── ARCHITECTURE.md               # 完整架构设计与安全工程说明
│   ├── GoogleAIWorkspace_Composer.ipynb
│   └── remote-rules.example.json     # 远程热更新规则示例
├── scripts/
│   ├── prepare-sidecar.mjs           # 编译并同步 Tauri Sidecar (native_host)
│   └── install-local-app.mjs         # 安装桌面端到 /Applications 并校验 4 份扩展产物一致
├── packages/
│   ├── shared/                       # 共享协议、Strict ToolId、39 套分域模板渲染与质量评分引擎、备份校验
│   ├── extension/                    # Chrome MV3 扩展（WXT + React 19 + Hooks 模块化 + Shadow DOM）
│   └── desktop-launcher/
│       ├── native-host/              # 模块化 Rust Native Host (protocol/util/archive/media/compose/quota)
│       └── src-tauri/                # Tauri v2 桌面启动器与多 Chrome Profile 管理器
├── eslint.config.mjs                 # ESLint 9 Flat Config (typescript-eslint + react-hooks)
├── vitest.config.ts                  # Happy-DOM 单元测试与 React UI 组件测试配置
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
2. 如新版 Chrome 未自动挂载 `--load-extension`，点击启动器 **“打开扩展构建目录”**，在 `chrome://extensions` 开启开发者模式后加载该目录（配置目录持久化后无需重复登录）。
3. 复制扩展 ID 粘贴回启动器并点击 **“绑定通道”**，完成 `NativeMessagingHosts` 注册。

### 4. 代码检查、测试、可复现构建与本机同步安装

```bash
pnpm typecheck                       # 全仓 TypeScript 严格类型检查
pnpm lint                            # ESLint 零警告校验 (no-explicit-any / react-hooks)
pnpm test                            # Vitest (.test.ts / .test.tsx UI 测试) + Rust 单元与并发测试
REPRODUCIBLE_BUILD=1 pnpm build:ext  # 生成无时间戳的可复现扩展产物（CI 默认启用）
pnpm build:desktop                   # 构建生产级扩展 + Sidecar + 桌面安装包
pnpm install:macos                   # 构建并安装到 /Applications + 校验 4 份扩展完全同步
```

> 安装完新版本后，若 Chrome 已在运行，只需在扩展侧边栏点击 **「设置 → ↻ 重载扩展」** 即可热加载最新版本，无需重启浏览器。

## 远程热更新规则配置

将 `docs/remote-rules.example.json` 托管到 GitHub Raw 或 Cloudflare Worker（`https://` 地址），直接在扩展侧边栏右上角 **“设置”** 中填入地址并点击 **“同步规则”** 即可生效，扩展也会在启动时及每 6 小时自动拉取最新规则。
