# Google AI Pro 聚合工作台技术架构方案 (V1–V4.5)

## 一、 核心需求与可行性边界

### 1. 需求目标

- 聚合 Google AI Pro 订阅包含的核心创作工具：Gemini、NotebookLM (Gemini Notebook)、Flow（图/视频）、Flow Music（音乐）、AI Studio（免费语音）与 Colab（云端剪辑）。
- 仅登录一次 Google 账号，在同一工作台中无缝切换不同工具，并汇总展示对应额度状态。
- 不额外充值购买开发者 API，100% 消耗已付费的 Google AI Pro 订阅额度。
- 规避谷歌对嵌入式浏览器的安全风控拦截，同时具备清晰的分层与模块化架构。

### 2. 架构选型结论：为什么选择“真实 Chrome + MV3 扩展 + Tauri 启动器”？

| 备选方案 | 能否消耗 Pro 订阅 | 登录风控风险 | 落地可行性 |
| :--- | :--- | :--- | :--- |
| 纯 Web SaaS (iframe 嵌套) | 不可行 | N/A | 谷歌全系禁用 iframe (X-Frame-Options / CSP)，且无消费级订阅 API |
| 纯 Web SaaS (官方 API 重写) | 不可以（需另付 API 费用） | 零风险 | 违背“不额外充值”的核心前提；Flow Credits 明确不可与 API 互通 |
| Electron 封装 WebView | 可以 | 中高（易触发“浏览器不安全”拦截） | 需持续对抗 UA/Client Hints 检测，且难以兼容 Passkey 与硬件 2FA |
| 本机真实 Chrome + 扩展 + Tauri 启动器（本方案） | 可以（100% 订阅额度） | 极低（纯原生浏览器） | 最佳平衡点：原生通过所有登录验证，独立 Profile 隔离出类桌面软件体验 |

## 二、 四层可扩展模块化架构

```text
+-----------------------------------------------------------------------+
|  Layer 4: 桌面启动器与原生桥接层 (packages/desktop-launcher)           |
|  - src-tauri/src/: 模块化 Rust 启动器 (tauri.conf.json 配置显式严格 CSP)|
|    * models / storage / process / chrome_prefs / native_sync / doctor   |
|    * commands: 全量 get_dashboard_state、get_runtime_status 与体检/MCP|
|  - native-host/src/: 模块化持久连接二进制宿主                          |
|    * protocol.rs (4字节长度头 JSON 协议，支持长连接流式进度的分帧输出)|
|    * util.rs (原子写盘、base64 分块编码、路径穿越净化、OS 壳调用)      |
|    * archive.rs (文本归档 CRUD、云盘开关与手动补传)                  |
|    * colab.rs (按项目与工作台合成设置生成 Colab Notebook 并交接)     |
|    * backfill.rs (云盘恢复后补传本机归档与素材)                       |
|    * media.rs (媒体探测缓存、下载扫描、READ_MEDIA_CHUNK 分块试听读取)   |
|    * inbox.rs & mcp.rs (`--mcp` stdio JSON-RPC 2.0 服务端与分镜收件箱)|
|    * doctor.rs (`--doctor` 全链路环境体检与秘钥/路径统一脱敏器)      |
|    * compose/ (mod.rs/frames.rs/audio.rs/probe.rs/runner.rs/srt.rs:        |
|      FFmpeg 流式进度、12帧接触表抽取、clipTrims 精剪、静音与 BGM 闪避)   |
|    * quota.rs (父进程链工作区探测与并发安全额度快照持久化)              |
+-----------------------------------+-----------------------------------+
                                    | Native Messaging (stdio / Port)
                                    v
+-----------------------------------------------------------------------+
|  Layer 3: Chrome MV3 扩展与 Side Panel (packages/extension)           |
|  - background/: 模块化 Service Worker 网关                             |
|    * message-guard.ts / message-router.ts (来源校验与消息分发)         |
|    * quota-sync.ts (chrome.storage.session + alarms 挂起补偿同步)      |
|    * native-bridge.ts (startStreamingCompose 长连接流式转发与取消控制) |
|    * download-tracker.ts / prompt-dispatcher.ts / context-menus.ts    |
|  - sidepanel/hooks/: 领域状态解耦与多窗口 storage.onChanged 同步       |
|    * useWorkspaceStorageSync / useDraft / useDispatchText             |
|    * useTemplateBriefs.ts (按项目简报、300ms防抖+失焦落盘、方案预设)   |
|    * useStoryboard.ts (分镜队列持久化和 queueTargetTool 目标记忆 + 收件箱)|
|    * useBatchQueueRunner.ts (自动批量派发、随机抖动冷却、限流暂停)       |
|    * useProjectMedia.ts (流式合成进度、取消、Blob 音频试听、裁剪导出)  |
|  - sidepanel/: App.tsx (React.lazy 路由分包 + 暗/浅/系统主题 + ⌘K/⌘↵)  |
|    * components/{panes,storyboard,archives,archives/composer}/*        |
+-----------------------------------+-----------------------------------+
                                    | Chrome Extension Messaging
                                    v
+-----------------------------------------------------------------------+
|  Layer 2: 网页适配与悬浮胶囊层 (packages/extension/{content,adapters})|
|  - content/: 内容脚本主流程、工具绑定与额度上报、胶囊控制、消息处理   |
|  - BaseToolAdapter + dom-input.ts: 零重排 DOM 提取与兼容性报告诊断    |
|  - spa-location-watcher.ts: 优先零轮询 Navigation API (navigatesuccess)|
|  - floating-dock.ts: 闭式 Shadow DOM (data-gaw-ui) 右侧悬浮快切胶囊   |
+-----------------------------------+-----------------------------------+
                                    | Shared Contracts & Hot-Update Rules
                                    v
+-----------------------------------------------------------------------+
|  Layer 1: 共享协议、模板渲染与质量评估层 (packages/shared)              |
|  - tools-utils.ts / media-utils.ts / template-engine.ts /             |
|    backup-sanitizer.ts / doctor-sanitizer.ts + 统一入口 utils.ts      |
|  - Strict ToolId、42 套四领域模板、inferQueueTargetTool、themeMode 校验|
+-----------------------------------------------------------------------+
```

