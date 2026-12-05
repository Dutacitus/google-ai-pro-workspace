import { describe, expect, it } from 'vitest';
import { cleanResponseText } from './page-context';

describe('cleanResponseText', () => {
  it('drops the thinking toggle and icon ligatures from grabbed replies', () => {
    expect(cleanResponseText('Thoughts\nexpand_more\n\n1. 第一镜\ncontent_copy\n2. 第二镜')).toBe(
      '1. 第一镜\n2. 第二镜'
    );
    expect(cleanResponseText('Thoughts on lighting: keep it warm')).toBe(
      'Thoughts on lighting: keep it warm'
    );
  });
});
