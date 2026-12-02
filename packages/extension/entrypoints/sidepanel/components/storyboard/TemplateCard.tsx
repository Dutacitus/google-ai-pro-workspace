import { memo, useState } from 'react';
import {
  PromptQualityReport,
  PromptTemplate,
  TemplateCategory,
  TemplateMediaType,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import {
  CATEGORY_OPTIONS,
  DOMAIN_DEFAULT_CATEGORY,
  OutputLangOption,
  resolveCategoryBadgeText
} from './constants';
import { TemplateFormFields } from './TemplateFormFields';

export interface RenderedTemplateItem {
  tpl: PromptTemplate;
  activeContent: string;
  isBilingual: boolean;
  resolvedMediaType: TemplateMediaType;
  resolvedLang: 'zh' | 'en';
  rendered: string;
  previewContent: string;
  needsTopicGuard: boolean;
  hasChineseOnEn: boolean;
  quality: PromptQualityReport;
}

interface TemplateCardProps {
  item: RenderedTemplateItem;
  dispatchableTools: ToolConfig[];
  isPinned: boolean;
  autoSubmitOnDispatch: boolean;
  isWorking: boolean;
  onTogglePinTemplate: (id: string) => void;
  onUpdateTemplate: (
    id: string,
    name: string,
    content: string,
    targetToolId?: ToolId,
    category?: TemplateCategory,
    description?: string,
    outputLang?: 'zh' | 'en',
    mediaType?: TemplateMediaType,
    enContent?: string
  ) => void;
  onDeleteTemplate: (id: string) => void;
  onTranslateBriefWithGemini?: (
    tpl: PromptTemplate,
    renderedText: string,
    autoSubmit?: boolean
  ) => void;
  onDispatchTextTo: (
    toolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => void;
  onApplyTemplateToDraft: (renderedText: string) => void;
  onCopyTemplateText: (renderedText: string) => void;
  onWarnToast: (message: string) => void;
  onFocusTopicInput: () => void;
}

export const TemplateCard = memo(function TemplateCard({
  item,
  dispatchableTools,
  isPinned,
  autoSubmitOnDispatch,
  isWorking,
  onTogglePinTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onTranslateBriefWithGemini,
  onDispatchTextTo,
  onApplyTemplateToDraft,
  onCopyTemplateText,
  onWarnToast,
  onFocusTopicInput
}: TemplateCardProps) {
  const {
    tpl,
    activeContent,
    isBilingual,
    resolvedMediaType,
    resolvedLang,
    rendered,
    previewContent,
    needsTopicGuard,
    hasChineseOnEn,
    quality
  } = item;

  const [isEditing, setIsEditing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [editName, setEditName] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTargetToolId, setEditTargetToolId] = useState<ToolId>('gemini');
  const [editMediaType, setEditMediaType] = useState<TemplateMediaType>('video');
  const [editCategory, setEditCategory] = useState<TemplateCategory>('storyboard');
  const [editDescription, setEditDescription] = useState('');
  const [editOutputLang, setEditOutputLang] = useState<OutputLangOption>('auto');

  const targetTool =
    dispatchableTools.find((t) => t.id === tpl.targetToolId) ?? dispatchableTools[0] ?? null;
  const isLongContent = previewContent.length > 130 || previewContent.includes('\n');
  const categoryBadgeText = resolveCategoryBadgeText(tpl, resolvedMediaType);
  const qualityTitle =
    quality.missingHints.length > 0
      ? `提示词信息密度 ${quality.score}/100（${quality.label}）· 建议：${quality.missingHints.join('、')}`
      : `提示词信息密度 ${quality.score}/100（${quality.label} · 要素完整）`;

  const startEdit = () => {
    setEditName(tpl.name);
    setEditContent(activeContent);
    setEditTargetToolId(tpl.targetToolId || 'gemini');
    setEditMediaType(resolvedMediaType);
    setEditCategory(tpl.category ?? DOMAIN_DEFAULT_CATEGORY[resolvedMediaType]);
    setEditDescription(tpl.description ?? '');
    setEditOutputLang(tpl.outputLang ?? 'auto');
    setIsEditing(true);
  };

  const handleEditMediaTypeChange = (nextMediaType: TemplateMediaType) => {
    setEditMediaType(nextMediaType);
    const matchesDomain = CATEGORY_OPTIONS.some(
      (opt) => opt.value === editCategory && opt.mediaType === nextMediaType
    );
    if (!matchesDomain) {
      setEditCategory(DOMAIN_DEFAULT_CATEGORY[nextMediaType]);
    }
  };

  const handleSaveEdit = () => {
    if (!editName.trim() || !editContent.trim()) return;
    const editingEnVariant = isBilingual && resolvedLang === 'en';
    const nextContent = editingEnVariant ? tpl.content : editContent.trim();
    const nextEnContent = editingEnVariant ? editContent.trim() : tpl.enContent;
    onUpdateTemplate(
      tpl.id,
      editName.trim(),
      nextContent,
      editTargetToolId,
      editCategory,
      editDescription.trim() || undefined,
      editOutputLang === 'auto' ? undefined : editOutputLang,
      editMediaType,
      nextEnContent
    );
    setIsEditing(false);
  };

  return (
    <div className="sp-card" style={{ marginBottom: 7 }}>
      {isEditing ? (
        <div>
          <TemplateFormFields
            name={editName}
            content={editContent}
            targetToolId={editTargetToolId}
            mediaType={editMediaType}
            category={editCategory}
            description={editDescription}
            outputLang={editOutputLang}
            dispatchableTools={dispatchableTools}
            rows={4}
            onNameChange={setEditName}
            onContentChange={setEditContent}
            onTargetToolIdChange={setEditTargetToolId}
            onMediaTypeChange={handleEditMediaTypeChange}
            onCategoryChange={setEditCategory}
            onDescriptionChange={setEditDescription}
            onOutputLangChange={setEditOutputLang}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
            <button
              type="button"
              className="sp-btn sp-btn-ghost"
              onClick={() => setIsEditing(false)}
            >
              取消
            </button>
            <button type="button" className="sp-btn sp-btn-solid" onClick={handleSaveEdit}>
              保存
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="tpl-card-head">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                minWidth: 0,
                flex: 1
              }}
            >
              <button
                type="button"
                aria-pressed={isPinned}
                aria-label={
                  isPinned
                    ? `取消收藏置顶模板 ${tpl.name}`
                    : `收藏并置顶模板 ${tpl.name}`
                }
                className={`tpl-pin-btn${isPinned ? ' is-pinned' : ''}`}
                onClick={() => onTogglePinTemplate(tpl.id)}
                title={isPinned ? '取消收藏置顶' : '收藏并置顶此模板'}
              >
                {isPinned ? '★' : '☆'}
              </button>
              {categoryBadgeText && (
                <span className={`tpl-cat-badge is-${resolvedMediaType}`}>
                  {categoryBadgeText}
                </span>
              )}
              {resolvedLang === 'en' && (
                <span className="tpl-lang-badge" title="预设参数将自动转为纯正英文直发">
                  EN
                </span>
              )}
              <span className={`tpl-quality-badge is-${quality.level}`} title={qualityTitle}>
                {quality.label} {quality.score}
              </span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
                title={tpl.name}
              >
                {tpl.name}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                aria-label={`编辑模板 ${tpl.name}`}
                onClick={startEdit}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                改
              </button>
              {!tpl.id.startsWith('tpl-') && (
                <button
                  type="button"
                  aria-label={`删除自定义模板 ${tpl.name}`}
                  onClick={() => onDeleteTemplate(tpl.id)}
                  className="sp-btn sp-btn-danger sp-btn-icon"
                >
                  删
                </button>
              )}
            </div>
          </div>
          {tpl.description && <div className="tpl-desc">{tpl.description}</div>}
          {hasChineseOnEn && (
            <div className="tpl-lang-warn">
              <span>
                ⚠️ 当前主题/主体/场景含中文字符：直发 {targetTool?.name ?? 'Flow'} 建议改用英文关键词，或先用 Gemini 自动译为纯英文提示词。
              </span>
              {onTranslateBriefWithGemini && (
                <div className="tpl-lang-warn-actions">
                  <button
                    type="button"
                    disabled={isWorking}
                    aria-label="用 Gemini 将当前中文构想润色翻译为英文"
                    className="sp-btn sp-btn-solid sp-btn-icon"
                    onClick={(e) =>
                      onTranslateBriefWithGemini(
                        tpl,
                        rendered,
                        e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                      )
                    }
                  >
                    ✨ 用 Gemini 译为英文
                  </button>
                </div>
              )}
            </div>
          )}
          <div
            className={`tpl-preview-body${
              !isExpanded && isLongContent ? ' tpl-preview-clamped' : ''
            }`}
          >
            {previewContent}
          </div>
          {isLongContent && (
            <button
              type="button"
              aria-expanded={isExpanded}
              className="tpl-expand-btn"
              onClick={() => setIsExpanded((v) => !v)}
            >
              {isExpanded ? '收起' : '展开全文'}
            </button>
          )}
          <div className="tpl-card-actions">
            {targetTool && (
              <button
                type="button"
                disabled={isWorking}
                aria-label={`直发模板 ${tpl.name} 到 ${targetTool.name}`}
                onClick={(e) => {
                  if (needsTopicGuard) {
                    onWarnToast('请先在上方「创作简报 → 主题」填写内容后再直发');
                    onFocusTopicInput();
                    return;
                  }
                  onDispatchTextTo(targetTool.id, rendered, {
                    autoSubmit: e.shiftKey
                      ? !autoSubmitOnDispatch
                      : autoSubmitOnDispatch
                  });
                }}
                className="sp-btn sp-btn-primary"
              >
                直发 {targetTool.name}
              </button>
            )}
            <button
              type="button"
              aria-label={`将模板 ${tpl.name} 填入工作台草稿`}
              onClick={() => onApplyTemplateToDraft(rendered)}
              className="sp-btn"
            >
              填草稿
            </button>
            <button
              type="button"
              aria-label={`复制模板 ${tpl.name} 渲染结果`}
              onClick={() => onCopyTemplateText(rendered)}
              className="sp-btn sp-btn-ghost"
              title="复制渲染后的完整提示词"
            >
              复制
            </button>
          </div>
        </>
      )}
    </div>
  );
});
