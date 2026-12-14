export type BuiltinToolId =
  | 'gemini'
  | 'notebooklm'
  | 'flow'
  | 'flowmusic'
  | 'aistudio'
  | 'whisk'
  | 'colab';

export type ToolId = BuiltinToolId | `custom-${string}` | 'fallback';

export interface QuotaRule {
  /** 优先尝试的 CSS 选择器列表（按顺序降级，避免全文扫描） */
  selectors?: string[];
  /** 整段文本必须恰好是额度才算命中（如账号菜单项），优先于 selectors */
  exactSelectors?: string[];
  /** 兜底扫描时允许的容器选择器（避免扫描正文和脚本标签） */
  fallbackContainerSelectors?: string[];
  /** 从匹配文本中提取额度的正则表达式 */
  regex?: string;
  /** 匹配页面上「本次生成将消耗 N」的正则（第一个捕获组是点数），用于提交后估算余额 */
  costRegex?: string;
  /** 展示模板，如 "剩余: $1 积分" */
  format?: string;
  /** 未命中时的默认文案 */
  fallbackText: string;
}

export interface ToolConfig {
  id: ToolId;
  name: string;
  /** 支持多域名/重定向兼容匹配 */
  urlPrefixes: string[];
  defaultUrl: string;
  /** 跨工具 Prompt 自动填充时的输入框选择器 */
  promptInputSelector?: string;
  /** 提取最新 AI 回复的 CSS 选择器列表 */
  responseSelectors?: string[];
  /** 是否支持跨工具 Prompt 自动填充（默认 true，无输入框工具如 Colab 设为 false） */
  supportsPromptDispatch?: boolean;
  /** 是否在工作台显示（默认 true） */
  enabled?: boolean;
  /** 是否为用户自定义添加的工具 */
  isCustom?: boolean;
  quotaRule: QuotaRule;
}

export interface RemoteRulesConfig {
  version: string;
  tools: Partial<Record<ToolId, Partial<ToolConfig>>>;
}

export interface QuotaState {
  text: string;
  updatedAt: number;
  status: 'ok' | 'unknown' | 'error';
  numericValue?: number;
  /** 余额由上次读数减去生成消耗推算而来，updatedAt 仍是最后一次真实读数的时间 */
  estimated?: boolean;
}

export type QuotaSyncState = 'synced' | 'unbound' | 'unidentified' | 'failed';

export interface QuotaSyncStatus {
  state: QuotaSyncState;
  lastAttemptAt: number;
  lastSuccessAt?: number;
  profileId?: string;
  message?: string;
}

export interface UsageStats {
  todayDate: string;
  todayCount: number;
  weekCount: number;
  dailyCounts: Record<string, number>;
}

export interface CreditHistoryEntry {
  timestamp: number;
  toolId: ToolId;
  before: number;
  after: number;
  delta: number;
}

export type TemplateMediaType = 'video' | 'music' | 'image' | 'text';

export type TemplateCategory =
  | 'storyboard'
  | 'continuity'
  | 'flow'
  | 'image-prompt'
  | 'image'
  | 'music-prompt'
  | 'music-direct'
  | 'audio'
  | 'research';

export type TemplateAspectRatio = '16:9' | '9:16' | '1:1' | '2.39:1';

export interface TemplateBrief {
  topic: string;
  style?: string;
  subject?: string;
  scene?: string;
  mood?: string;
  aspectRatio?: TemplateAspectRatio;
  shotCount?: number;
  avoid?: string;
}

export type TemplateBriefExtras = Omit<TemplateBrief, 'topic' | 'style'>;

export interface BriefPreset {
  id: string;
  name: string;
  brief: TemplateBrief;
  updatedAt: number;
}

export interface PromptQualityDimensions {
  length: boolean;
  cameraOrStructure: boolean;
  lightingOrStyle: boolean;
  subjectOrDetail: boolean;
  negativeOrConstraint: boolean;
}

export interface PromptQualityReport {
  score: number;
  level: 'high' | 'medium' | 'low';
  label: string;
  dimensions: PromptQualityDimensions;
  missingHints: string[];
}

export interface PromptTemplate {
  id: string;
  name: string;
  content: string;
  enContent?: string;
  targetToolId?: ToolId;
  mediaType?: TemplateMediaType;
  category?: TemplateCategory;
  description?: string;
  tags?: string[];
  outputLang?: 'zh' | 'en';
}

