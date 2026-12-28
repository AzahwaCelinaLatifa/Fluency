import React from 'react';
import { Flame, Settings } from 'lucide-react';
import { CEFRLevel, TabKey } from '../types';

interface TopBarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  streak: number;
  cefrLevel: CEFRLevel;
  onOpenSettings: () => void;
}

const DESKTOP_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'path', label: 'Path' },
  { key: 'vocab', label: 'Vocab' },
  { key: 'grammar', label: 'Grammar' },
  { key: 'shadow', label: 'Shadow' },
  { key: 'speak', label: 'Speak' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  streak,
  cefrLevel,
  onOpenSettings,
}) => {
  return (
    <header className="sticky top-0 z-30 h-14 bg-[#FFFFFF] border-b border-[#E2E8F0]">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 lg:gap-8 lg:px-6">
        <button
          type="button"
          onClick={() => onSelectTab('path')}
          className="font-display text-lg font-extrabold tracking-tight text-[#1E293B] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0EA5E9] rounded"
        >
          Fluency
        </button>

        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-6">
          {DESKTOP_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                className={`relative h-14 px-1 text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0EA5E9] ${
                  active ? 'text-[#0EA5E9]' : 'text-[#64748B] hover:text-[#1E293B]'
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#0EA5E9] rounded-t"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Zone: Strictly Streak, CEFR Badge, Settings */}
        <div className="flex items-center gap-3 shrink-0">
          <div
            className="flex items-center gap-1 text-sm font-extrabold text-[#D97706] tabular-nums"
            title={`${streak}-day streak`}
            aria-label={`${streak}-day streak`}
          >
            <Flame className="h-4 w-4 text-[#F59E0B] stroke-[2.3]" aria-hidden="true" />
            <span>{streak}</span>
          </div>

          <span
            className="inline-flex items-center justify-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-xs font-extrabold text-[#0284C7] tracking-tight whitespace-nowrap"
            aria-label={`Current CEFR level ${cefrLevel}`}
          >
            {cefrLevel}
          </span>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] text-[#1E293B] hover:border-[#CBD5E1] active:translate-y-0.5 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0EA5E9]"
          >
            <Settings className="h-[17px] w-[17px] stroke-[2.1]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
};
