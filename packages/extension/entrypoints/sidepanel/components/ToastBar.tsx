import type { ToastAction } from '../hooks/useToast';

interface ToastBarProps {
  toast: string;
  isError: boolean;
  action: ToastAction | null;
  onDismiss: () => void;
}

export function ToastBar({ toast, isError, action, onDismiss }: ToastBarProps) {
  if (!toast) return null;
  return (
    <div className={`toast-bar${isError ? ' is-error' : ''}`} role={isError ? 'alert' : 'status'}>
      <span>{toast}</span>
      {action && (
        <button
          type="button"
          className="sp-btn sp-btn-primary sp-btn-icon"
          onClick={() => {
            onDismiss();
            action.onClick();
          }}
        >
          {action.label}
        </button>
      )}
      {isError && (
        <button
          type="button"
          aria-label="关闭提示"
          className="sp-btn sp-btn-ghost sp-btn-icon"
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </div>
  );
}