export interface StoryboardItem {
  id: string;
  text: string;
  /** 已发送到生成工具（或手动勾选） */
  done: boolean;
  /** 配乐提示词，只发往 Flow Music，不参与分镜衔接 */
  kind?: 'music';
  /** 高风险交互镜头自动批量抽卡倍率（1–3） */
  repeatCount?: 1 | 2 | 3;
  sentAt?: number;
  sentTool?: ToolId;
  /** 生成结果下载归集后关联上的素材文件名 */
  downloadedFile?: string;
  downloadedAt?: number;
}

export interface ArchiveFileEntry {
  project: string;
  filename: string;
  path: string;
  updatedAt: number;
  sizeBytes: number;
}

export interface ProjectMediaEntry {
  filename: string;
  kind: 'video' | 'audio' | 'image';
  path: string;
  sizeBytes: number;
  updatedAt: number;
  source: 'workspace' | 'downloads';
  isOutput?: boolean;
  durationSec?: number;
  width?: number;
  height?: number;
}

export interface StorageStatus {
  detectedMount: string | null;
  driveRunning: boolean;
  syncEnabled: boolean;
  moveDownloads: boolean;
  activeDir: string;
  ffmpegAvailable: boolean;
}

export interface ColabHandoffResult {
  filename: string;
  path: string;
  /** 旧版原生宿主不返回该字段 */
  driveReady?: boolean;
  localMediaDir?: string;
  localMediaCount?: number;
  /** 笔记本是否带上了本次提交的工作台合成设置；旧版原生宿主不返回 */
  planApplied?: boolean;
  /** 云盘已分配文件 ID 时的笔记本直达链接 */
  notebookUrl?: string;
  /** 导出时项目里已有的 Colab 成片 */
  outputs?: ColabOutput[];
}

