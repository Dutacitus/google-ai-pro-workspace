import { defineConfig } from 'wxt';

function resolveVersionName(): string | undefined {
  const customStamp = process.env.BUILD_VERSION_STAMP?.trim();
  if (customStamp) {
    return `3.0.0 (${customStamp})`;
  }
  const reproducible =
    process.env.REPRODUCIBLE_BUILD === '1' || process.env.REPRODUCIBLE_BUILD === 'true';
  if (reproducible) {
    return undefined;
  }
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `3.0.0 (${stamp})`;
}

const resolvedVersionName = resolveVersionName();

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Google AI Pro Workspace',
    version: '3.0.0',
    ...(resolvedVersionName ? { version_name: resolvedVersionName } : {}),
    description: '统一聚合 Gemini、NotebookLM、Flow、Flow Music 与 AI Studio 的 Google AI Pro 全流程创作工作台',
    // 固定公钥，保证所有设备上扩展 ID 一致为 kbadebomkplhalnhfgolijmdfajopieo（便于 Native Messaging 绑定）
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuj42RLQ6ueqCNp9gcJ5Fo6XFKUFOSIQt4wOYSBxLcbAR9xBwg+DV2AN491klslsefLMnSQu1OqdpFCTstAVQeYXtN3FXOcsPVH6M3iK5vwUL4N1iwjErrqVfkyESKcbPnwQQLTn96oqzzByNPjaQBaFEk/BctVFl0dURhFx3GJn/6Z7pX2lIZvwHuw5lf8Aox1/Pr/qjGeNLaDganFzuGZGzDAAtdJkkNug1a7CL/8p4b0qLHf68IH2C3q08nfu4/fMWHUZdKr8oGdJsSSHa+/7sul30qAh7Kvt6LszsHnbHKgO02AHcOJnopdefIXroGFjqqSn7j+0Wjb9Y/m+s3wIDAQAB',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png'
    },
    permissions: [
      'sidePanel',
      'tabs',
      'storage',
      'alarms',
      'nativeMessaging',
      'contextMenus',
      'downloads',
      'scripting'
    ],
    host_permissions: [
      'https://gemini.google.com/*',
      'https://notebook.google.com/*',
      'https://notebooklm.google.com/*',
      'https://flow.google.com/*',
      'https://flow.google/*',
      'https://www.flowmusic.app/*',
      'https://flowmusic.app/*',
      'https://flowmusic.google/*',
      'https://flowmusic.google.com/*',
      'https://labs.google/*',
      'https://colab.research.google.com/*',
      'https://aistudio.google.com/*',
      'https://makersuite.google.com/*',
      'https://whisk.google/*'
    ],
    optional_host_permissions: ['https://*/*'],
    action: {
      default_title: '打开 Google AI Pro 工作台',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png'
      }
    },
    commands: {
      'switch-gemini': {
        suggested_key: { default: 'Alt+1' },
        description: '切换到 Gemini'
      },
      'switch-notebooklm': {
        suggested_key: { default: 'Alt+2' },
        description: '切换到 NotebookLM'
      },
      'switch-flow': {
        suggested_key: { default: 'Alt+3' },
        description: '切换到 Flow (图/视频)'
      },
      'switch-flowmusic': {
        suggested_key: { default: 'Alt+4' },
        description: '切换到 Flow Music'
      },
      'switch-colab': {
        description: '切换到 Colab (剪辑)'
      },
      'open-all-tools': {
        description: '一键补开全部已启用工具'
      }
    }
  }
});
