// @vitest-environment happy-dom
import { createRef, type ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreativeBriefPanel } from './CreativeBriefPanel';

afterEach(cleanup);

function renderPanel(overrides: Partial<ComponentProps<typeof CreativeBriefPanel>> = {}) {
  const props: ComponentProps<typeof CreativeBriefPanel> = {
    draft: '',
    templateBrief: { topic: '' },
    briefPresets: [],
    activeDomainFilter: 'all',
    stylePresetMode: 'auto',
    topicInputRef: createRef<HTMLTextAreaElement>(),
    onStylePresetModeChange: vi.fn(),
    onUpdateTemplateBrief: vi.fn(),
    onResetBriefExtras: vi.fn(),
    onSaveBriefPreset: vi.fn(),
    onApplyBriefPreset: vi.fn(),
    onDeleteBriefPreset: vi.fn(),
    ...overrides
  };
  render(<CreativeBriefPanel {...props} />);
  return props;
}

describe('CreativeBriefPanel', () => {
  it('copies the draft into the topic', () => {
    const props = renderPanel({ draft: '  雨夜快递员  ' });
    fireEvent.click(screen.getByRole('button', { name: '将当前草稿填入创作简报主题' }));
    expect(props.onUpdateTemplateBrief).toHaveBeenCalledWith({ topic: '雨夜快递员' });
  });

  it('saves a named preset and ignores a blank name', () => {
    const props = renderPanel({ templateBrief: { topic: '主题' } });
    fireEvent.click(screen.getByRole('button', { name: '将当前创作简报存为命名方案' }));
    fireEvent.click(screen.getByRole('button', { name: '保存简报预设' }));
    expect(props.onSaveBriefPreset).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: '简报预设名称' }), {
      target: { value: ' 方案A ' }
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: '简报预设名称' }), { key: 'Enter' });
    expect(props.onSaveBriefPreset).toHaveBeenCalledWith('方案A');
    expect(screen.queryByRole('textbox', { name: '简报预设名称' })).toBeNull();
  });

  it('applies and deletes saved presets', () => {
    const props = renderPanel({
      briefPresets: [{ id: 'p1', name: '霓虹', brief: { topic: '霓虹' }, updatedAt: 1 }]
    });
    fireEvent.click(screen.getByRole('button', { name: '套用简报方案 霓虹' }));
    fireEvent.click(screen.getByRole('button', { name: '删除简报方案 霓虹' }));
    expect(props.onApplyBriefPreset).toHaveBeenCalledWith('p1');
    expect(props.onDeleteBriefPreset).toHaveBeenCalledWith('p1');
  });

  it('edits detail fields from the drawer', () => {
    const props = renderPanel({ templateBrief: { topic: '', subject: '摄影师' } });
    fireEvent.click(screen.getByRole('button', { name: /精准创作细化/ }));
    fireEvent.change(screen.getByRole('combobox', { name: '镜头数量' }), {
      target: { value: '' }
    });
    expect(props.onUpdateTemplateBrief).not.toHaveBeenCalledWith({ shotCount: 0 });
    fireEvent.click(screen.getByRole('button', { name: '重置细化参数' }));
    expect(props.onResetBriefExtras).toHaveBeenCalled();
  });
});
