import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  HelpCircle,
  Info,
  Loader2,
  X,
} from 'lucide-react';

export type DialogType = 'success' | 'error' | 'warning' | 'info' | 'confirm' | 'destructive' | 'loading';

export interface AppDialogProps {
  visible: boolean;
  type?: DialogType;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  isProcessing?: boolean;
}

export function AppDialog({
  visible,
  type = 'info',
  title,
  message,
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  isProcessing = false,
}: AppDialogProps) {
  if (!visible) return null;

  const isConfirmType = type === 'confirm' || type === 'destructive';
  const isLoadingType = type === 'loading';

  const getIcon = () => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-6 h-6 text-emerald-500" />;
      case 'error':
        return <AlertCircle className="w-6 h-6 text-rose-500" />;
      case 'warning':
        return <AlertTriangle className="w-6 h-6 text-amber-500" />;
      case 'destructive':
        return <Trash2 className="w-6 h-6 text-rose-500" />;
      case 'loading':
        return <Loader2 className="w-6 h-6 text-orange-500 animate-spin" />;
      case 'confirm':
        return <HelpCircle className="w-6 h-6 text-orange-500" />;
      case 'info':
      default:
        return <Info className="w-6 h-6 text-blue-500" />;
    }
  };

  const handleDismiss = () => {
    if (isProcessing || isLoadingType) return;
    if (onCancel) onCancel();
    else if (onConfirm) onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={handleDismiss}
    >
      <div
        className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 flex-shrink-0">
            {getIcon()}
          </div>
          <div className="flex-1 min-w-0 pt-0.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 whitespace-pre-line leading-relaxed">
              {message}
            </p>
          </div>
          {!isLoadingType && (
            <button
              onClick={handleDismiss}
              disabled={isProcessing}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          {isConfirmType && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={isProcessing}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition disabled:opacity-50"
            >
              {cancelLabel}
            </button>
          )}

          {!isLoadingType && (
            <button
              type="button"
              onClick={onConfirm || onCancel}
              disabled={isProcessing}
              className={`px-4 py-2 text-xs font-bold text-white rounded-xl transition flex items-center gap-1.5 disabled:opacity-50 shadow-sm ${
                type === 'destructive'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : type === 'warning'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-orange-600 hover:bg-orange-700'
              }`}
            >
              {isProcessing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{confirmLabel}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

