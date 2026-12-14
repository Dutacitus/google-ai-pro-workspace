// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (cmd: string, args?: unknown) => invokeMock(cmd, args)
}));

import App from './App';

function createDashboardPayload() {
  return {
    profiles: [
      {
        id: 'default',
        name: '主账号工作区',
        created_at: 1700000000,
        running: false,
        running_state: 'stopped' as const,
        data_dir: '/tmp/chrome-default',
        extension_installed: true,
        multi_downloads_allowed: true,
        snapshot: {
          profileId: 'default',
          updatedAt: 1700000100,
          quotas: { flow: { text: '1,200 积分', status: 'ok' } }
        }
      }
    ],
    settings: {
      extension_id: 'kbadebomkplhalnhfgolijmdfajopieo',
      open_all_on_launch: false
    },
    native_host_registered: true,
    chrome_installed: true,
    ffmpeg_available: true,
    drive_status: {
      detected_mount: null,
      drive_running: false,
      sync_enabled: false,
      move_downloads: false,
      active_dir: '/tmp/archives'
    }
  };
}

afterEach(() => {
  cleanup();
  invokeMock.mockReset();
  vi.useRealTimers();
  delete document.documentElement.dataset.theme;
  localStorage.clear();
});

describe('Desktop Launcher App', () => {
  it('loads dashboard initially and uses lightweight get_runtime_status for focus & 8s polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_dashboard_state') {
        return createDashboardPayload();
      }
      if (cmd === 'get_runtime_status') {
        return {
          profiles: [
            {
              id: 'default',
              running: true,
              running_state: 'running',
              snapshot: {
                profileId: 'default',
                updatedAt: 1700000200,
                quotas: { flow: { text: '1,150 积分', status: 'ok' } }
              }
            }
          ],
          drive_running: false
        };
      }
      return '';
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('主账号工作区')).toBeTruthy();
    });
    expect(invokeMock).toHaveBeenCalledWith('get_dashboard_state', { forceEnvRefresh: true });
    expect(screen.getByText('Flow: 1,200 积分')).toBeTruthy();

    // Advance 8s interval -> should invoke get_runtime_status, NOT get_dashboard_state
    await vi.advanceTimersByTimeAsync(8000);

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('get_runtime_status', undefined);
    });
    expect(screen.getByText('Flow: 1,150 积分')).toBeTruthy();
    expect(
      invokeMock.mock.calls.filter(([cmd]) => cmd === 'get_dashboard_state')
    ).toHaveLength(1);

    // Trigger window focus -> also calls get_runtime_status
    fireEvent.focus(window);
    await waitFor(() => {
      expect(
        invokeMock.mock.calls.filter(([cmd]) => cmd === 'get_runtime_status').length
      ).toBeGreaterThanOrEqual(2);
    });
  });

  it('re-checks dashboard state on focus when a profile has extension version mismatch', async () => {
    const mismatchPayload = createDashboardPayload();
    mismatchPayload.profiles[0] = {
      ...mismatchPayload.profiles[0],
      extension_installed: true,
      loaded_extension_version: '3.0.0 (old)',
      extension_version_mismatch: true
    } as typeof mismatchPayload.profiles[0] & {
      loaded_extension_version: string;
      extension_version_mismatch: boolean;
    };
    const fixedPayload = createDashboardPayload();

    let callCount = 0;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_dashboard_state') {
        callCount += 1;
        return callCount === 1 ? mismatchPayload : fixedPayload;
      }
      return '';
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('⚠ 扩展版本不一致')).toBeTruthy();
    });

    fireEvent.focus(window);
    await waitFor(() => {
      expect(screen.queryByText('⚠ 扩展版本不一致')).toBeNull();
    });
    expect(
      invokeMock.mock.calls.filter(([cmd]) => cmd === 'get_dashboard_state')
    ).toHaveLength(2);
  });

  it('cycles theme mode between system, light, and dark and persists dataset.theme', async () => {
    invokeMock.mockResolvedValue(createDashboardPayload());

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '切换界面主题' })).toBeTruthy();
    });

    const themeBtn = screen.getByRole('button', { name: '切换界面主题' });
    expect(document.documentElement.dataset.theme).toBeUndefined();

    fireEvent.click(themeBtn);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('gaw-theme-mode')).toBe('light');

    fireEvent.click(themeBtn);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('gaw-theme-mode')).toBe('dark');

    fireEvent.click(themeBtn);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem('gaw-theme-mode')).toBe('system');
  });

  it('runs workspace doctor and copies sanitized report, and loads MCP config in advanced panel', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });

    const doctorPayload = {
      checkedAt: 1700000500,
      os: 'macos',
      arch: 'aarch64',
      nativeHostVersion: '3.0.0',
      nativeHostPath: '/Users/~/bin/native_host',
      checks: [
        {
          id: 'chrome_browser',
          label: 'Google Chrome 浏览器',
          status: 'ok',
          summary: '已安装 Google Chrome'
        }
      ],
      summary: { okCount: 1, warnCount: 0, errorCount: 0 },
      recentLogs: ['info: clean log'],
      markdownReport: '# Clean Doctor Report'
    };

    const mcpPayload = {
      command: '/Applications/Google AI Workspace.app/Contents/MacOS/native_host',
      args: ['--mcp'],
      binaryExists: true,
      jsonSnippet: '{"mcpServers":{"google-ai-workspace":{"args":["--mcp"]}}}',
      note: 'stdio MCP config'
    };

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_dashboard_state') return createDashboardPayload();
      if (cmd === 'run_workspace_doctor') return doctorPayload;
      if (cmd === 'get_mcp_config_snippet') return mcpPayload;
      return '';
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('主账号工作区')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /体检/ }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('run_workspace_doctor', undefined);
      expect(screen.getByText('Google Chrome 浏览器')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '复制脱敏报告' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('# Clean Doctor Report');
    });

    fireEvent.click(screen.getByRole('button', { name: /首次配置 \/ 高级/ }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('get_mcp_config_snippet', undefined);
      expect(screen.getByText('复制 MCP 配置')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '复制 MCP 配置' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(mcpPayload.jsonSnippet);
    });
  });
});
