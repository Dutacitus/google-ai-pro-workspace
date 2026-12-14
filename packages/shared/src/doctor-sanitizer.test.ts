import { describe, expect, it } from 'vitest';
import {
  formatCombinedDoctorMarkdown,
  sanitizeDiagnosticText,
  sanitizeDiagnosticValue
} from './doctor-sanitizer';
import type { DoctorReport, PageCompatibilityReport } from './types';

describe('doctor-sanitizer', () => {
  it('redacts usernames in macOS/Linux/Windows home paths, cookies, tokens, and emails', () => {
    const raw = [
      'Mac path: /Users/demo/Library/Application Support/ai.workspace.launcher/logs',
      'Linux path: /home/alice/.config/google-chrome/Default',
      'Win path: C:\\Users\\Bob\\AppData\\Local\\Google\\Chrome\\User Data',
      'Authorization: Bearer ya29.a0ARrdaM_secret_oauth_token_12345',
      'Cookie: SID=abc123def; SAPISID=xyz987; __Secure-1PSID=verysecret',
      'Query: https://example.com/callback?token=mysecret&api_key=AIzaSyDummySecretKey1234567890',
      'Account: user.name+work@example.com'
    ].join('\n');

    const cleaned = sanitizeDiagnosticText(raw);
    expect(cleaned).not.toContain('demo');
    expect(cleaned).not.toContain('alice');
    expect(cleaned).not.toContain('Bob');
    expect(cleaned).toContain('/Users/~/Library/Application');
    expect(cleaned).toContain('/home/~/.config');
    expect(cleaned).toContain('C:\\Users\\~\\AppData');
    expect(cleaned).not.toContain('ya29.a0ARrdaM');
    expect(cleaned).not.toContain('abc123def');
    expect(cleaned).not.toContain('mysecret');
    expect(cleaned).not.toContain('AIzaSyDummySecretKey');
    expect(cleaned).not.toContain('user.name+work');
    expect(cleaned).toContain('***@example.com');
  });

  it('recursively sanitizes nested objects and combines doctor markdown safely', () => {
    const nativeDoctor: DoctorReport = sanitizeDiagnosticValue({
      checkedAt: 1700000000,
      os: 'macos',
      arch: 'aarch64',
      nativeHostVersion: '3.0.0',
      nativeHostPath: '/Users/demo/Applications/native_host',
      checks: [
        {
          id: 'ffmpeg',
          label: 'FFmpeg',
          status: 'ok',
          summary: 'ffmpeg 7.1 at /Users/demo/bin/ffmpeg'
        }
      ],
      summary: { okCount: 1, warnCount: 0, errorCount: 0 },
      recentLogs: ['[100][INFO] token=secret_abc for alice@gmail.com'],
      markdownReport: ''
    });

    const compat: PageCompatibilityReport = {
      url: 'https://flow.google.com/project/p1?access_token=xyz123',
      title: 'Flow',
      extensionVersion: '3.0.0',
      matchedToolId: 'flow',
      matchedToolName: 'Flow',
      contentScriptAlive: true,
      promptInputSelector: 'textarea',
      bestInputSummary: 'textarea[placeholder="Prompt"]',
      submitButtonSummary: 'button[aria-label="Submit"]',
      quotaSummary: '1200 credits',
      diagnosis: '就绪',
      candidates: [],
      checkedAt: 1700000000
    };

    const md = formatCombinedDoctorMarkdown({
      extensionVersion: '3.0.0',
      activeProject: '短片A',
      enabledToolsCount: 6,
      compatReport: compat,
      nativeDoctor
    });

    expect(md).not.toContain('demo');
    expect(md).not.toContain('secret_abc');
    expect(md).not.toContain('alice@');
    expect(md).not.toContain('xyz123');
    expect(md).toContain('[OK] **FFmpeg**');
    expect(md).toContain('access_token=[REDACTED]');
  });
});
