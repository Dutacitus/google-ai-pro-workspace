import { useRef } from 'react';
import {
  TemplateCategory,
  TemplateMediaType,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import {
  CATEGORY_OPTIONS,
  DOMAIN_OPTIONS,
  OutputLangOption,
  PLACEHOLDER_SNIPPETS
} from './constants';

interface TemplateFormFieldsProps {
  name: string;
  content: string;
  targetToolId: ToolId;
  mediaType: TemplateMediaType;
  category: TemplateCategory;
  description: string;
  outputLang: OutputLangOption;
  dispatchableTools: ToolConfig[];
  rows?: number;
  onNameChange: (val: string) => void;
  onContentChange: (val: string) => void;
  onTargetToolIdChange: (val: ToolId) => void;
  onMediaTypeChange: (val: TemplateMediaType) => void;
  onCategoryChange: (val: TemplateCategory) => void;
  onDescriptionChange: (val: string) => void;
  onOutputLangChange: (val: OutputLangOption) => void;
}

export function TemplateFormFields({
  name,
  content,
  targetToolId,
  mediaType,
  category,
  description,
  outputLang,
  dispatchableTools,
  rows = 3,
  onNameChange,
  onContentChange,
  onTargetToolIdChange,
  onMediaTypeChange,
  onCategoryChange,
  onDescriptionChange,
  onOutputLangChange
}: TemplateFormFieldsProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const domainCategories = CATEGORY_OPTIONS.filter((opt) => opt.mediaType === mediaType);
  const categoryOptionsForDomain = domainCategories.some((opt) => opt.value === category)
    ? domainCategories
    : CATEGORY_OPTIONS;

  const insertPlaceholder = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      onContentChange(content ? `${content}${snippet}` : snippet);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    const next = `${content.slice(0, start)}${snippet}${content.slice(end)}`;
    onContentChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + snippet.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <input
          className="sp-input"
          aria-label="模板名称"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="模板名称"
          style={{ flex: 1, minWidth: 0, fontSize: 11, background: 'var(--bg)' }}
        />
        <select
          className="sp-select"
          aria-label="目标 AI 工具"
          value={targetToolId}
          onChange={(e) => onTargetToolIdChange(e.target.value as ToolId)}
          style={{ width: 96, flexShrink: 0, fontSize: 11, background: 'var(--bg)' }}
        >
          {dispatchableTools.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        <select
          className="sp-select"
          aria-label="所属领域"
          value={mediaType}
          onChange={(e) => onMediaTypeChange(e.target.value as TemplateMediaType)}
          style={{ width: 88, fontSize: 11, background: 'var(--bg)' }}
        >
          {DOMAIN_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className="sp-select"
          aria-label="模板分类"
          value={category}
          onChange={(e) => onCategoryChange(e.target.value as TemplateCategory)}
          style={{ width: 108, fontSize: 11, background: 'var(--bg)' }}
        >
          {categoryOptionsForDomain.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className="sp-select"
          aria-label="模板输出语言"
          value={outputLang}
          onChange={(e) => onOutputLangChange(e.target.value as OutputLangOption)}
          style={{ width: 84, fontSize: 11, background: 'var(--bg)' }}
          title="模板输出语言（影响预设词的翻译方式）"
        >
          <option value="auto">随设置(默认中)</option>
          <option value="zh">中文脚本文</option>
          <option value="en">EN 纯英文</option>
        </select>
        <input
          className="sp-input"
          aria-label="模板用途说明"
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder="一句话说明（可选）"
          style={{ flex: 1, minWidth: 120, fontSize: 11, background: 'var(--bg)' }}
        />
      </div>
      <div className="placeholder-chip-row">
        {PLACEHOLDER_SNIPPETS.map((item) => (
          <button
            key={item.label}
            type="button"
            className="placeholder-chip"
            aria-label={`插入占位符 ${item.snippet}`}
            onClick={() => insertPlaceholder(item.snippet)}
            title={`插入 ${item.snippet}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        className="sp-textarea"
        aria-label="模板正文"
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        placeholder="模板正文（点击上方按钮可一键插入 {{主题}} / 条件块等占位符）"
        rows={rows}
        style={{ marginBottom: 6, fontSize: 11, background: 'var(--bg)' }}
      />
    </>
  );
}
