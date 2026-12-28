import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md flex items-center justify-center gap-2 rounded-xl border-b-[3px] border-[#D97706] bg-[#F59E0B] px-4 py-2.5 text-sm font-bold text-[#1E293B]"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Offline mode. Flashcards and grammar quizzes still work.</span>
    </div>
  );
};
