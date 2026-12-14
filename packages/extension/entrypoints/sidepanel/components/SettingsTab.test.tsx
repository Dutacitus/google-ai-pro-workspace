// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS } from '@workspace/shared';
import { SettingsTab } from './SettingsTab';

afterEach(() => {
  cleanup();
});

function createDefaultProps(
  overrides: Partial<ComponentProps<typeof SettingsTab>> = {}
): ComponentProps<typeof SettingsTab> {
  return {
    allTools: DEFAULT_TOOLS,
    extensionVersion: '3.0.0',
    compatReport: null,
    lowCreditThreshold: 200,
    autoOrganizeDownloads: true,
    autoSubmitOnDispatch: false,
    floatingDockEnabled: true,
    themeMode: 'system',
    directPromptLang: 'zh',
    remoteUrl: '',
    storageStatus: null,
    isWorking: false,
    onThresholdChange: vi.fn(),
    onAutoOrganizeChange: vi.fn(),
    onAutoSubmitChange: vi.fn(),
    onFloatingDockChange: vi.fn(),
    onThemeModeChange: vi.fn(),
    onDirectPromptLangChange: vi.fn(),
    onToggleToolVisibility: vi.fn(),
    onMoveTool: vi.fn(),
    onAddCustomTool: vi.fn(),
    onDeleteCustomTool: vi.fn(),
    onRemoteUrlChange: vi.fn(),
    onSyncRules: vi.fn(),
    onUpdateStorageSettings: vi.fn(),
    onRefreshStorageStatus: vi.fn(),
    onOpenChromeUrl: vi.fn(),
    onDiagnoseActiveTab: vi.fn(),
    onReloadExtension: vi.fn(),
    onCopyCompatReport: vi.fn(),
    onExportBackup: vi.fn(),
    onImportBackup: vi.fn(),
    ...overrides
  };
}

describe('SettingsTab UI flows', () => {
  it('switches theme mode, direct prompt language, and exports backup', () => {
    const onThemeModeChange = vi.fn();
    const onDirectPromptLangChange = vi.fn();
    const onExportBackup = vi.fn();
    render(
      <SettingsTab
        {...createDefaultProps({ onThemeModeChange, onDirectPromptLangChange, onExportBackup })}
      />
    );

    const lightRadio = screen.getByRole('radio', { name: '浅色' });
    fireEvent.click(lightRadio);
    expect(onThemeModeChange).toHaveBeenCalledWith('light');

    const enLangRadio = screen.getByRole('radio', { name: 'EN 纯英文' });
    fireEvent.click(enLangRadio);
    expect(onDirectPromptLangChange).toHaveBeenCalledWith('en');

    fireEvent.click(screen.getByRole('button', { name: '导出配置 JSON' }));
    expect(onExportBackup).toHaveBeenCalledTimes(1);
  });

  it('toggles tool visibility and triggers move actions', () => {
    const onToggleToolVisibility = vi.fn();
    const onMoveTool = vi.fn();
    render(<SettingsTab {...createDefaultProps({ onToggleToolVisibility, onMoveTool })} />);

    fireEvent.click(screen.getByRole('button', { name: '下移工具 Gemini' }));
    expect(onMoveTool).toHaveBeenCalledWith('gemini', 1);

    const checkbox = screen.getByLabelText('Gemini');
    fireEvent.click(checkbox);
    expect(onToggleToolVisibility).toHaveBeenCalledWith('gemini');
  });
});

describe('SettingsTab imported rules confirmation', () => {
  it('only applies an imported rules URL after explicit confirmation', () => {
    const onConfirmImportedRulesUrl = vi.fn();
    const onDismissImportedRulesUrl = vi.fn();
    render(
      <SettingsTab
        {...createDefaultProps({
          pendingImportedRulesUrl: 'https://rules.example/r.json',
          onConfirmImportedRulesUrl,
          onDismissImportedRulesUrl
        })}
      />
    );
    expect(screen.getByRole('alert').textContent).toContain('https://rules.example/r.json');
    expect(onConfirmImportedRulesUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '信任并启用' }));
    fireEvent.click(screen.getByRole('button', { name: '忽略' }));
    expect(onConfirmImportedRulesUrl).toHaveBeenCalledTimes(1);
    expect(onDismissImportedRulesUrl).toHaveBeenCalledTimes(1);
  });

  it('triggers full doctor check and copies sanitized doctor bundle', () => {
    const onRunFullDoctor = vi.fn();
    const onCopySanitizedDoctorPack = vi.fn();
    render(
      <SettingsTab
        {...createDefaultProps({
          onRunFullDoctor,
          onCopySanitizedDoctorPack,
          nativeDoctorReport: {
            checkedAt: 1700000000,
            os: 'macos',
            arch: 'aarch64',
            nativeHostVersion: '3.0.0',
            nativeHostPath: '/Users/~/native_host',
            checks: [
              {
                id: 'ffmpeg',
                label: 'FFmpeg 本机视频引擎',
                status: 'ok',
                summary: 'ffmpeg version 7.0'
              }
            ],
            summary: { okCount: 1, warnCount: 0, errorCount: 0 },
            recentLogs: ['info: sanitized'],
            markdownReport: '# Clean'
          }
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /全链路体检/ }));
    expect(onRunFullDoctor).toHaveBeenCalledTimes(1);

    expect(screen.getByText('FFmpeg 本机视频引擎', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '复制脱敏诊断包' }));
    expect(onCopySanitizedDoctorPack).toHaveBeenCalledTimes(1);
  });
});
