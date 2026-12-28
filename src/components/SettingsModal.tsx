import React, { useEffect, useState } from 'react';
import { Check, Download, RotateCcw, Share2, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { UserProgress } from '../types';
import { GRAMMAR_MODULES } from '../data/grammarModules';

interface SettingsModalProps {
  open: boolean;
  progress: UserProgress;
  totalWords: number;
  apiConfigured: boolean | null;
  onClose: () => void;
  onToggleDemoMode: (enabled: boolean) => void;
  onResetProgress: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  progress,
  totalWords,
  apiConfigured,
  onClose,
  onToggleDemoMode,
  onResetProgress,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmingReset(false);
      setShowIOSGuide(false);
    }
  }, [open]);

  if (!open) return null;

  const masteredCount = progress.masteredWordIds.length;
  const completedQuizzes = Object.keys(progress.grammarQuizScores).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E293B]/45 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
          <h2 id="settings-title" className="font-display text-xl font-extrabold text-[#1E293B]">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] text-[#64748B] hover:text-[#1E293B] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <section className="py-5 border-b border-[#E2E8F0]">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-3">
              <div className="font-display text-lg font-extrabold text-[#22C55E] tabular-nums">
                {masteredCount}/{totalWords.toLocaleString()}
              </div>
              <div className="text-xs font-semibold text-[#64748B] mt-0.5">Words</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-3">
              <div className="font-display text-lg font-extrabold text-[#0EA5E9] tabular-nums">
                {completedQuizzes}/{GRAMMAR_MODULES.length}
              </div>
              <div className="text-xs font-semibold text-[#64748B] mt-0.5">Tenses</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-3">
              <div className="font-display text-lg font-extrabold text-[#D97706] tabular-nums">
                {progress.streak}d
              </div>
              <div className="text-xs font-semibold text-[#64748B] mt-0.5">Streak</div>
            </div>
          </div>
        </section>

        <section className="py-5 border-b border-[#E2E8F0]">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-sm font-bold text-[#1E293B]">Feedback Mode</h3>
            <span className="text-xs font-bold text-[#64748B]">
              {progress.demoMode ? 'Offline demo' : apiConfigured === false ? 'Key missing' : 'Gemini live'}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#FAF9F6] border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => onToggleDemoMode(false)}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition cursor-pointer ${
                !progress.demoMode
                  ? 'bg-[#0EA5E9] text-white border-b-[2px] border-[#0284C7]'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              Live API
            </button>
            <button
              type="button"
              onClick={() => onToggleDemoMode(true)}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition cursor-pointer ${
                progress.demoMode
                  ? 'bg-[#22C55E] text-white border-b-[2px] border-[#16A34A]'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              Demo Mode
            </button>
          </div>
        </section>

        {/* Install App (PWA) */}
        {!isInstalled && (
          <section className="py-5 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-bold text-[#1E293B]">Install App</h3>
            {isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="mt-3 w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[#0EA5E9] border-b-[3px] border-[#0284C7] text-sm font-bold text-white active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Install Fluency
              </button>
            ) : isIOS ? (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] text-sm font-bold text-[#1E293B] cursor-pointer"
                >
                  <Share2 className="h-4 w-4 text-[#0EA5E9]" aria-hidden="true" />
                  How to Install on iOS
                </button>
                {showIOSGuide && (
                  <p className="mt-2 rounded-xl bg-[#FAF9F6] border border-[#E2E8F0] p-3 text-xs text-[#64748B] leading-relaxed">
                    Tap the Share button in Safari, scroll down, and select Add to Home Screen.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#64748B]">
                Open your browser menu and choose Install App or Add to Home Screen.
              </p>
            )}
          </section>
        )}

        {isInstalled && (
          <section className="py-4 border-b border-[#E2E8F0] flex items-center gap-2 text-xs font-bold text-[#16A34A]">
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>Installed on this device</span>
          </section>
        )}

        {/* Reset Progress */}
        <section className="pt-5">
          {!confirmingReset ? (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FFFFFF] text-sm font-bold text-[#EF4444] hover:border-[#FCA5A5] active:border-b-2 active:translate-y-0.5 transition cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset All Progress
            </button>
          ) : (
            <div className="rounded-xl border-2 border-[#FCA5A5] bg-[#FEF2F2] p-4">
              <p className="text-xs font-bold text-[#1E293B]">
                This will clear all mastered words, quiz scores, streak, and XP stored on this device.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="min-h-[40px] rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-bold text-[#1E293B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetProgress();
                    setConfirmingReset(false);
                    onClose();
                  }}
                  className="min-h-[40px] rounded-lg bg-[#EF4444] border-b-[2px] border-[#DC2626] text-xs font-bold text-white cursor-pointer"
                >
                  Confirm Reset
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
