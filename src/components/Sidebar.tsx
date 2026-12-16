import {
  Activity,
  ArrowLeftRight,
  Building2,
  Compass,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Mic,
  ScanLine,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PageId, UserProfile } from '../types/finance';

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  profile: UserProfile;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Money Assistant', icon: MessageSquareText },
  { id: 'voice', label: 'Voice Assistant', icon: Mic },
  { id: 'receipts', label: 'Receipt Intelligence', icon: ScanLine },
  { id: 'behaviour', label: 'Behaviour Analysis', icon: Activity },
  { id: 'simulator', label: 'Future Me Simulator', icon: Compass },
  { id: 'transactions', label: 'Transaction History', icon: ArrowLeftRight },
  { id: 'banks', label: 'Bank Accounts', icon: Building2 },
  { id: 'verification', label: 'Identity & Verification', icon: ShieldCheck },
  { id: 'settings', label: 'Settings & Security', icon: Settings },
];

export function Sidebar({
  activePage,
  onNavigate,
  profile,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: SidebarProps) {
  const handleSelect = (id: PageId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#0A0F1E] text-slate-200 select-none">
      {/* Brand header */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-white/10 shrink-0">
        <button
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BEF264] rounded-lg"
        >
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-[#BEF264] text-[#0A0F1E] shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.3">
              <path
                d="M19 4C11 4 6 9 6 17C14 17 19 12 19 4Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M5 19C8 15 11.5 12.5 15.5 9.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="min-w-0">
            <span className="block font-display font-bold text-base tracking-tight text-white whitespace-nowrap leading-none">
              BioSpend AI
            </span>
            <span className="block text-[10px] text-slate-400 mt-1 truncate">
              Financial Intelligence
            </span>
          </div>
        </button>
        <button
          onClick={onCloseMobile}
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BEF264] ${
                isActive
                  ? 'bg-[#111936] text-[#BEF264]'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#BEF264]' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Footer profile summary + Logout */}
      <div className="p-4 border-t border-white/10 shrink-0 flex items-center gap-2">
        <button
          onClick={() => handleSelect('settings')}
          className="flex-1 min-w-0 flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 transition-colors text-left"
        >
          <img
            src={profile.avatarUrl}
            alt={profile.name}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-lg object-cover bg-slate-800 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white truncate">{profile.name}</p>
            <p className="text-xs text-slate-400 truncate">
              {profile.currency} · Settings
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="p-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 bg-[#0A0F1E]">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0A0F1E]/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[82vw] h-full shadow-2xl z-10">{navContent}</div>
        </div>
      )}
    </>
  );
}
