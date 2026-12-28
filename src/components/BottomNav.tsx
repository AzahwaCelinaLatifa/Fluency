import React from 'react';
import { AudioLines, BookOpen, Layers, Map, Mic } from 'lucide-react';
import { TabKey } from '../types';

interface BottomNavProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
}

const ITEMS: Array<{
  key: TabKey;
  label: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { key: 'path', label: 'Path', Icon: Map },
  { key: 'vocab', label: 'Vocab', Icon: Layers },
  { key: 'grammar', label: 'Grammar', Icon: BookOpen },
  { key: 'shadow', label: 'Shadow', Icon: AudioLines },
  { key: 'speak', label: 'Speak', Icon: Mic },
];

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, onSelectTab }) => {
  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E2E8F0] bg-[#FFFFFF] lg:hidden pb-safe"
    >
      <div className="grid grid-cols-5 h-16">
        {ITEMS.map(({ key, label, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectTab(key)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#0EA5E9] ${
                active ? 'text-[#0EA5E9]' : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-2.5 right-2.5 h-[3px] rounded-b bg-[#0EA5E9]"
                />
              )}
              <Icon className="h-[20px] w-[20px] stroke-[2.2]" aria-hidden="true" />
              <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