## 三、 工具真实域名与适配策略

所有工具采用 `urlPrefixes: string[]` 多前缀边界匹配（防范域名前缀欺骗如 `flow.google.evil.com`）：

| 工具 ID | 工具名称 | 主入口 URL | 兼容匹配前缀 | 额度展示方式 |
| :--- | :--- | :--- | :--- | :--- |
| `gemini` | Gemini | `https://gemini.google.com/app` | `gemini.google.com` | 动态限额，标记 Pro 在线状态 |
| `notebooklm` | NotebookLM | `https://notebook.google.com/` | `notebook.google.com`, `notebooklm.google.com` | 动态限额，标记 Pro 在线状态 |
| `flow` | Flow (图/视频) | `https://flow.google.com/` | `flow.google.com`, `flow.google`, `labs.google/fx/tools/flow` | 精准选择器 + 正则提取 AI Credits（账号详情面板打开时可读） |
| `flowmusic` | Flow Music | `https://www.flowmusic.app/` | `www.flowmusic.app`, `flowmusic.app`, `flowmusic.google`, `flowmusic.google.com`, `labs.google/fx/tools/music-fx` | 账号菜单项整句匹配 AI Credits（账号菜单打开时可读） |
| `aistudio` | AI Studio (配音) | `https://aistudio.google.com/` | `aistudio.google.com`, `makersuite.google.com` | 免费生成语音配音与长文本 Prompt |
| `colab` | Colab (剪辑) | `https://colab.research.google.com/` | `colab.research.google.com` | 云端算力在线（不挂载自动填表） |

### Colab 与 Google 云盘交接