export interface ColabOutput {
  filename: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface ColabStatusResult {
  driveReady: boolean;
  notebookUrl?: string;
  outputs: ColabOutput[];
}

/** 工作台当前的合成设置，随笔记本一起交给 Colab；项目里还没有视频时不传 */
export type ColabComposePlan = Pick<
  ComposeVideoPayload,
  | 'videoFilenames'
  | 'audioFilename'
  | 'voiceoverFilename'
  | 'crossfadeSec'
  | 'bgmVolume'
  | 'transition'
  | 'aspectRatio'
  | 'subtitleText'
  | 'clipTrims'
  | 'mutedVideos'
  | 'duckBgm'
>;

export interface ExportColabNotebookPayload {
  project?: string;
  plan?: ColabComposePlan;
  /** IANA 时区名，Colab 运行时默认是 UTC，成片文件名按这个时区生成 */
  timeZone?: string;
}

export type ComposeTransition =
  | 'fade'
  | 'fadeblack'
  | 'dissolve'
  | 'smoothleft'
  | 'zoomin'
  | 'slideleft'
  | 'wipeleft'
  | 'none';

export type ComposeAspectRatio = 'original' | '16:9' | '9:16' | '1:1';

export interface ComposeExportPreset {
  id: string;
  name: string;
  aspectRatio: ComposeAspectRatio;
  transition: ComposeTransition;
  crossfadeSec: number;
  bgmVolumePct: number;
  isCustom?: boolean;
}

export type ThemeMode = 'system' | 'dark' | 'light';

export type DirectPromptLang = 'zh' | 'en';

export type QueueTargetTool = 'flow' | 'flowmusic';

export interface ComposeProgressEvent {
  active: boolean;
  percent: number;
  elapsedSec: number;
  outTimeSec?: number;
  totalSec?: number;
  message: string;
  updatedAt: number;
}

export interface ProcessAudioPayload {
  project: string;
  filename: string;
  startSec?: number;
  endSec?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  format?: 'mp3' | 'wav';
}

export interface ReadMediaChunkPayload {
  project: string;
  filename: string;
  offsetBytes?: number;
  chunkBytes?: number;
}

export interface ReadMediaChunkResult {
  mimeType: string;
  base64: string;
  offsetBytes: number;
  chunkLength: number;
  totalBytes: number;
  done: boolean;
}

export interface ClipTrimRange {
  startSec?: number;
  endSec?: number;
}

export interface GenerateContactSheetPayload {
  project: string;
  filename: string;
  cols?: number;
  rows?: number;
  thumbWidth?: number;
}

export interface ContactSheetResult {
  project: string;
  filename: string;
  cols: number;
  rows: number;
  durationSec: number;
  width: number;
  height: number;
  frameTimestamps: number[];
  mimeType: string;
  base64: string;
  savedPath?: string;
}

export interface ComposeVideoPayload {
  project: string;
  videoFilenames: string[];
  voiceoverFilename?: string;
  audioFilename?: string;
  crossfadeSec?: number;
  bgmVolume?: number;
  transition?: ComposeTransition;
  aspectRatio?: ComposeAspectRatio;
  subtitleText?: string;
  clipTrims?: Record<string, ClipTrimRange>;
  mutedVideos?: string[];
  duckBgm?: boolean;
  streamProgress?: boolean;
}

export interface ComposeImageVideoPayload {
  project: string;
  imageFilenames: string[];
  voiceoverFilename?: string;
  audioFilename?: string;
  secondsPerImage?: number;
  crossfadeSec?: number;
  bgmVolume?: number;
  transition?: ComposeTransition;
  aspectRatio?: ComposeAspectRatio;
  subtitleText?: string;
  streamProgress?: boolean;
}

export interface MediaSyncEvent {
  /** 本次归集关联到的分镜，如「分镜 #2」 */
  linkedItem?: string;
  ok: boolean;
  project: string;
  filename: string;
  message: string;
  at: number;
}

export interface RecentDownloadCandidate {
  filename: string;
  kind: 'video' | 'audio' | 'image';
  path: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface RecentPromptEntry {
  id: string;
  text: string;
  targetToolId: ToolId;
  sentAt: number;
}

export interface ProfileQuotaSnapshot {
  profileId: string;
  updatedAt: number;
  quotas: Record<string, QuotaState>;
  usage?: Record<string, UsageStats>;
}

export interface CustomToolsState {
  hiddenIds?: ToolId[];
  order?: ToolId[];
  customTools?: ToolConfig[];
}

export type DispatchFailureCode =
  | 'LOGIN_REQUIRED'
  | 'NO_INPUT_ON_PAGE'
  | 'TAB_NOT_READY'
  | 'RATE_LIMITED'
  | 'QUEUE_FULL';

export type PageAlertKind = 'rate_limit' | 'queue_full' | 'policy_error' | 'login_required';

export interface PageAlertInfo {
  kind: PageAlertKind;
  text: string;
}

export interface PageHealthStatus {
  url: string;
  alert: PageAlertInfo | null;
  submitReady: boolean;
}

export interface BatchRunnerConfig {
  baseDelaySec: number;
  jitterSec: number;
  waitForDownload: boolean;
}

export type DoctorCheckStatus = 'ok' | 'warn' | 'error';

export interface DoctorCheckItem {
  id: string;
  label: string;
  status: DoctorCheckStatus;
  summary: string;
  fixHint?: string;
}

export interface DoctorSummary {
  okCount: number;
  warnCount: number;
  errorCount: number;
}

export interface DoctorReport {
  checkedAt: number;
  os: string;
  arch: string;
  nativeHostVersion: string;
  nativeHostPath: string;
  checks: DoctorCheckItem[];
  summary: DoctorSummary;
  recentLogs: string[];
  markdownReport: string;
}

export interface StoryboardInboxItem {
  text: string;
  kind?: 'music';
  repeatCount?: 1 | 2 | 3;
}

export interface StoryboardInboxBatch {
  id: string;
  project: string;
  mode: 'append' | 'replace';
  items: StoryboardInboxItem[];
  source?: string;
  createdAt: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  code?: DispatchFailureCode;
}

export interface NativeActionResult<T = unknown> extends ActionResult {
  data?: T;
}

export interface PageInputCandidateInfo {
  tag: string;
  role?: string;
  contentEditable?: string;
  placeholder?: string;
  ariaLabel?: string;
  visible: boolean;
  editable: boolean;
  score: number;
  inShadowDom?: boolean;
  inIframe?: boolean;
  reason?: string;
}

export interface PageCompatibilityReport {
  url: string;
  title: string;
  extensionVersion: string;
  matchedToolId: ToolId | null;
  matchedToolName: string | null;
  contentScriptAlive: boolean;
  promptInputSelector: string;
  bestInputSummary: string | null;
  submitButtonSummary: string | null;
  quotaSummary: string | null;
  diagnosis: string;
  candidates: PageInputCandidateInfo[];
  checkedAt: number;
}

export type ExtensionMessage =
  | { type: 'SWITCH_TOOL'; payload: { toolId: ToolId } }
  | { type: 'OPEN_ALL_TOOLS' }
  | { type: 'UPDATE_QUOTA'; payload: { toolId: ToolId; state: QuotaState } }
  | { type: 'INCREMENT_USAGE'; payload: { toolId: ToolId } }
  | { type: 'CONSUME_QUOTA'; payload: { toolId: ToolId; cost: number } }
  | { type: 'REFRESH_QUOTA'; payload: { toolId: ToolId } }
  | { type: 'REFRESH_ALL_QUOTAS' }
  | {
      type: 'OPEN_CHROME_URL';
      payload: { url: 'chrome://extensions/shortcuts' | 'chrome://downloads' | 'chrome://extensions' };
    }
  | { type: 'OPEN_TOOL_URL'; payload: { url: string; toolId?: ToolId; reload?: boolean } }
  | { type: 'SCRAPE_QUOTA_NOW' }
  | { type: 'GRAB_LATEST_RESPONSE' }
  | { type: 'GRAB_PAGE_SELECTION' }
  | { type: 'EXTRACT_LATEST_RESPONSE' }
  | { type: 'EXTRACT_SELECTION' }
  | { type: 'DIAGNOSE_ACTIVE_TAB' }
  | { type: 'INSPECT_PAGE_COMPAT' }
  | { type: 'CHECK_PAGE_HEALTH'; payload?: { targetToolId?: ToolId } }
  | { type: 'INSPECT_PAGE_HEALTH' }
  | { type: 'SYNC_RULES_NOW'; payload?: { url?: string } }
  | { type: 'DISPATCH_PROMPT'; payload: { targetToolId: ToolId; text: string; autoSubmit?: boolean } }
  | { type: 'FILL_PROMPT'; payload: { text: string; autoSubmit?: boolean; waitTimeoutMs?: number } }
  | { type: 'NATIVE_ARCHIVE'; payload: { project?: string; filename: string; content: string } }
  | { type: 'NATIVE_LIST_ARCHIVES'; payload?: { project?: string } }
  | { type: 'NATIVE_READ_ARCHIVE'; payload: { project?: string; filename: string } }
  | { type: 'NATIVE_DELETE_ARCHIVE'; payload: { project?: string; filename: string } }
  | { type: 'NATIVE_OPEN_ARCHIVE_DIR'; payload?: { project?: string } }
  | { type: 'NATIVE_GET_STORAGE_STATUS' }
  | { type: 'NATIVE_SET_STORAGE_SETTINGS'; payload: { syncEnabled: boolean; moveDownloads?: boolean } }
  | { type: 'NATIVE_LIST_PROJECT_MEDIA'; payload: { project: string } }
  | { type: 'NATIVE_COMPOSE_VIDEO'; payload: ComposeVideoPayload }
  | { type: 'NATIVE_COMPOSE_IMAGE_VIDEO'; payload: ComposeImageVideoPayload }
  | { type: 'NATIVE_CANCEL_COMPOSE' }
  | { type: 'NATIVE_READ_MEDIA_CHUNK'; payload: ReadMediaChunkPayload }
  | { type: 'NATIVE_PROCESS_AUDIO'; payload: ProcessAudioPayload }
  | { type: 'NATIVE_OPEN_ARCHIVE_FILE'; payload: { project?: string; filename: string } }
  | { type: 'NATIVE_REVEAL_ARCHIVE_FILE'; payload: { project?: string; filename: string } }
  | { type: 'NATIVE_DELETE_MEDIA'; payload: { project?: string; filename: string } }
  | { type: 'NATIVE_SCAN_RECENT_DOWNLOADS'; payload?: { project?: string } }
  | {
      type: 'NATIVE_IMPORT_DOWNLOAD';
      payload: { sourcePath: string; project: string; moveFile?: boolean };
    }
  | { type: 'NATIVE_EXPORT_COLAB_NOTEBOOK'; payload?: ExportColabNotebookPayload }
  | { type: 'NATIVE_BACKFILL_DRIVE'; payload?: { project?: string } }
  | { type: 'NATIVE_SAVE_COLAB_PLAN'; payload: { project: string; plan: ColabComposePlan } }
  | { type: 'NATIVE_GET_COLAB_STATUS'; payload: { project: string } }
  | { type: 'NATIVE_GENERATE_CONTACT_SHEET'; payload: GenerateContactSheetPayload }
  | { type: 'NATIVE_GET_DOCTOR_REPORT' }
  | { type: 'NATIVE_PULL_STORYBOARD_INBOX' };
