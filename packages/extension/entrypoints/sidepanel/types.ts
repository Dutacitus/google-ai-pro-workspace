export type TabKey = 'workspace' | 'storyboard' | 'archives' | 'settings';

export type ChromeInternalUrl =
  | 'chrome://extensions/shortcuts'
  | 'chrome://downloads'
  | 'chrome://extensions';

export function isTabKey(value: unknown): value is TabKey {
  return (
    value === 'workspace' || value === 'storyboard' || value === 'archives' || value === 'settings'
  );
}