- **云盘可写**（同步已开启且 Drive 桌面版运行中）：点击「Colab AI 剪辑」时先把本机残留的当前项目素材补传到云盘，再把预填项目名的笔记本写入 `GoogleAIWorkspace/`。设置页的「补传本地素材到云盘」处理全部项目。补传按净化后的文件名判重，且只复制：不删除本机文件、不覆盖云盘同名文件（内容大小不同时另存为 `-N` 副本）、不跟随符号链接。
- **云盘不可写**：笔记本写入本机归档目录并在文件管理器中定位，侧边栏常驻显示下一步：在 Colab 上传笔记本，运行第 1 步时上传素材（文件保存进云盘项目目录）。
- **工作台合成设置**：「Colab AI 剪辑」把勾选的视频及顺序、片段裁剪区间 (`clipTrims`)、单片段静音列表 (`mutedVideos`)、旁白、配乐、音量、BGM 自动闪避 (`duckBgm`)、转场与画幅一并写入笔记本；文件名换算成补传后的云盘实际名称，时区用于生成成片文件名。项目里还没有视频时不带设置，笔记本按目录内容合成或引导上传；列表被清空时笔记本拒绝合成（可在第 1 步取消勾选 `USE_WORKBENCH_LIST`）。手填字幕文本随设置传递，笔记本优先烧录它（分段规则与 `compose/srt.rs` 一致），为空才用 Whisper。笔记本的滤镜图与 `compose/mod.rs` 保持一致（含 `trim`/`atrim`、`amix` 的 `normalize=0` 及 `sidechaincompress` 侧链闪避），修改任一侧时需同步另一侧。
- **导出后的同步**：工作台改动经 `SAVE_COLAB_PLAN` 写入云盘项目目录的 `.workbench_plan.json`，笔记本每次运行时读取，不旧于内嵌设置时生效。设置文件与笔记本均原地覆盖写：云盘桌面版在「改名覆盖」后会丢失文件 ID。
- **直达与回传**：Drive 桌面版分配的文件 ID（扩展属性 `com.google.drivefs.item-id#S`）用于拼出笔记本直达链接，拿不到时退回 Colab 首页；侧边栏通过 `GET_COLAB_STATUS` 轮询（最长 3 小时）发现同步回本机的新成片。
- **笔记本**：校验云盘真正挂载；素材拷到运行时本地磁盘处理，结果经 `.part` + 大小校验 + `fsync` 写回；Whisper 模型缓存于 `MyDrive/GoogleAIWorkspace_Models`；释放运行时前核对产物并执行 `drive.flush_and_unmount()`。挂载校验、落盘、模型缓存与释放的思路参考 [EasyColab](https://github.com/wy51ai/easycolab)；其免网页唤醒、后台保活与复制刷新令牌到虚拟机的做法未采用。

## 四、 模板引擎、创作简报与配置迁移设计

1. **内置模板静默升级（`LEGACY_DEFAULT_TEMPLATE_CONTENTS` + `mergeDefaultTemplates`）**
   - 当扩展随版本更新升级了内置模板（如新增 `{{画幅}}`/`{{避坑}}` 条件块或优化 `outputLang`）时，启动读取 `promptTemplates` 会比对每条内置模板的历史内容哈希/原文清单。
   - 若用户未手动修改过该模板（命中 `LEGACY_DEFAULT_TEMPLATE_CONTENTS[id]`），则静默升级为新版正文与元数据；若用户已魔改，则完整保留用户文案并补全缺失的分类与语言字段；所有自定义模板（`custom-tpl-*`）独立保留并支持通过 JSON 独立导入导出。
2. **结构化创作简报与语言感知（`TemplateBrief` & `inferTemplateOutputLang`）**
   - 简报按当前项目隔离保存在 `briefByProject`（首次加载自动兼容迁移旧版全局 `templateTopic` / `templateStyle` / `templateBriefExtras`），输入时内存即时渲染预览，存储层采用 300ms 防抖 + `onBlur`/`pagehide`/切换项目强制落盘，减少高频 `chrome.storage` 写入。
   - 使用严格的联合类型 `ToolId` 在编译期杜绝拼写错误，由共享函数 `inferTemplateOutputLang()` 统一判定 `flow` / `flowmusic` 走纯英文渲染路径。针对英文模板下误含中文字符的场景，UI 提供一键 **「✨ 用 Gemini 译为英文」** 触发 `buildGeminiTranslatePrompt()` 自动翻译润色。
3. **配置备份 `version: 2` 与多窗口同步**
   - `handleExportBackup` 导出完整用户状态（含 `pinnedTemplateIds`、`briefByProject`、`briefPresets`、`hiddenMediaByProject`、`floatingDockEnabled` 等全部键值）；`sanitizeImportedBackup()` 同时兼容 `v1` 与 `v2` 备份文件，严格过滤非法 URL 协议与超限数组。
   - 各 Hook 统一订阅 `chrome.storage.onChanged`（限定 `local` 区域），并在活跃编辑期间通过 `dirtyRef` 防止多侧栏窗口互相覆盖正在输入的文本。

## 五、 关键工程、安全与权限设计

1. **避免页面掉帧（No-Reflow 与限定容器额度采集）**
   - 严禁在 `MutationObserver` 回调中读取 `document.body.innerText`，统一改用跳过 `<script>`/`<style>` 的可见文本提取，优先精准 CSS 选择器，兜底仅扫描顶栏/导航容器；未配置抓取规则的工具（Gemini、NotebookLM）不挂常驻 `MutationObserver`。
2. **派发前就绪预检与 SPA 竞态处理**
   - `background.ts` 在复用已有标签页派发 Prompt 前，先检查 `accounts.google.com` 登录页，再发起轻量 `INSPECT_PAGE_COMPAT` 预检；若脚本在线但无可见输入框且 URL 命中非创作路径（`classifyNonCreationPageHint`），立即返回可操作引导与「页面诊断」入口，避免无谓等待超时。
3. **扩展权限最小化说明（`host_permissions` vs `optional_host_permissions`）**
   - 所有官方内置站点域名均显式收敛在 `host_permissions` 中。
   - Manifest 保留 `optional_host_permissions: ['https://*/*']`，是因为工作台允许用户在「设置 → 自定义 AI 工具」中输入任意第三方 HTTPS AI 网站，扩展仅在用户主动添加该自定义工具时通过 `chrome.permissions.request({ origins: [originPrefix + '/*'] })` 弹出一次性按域名授权，不在安装阶段索取全网读取权限。
   - `tabs` 与 `scripting` 仅用于在目标工具标签页已存在时聚焦激活、在内容脚本尚未加载时按需补注入。
4. **Native Messaging 安全加固与原子操作**
   - 全流程强制通过 `sanitize_filename()`、`validate_existing_filename()` 与 `check_canonical_under()` 阻断 `../` 路径穿越与符号链接逃逸；stdio 收发严格限制 10MB 输入 / 1MB 输出；文件写盘及 FFmpeg 合成均先写入唯一临时文件再 `rename`，配合超时强杀隔离与 1MB 滚动诊断日志。
   - 媒体列表删除默认采用非破坏式清单移出（`hiddenMediaByProject`），保留原始素材文件不被误删，可随时撤销恢复。
5. **不可信输入的信任边界**
   - 后台消息路由先校验来源：网页内容脚本只能发送 `UPDATE_QUOTA`、`INCREMENT_USAGE`、`SWITCH_TOOL`、`OPEN_ALL_TOOLS`，其余操作（含全部原生宿主调用）仅接受扩展自身页面。
   - 远程规则只能把内置工具指向 `TRUSTED_BUILTIN_HOSTS` 内的 HTTPS 主机；远程或导入的额度正则须通过 `isSafeRegexPattern()` 静态检查。
   - 导入备份经字段白名单与数量/长度上限清洗，自定义工具不能顶替内置 ID；备份中的远程规则地址需用户在设置页确认后才启用。
   - `SYNC_MEDIA_FILE` 的源文件限定在「下载」目录、当前归档目录或 `GoogleAIWorkspace` 目录内。
6. **可复现构建、严格 CSP 与跨平台持续集成**
   - `packages/extension/wxt.config.ts` 默认在 `version_name` 追加本地构建时间戳以便核对热更新覆盖是否成功；在 CI 或设置 `REPRODUCIBLE_BUILD=1` 时省略动态时间戳以生成确定性 Manifest（仅保留 `"version": "3.0.0"`），并由 `pnpm smoke:ext`（`scripts/smoke-check-extension.mjs`）校验 Manifest 权限、图标与 `React.lazy` 分片产物。
   - `packages/desktop-launcher/src-tauri/tauri.conf.json` 显式启用严格 CSP（`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:`），`.github/workflows/ci.yml` 在 Linux / macOS / Windows 三平台矩阵运行 `clippy -D warnings` 与 `cargo test`，并单独执行 `cargo audit`；Actions 固定到提交 SHA、Rust 工具链固定版本，由 Dependabot 提出升级，`release.yml` 在 tag 推送时自动输出确定性扩展包与桌面端 Draft Release。
7. **自动批量队列、可选本地 MCP 与脱敏诊断**
   - **自动批量与限流保护**：`useBatchQueueRunner` + `lib/batch-runner.ts` 按分镜顺序、`repeatCount` (`×1/×2/×3`) 与 `kind`（`music` → `flowmusic`、视频 → `flow`）逐条派发，单镜多抽仅在最后一次抽卡时标记已发并关联下载；每次前后通过 `CHECK_PAGE_HEALTH` → `INSPECT_PAGE_HEALTH` → `detectPageAlert` 检查可见 toast/alert/dialog（限定短文本且排除输入编辑器节点），一旦识别限流/队列满/内容策略/登录失效立即暂停；两项间按基准冷却 + 随机抖动等待，或等待下载追踪器回写后再继续，并保留「⏭ 立即下一条」人工干预入口。
   - **可选 stdio MCP 与分镜收件箱**：`native_host --mcp` 运行纯 stdio JSON-RPC 2.0 服务，stdout 严禁输出非协议日志；开放 10 个工作区工具（含只读查询、`workspace_push_storyboard`、`workspace_inspect_clip_frames` 返回 JPEG 接触表图像与精确时间戳、`workspace_compose_video`、`workspace_process_audio`、`workspace_doctor`），配套 [`docs/skills/commercial-tvc-workspace/SKILL.md`](skills/commercial-tvc-workspace/SKILL.md) 商业广告工作流 Skill；外部 Agent 推送的批次写入 `<appData>/storyboard-inbox.json`，侧边栏仅允许自身扩展页调用 `NATIVE_PULL_STORYBOARD_INBOX`（内容脚本消息白名单不变）。
   - **统一脱敏体检**：`packages/shared/src/doctor-sanitizer.ts` 与 Rust `doctor.rs` 使用一致的正则/扫描遮蔽规则，将 `/Users/<name>`、`/home/<name>`、`C:\Users\<name>`、`Authorization`/`Cookie` 头、`Bearer`、`AIza*`、`ya29.*`、敏感查询参数与邮箱前缀统一脱敏，保证 CLI (`pnpm workspace:doctor` / `pnpm run doctor`)、桌面端与侧边栏导出的诊断包不含个人身份与凭据信息。
