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
});
