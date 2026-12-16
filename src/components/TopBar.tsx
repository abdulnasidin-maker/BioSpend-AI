import { Menu, MessageSquareText } from 'lucide-react';
import type { PageId } from '../types/finance';

interface TopBarProps {
  activePage: PageId;
  hasDemoData: boolean;
  currency: string;
  emailVerified?: boolean;
  emailDeliveryConfigured?: boolean;
  onOpenMobileMenu: () => void;
  onNavigate: (page: PageId) => void;
}

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Dashboard',
  assistant: 'AI Money Assistant',
  voice: 'Voice Assistant',
  receipts: 'Receipt Intelligence',
  behaviour: 'Financial Behaviour Analysis',
  simulator: 'Future Me Simulator',
  transactions: 'Transaction History',
  banks: 'Bank Account Connections',
  verification: 'Identity & Verification Center',
  settings: 'Settings & Security',
};

export function TopBar({
  activePage,
  hasDemoData,
  currency,
  emailVerified,
  emailDeliveryConfigured,
  onOpenMobileMenu,
  onNavigate,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 -ml-2 rounded-lg text-slate-700 hover:bg-slate-100 min-h-[40px] min-w-[40px] flex items-center justify-center"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>
        <h1 className="font-display font-semibold text-base sm:text-lg text-[#0A0F1E] truncate whitespace-nowrap">
          {PAGE_TITLES[activePage]}
        </h1>
      </div>

      <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
        <span className="font-mono font-medium text-[#0A0F1E]">{currency}</span>
        <span aria-hidden="true">·</span>
        <span>{hasDemoData ? 'Sample dataset active' : 'Live user ledger'}</span>
        {emailVerified === false && emailDeliveryConfigured && (
          <>
            <span aria-hidden="true">·</span>
            <button
              onClick={() => onNavigate('verification')}
              className="text-amber-700 hover:underline font-medium"
            >
              Verify email
            </button>
          </>
        )}
        <span aria-hidden="true">·</span>
        <button
          onClick={() => onNavigate('settings')}
          className="text-slate-700 hover:text-[#0A0F1E] underline underline-offset-4 transition-colors"
        >
          Settings
        </button>
      </div>

      <div className="shrink-0">
        <button
          onClick={() => onNavigate(activePage === 'assistant' ? 'receipts' : 'assistant')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0A0F1E] text-white text-xs font-medium hover:bg-[#111936] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <MessageSquareText className="w-3.5 h-3.5 text-[#BEF264]" />
          <span>{activePage === 'assistant' ? 'Scan Receipt' : 'Ask BioSpend'}</span>
        </button>
      </div>
    </header>
  );
}
