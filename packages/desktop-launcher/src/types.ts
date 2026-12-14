export interface QuotaSnapshotEntry {
  text?: string;
  status?: string;
}

export interface UsageSnapshotEntry {
  todayCount?: number;
  weekCount?: number;
}

export interface ProfileQuotaSnapshot {
  profileId: string;
  updatedAt: number;
  quotas?: Record<string, QuotaSnapshotEntry>;
  usage?: Record<string, UsageSnapshotEntry>;
}

export interface ProfileDashboardItem {
  id: string;
  name: string;
  created_at: number;
  running: boolean;
  running_state: 'running' | 'stopped' | 'unknown';
  data_dir: string;
  extension_installed: boolean;
  loaded_extension_path?: string | null;
  loaded_extension_version?: string | null;
  extension_version_mismatch?: boolean;
  multi_downloads_allowed: boolean;
  snapshot?: ProfileQuotaSnapshot | null;
}

export interface AppSettings {
  extension_id: string;
  google_drive_sync_enabled?: boolean;
  google_drive_root?: string | null;
  move_downloads_to_workspace?: boolean;
  open_all_on_launch?: boolean;
}

export interface GoogleDriveStatus {
  detected_mount: string | null;
  drive_running: boolean;
  sync_enabled: boolean;
  move_downloads: boolean;
  active_dir: string;
}

export interface DashboardState {
  profiles: ProfileDashboardItem[];
  settings: AppSettings;
  native_host_registered: boolean;
  chrome_installed: boolean;
  ffmpeg_available: boolean;
  extension_dir?: string | null;
  expected_extension_version?: string | null;
  drive_status: GoogleDriveStatus;
}

export interface ProfileRuntimeItem {
  id: string;
  running: boolean;
  running_state: 'running' | 'stopped' | 'unknown';
  snapshot?: ProfileQuotaSnapshot | null;
}

export interface RuntimeStatus {
  profiles: ProfileRuntimeItem[];
  drive_running: boolean;
}

export type ThemeMode = 'system' | 'dark' | 'light';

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

export interface McpConfigSnippet {
  command: string;
  args: string[];
  binaryExists: boolean;
  jsonSnippet: string;
  note: string;
}

export const TOOL_LABELS: Record<string, string> = {
  gemini: 'Gemini',
  notebooklm: 'NotebookLM',
  flow: 'Flow',
  flowmusic: 'Flow Music',
  aistudio: 'AI Studio',
  whisk: 'Whisk',
  colab: 'Colab'
};

export const QUICK_LAUNCH_TOOLS: Array<{ key: string; label: string; isAll?: boolean }> = [
  { key: 'gemini', label: 'Gemini' },
  { key: 'notebooklm', label: 'NotebookLM' },
  { key: 'flow', label: 'Flow' },
  { key: 'flowmusic', label: 'Music' },
  { key: 'aistudio', label: 'AI Studio' },
  { key: 'colab', label: 'Colab' },
  { key: 'all', label: '全开', isAll: true }
];
