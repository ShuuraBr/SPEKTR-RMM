'use client';
import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title?: string;
  message: string;
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open, title = 'Confirmar ação', message, danger = true,
  confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', onConfirm, onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onCancel}>
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${danger ? 'bg-red-500/10' : 'bg-amber-500/10'}`}>
            <AlertTriangle size={18} className={danger ? 'text-red-400' : 'text-amber-400'} />
          </div>
          <h3 className="text-white font-semibold text-sm">{title}</h3>
        </div>
        <p className="text-sm text-gray-400">{message}</p>
        <div className="flex gap-2 justify-end pt-1">
          <button onClick={onCancel}
            className="px-3 py-1.5 text-xs text-gray-400 border border-gray-700 rounded-lg hover:bg-gray-800 transition-colors">
            {cancelLabel}
          </button>
          <button onClick={onConfirm}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-colors ${
              danger
                ? 'bg-red-500/20 text-red-400 border border-red-500/30 hover:bg-red-500/30'
                : 'bg-amber-500 text-gray-950 hover:bg-amber-400'
            }`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
