import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  BookOpen,
  ClipboardCheck,
  Home,
  MessageSquare,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { UserProfile } from '../types/lms';
import { AccountModalSection } from './AccountProfileAdminModal';

export type ActiveTab =
  | 'beranda'
  | 'kelas'
  | 'penilaian'
  | 'forum'
  | 'sertifikat'
  | 'admin';

interface TopBarProps {
  appName: string;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  user: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  pendingApprovalCount?: number;
  authLoading: boolean;
  onSignIn: () => void;
  onOpenCreateCourse: () => void;
  onOpenAccountModal: (section?: AccountModalSection) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  appName,
  activeTab,
  onSelectTab,
  user,
  userProfile,
  isAdmin,
  pendingApprovalCount = 0,
  authLoading,
  onSignIn,
  onOpenCreateCourse,
  onOpenAccountModal,
}) => {
  const [avatarFailed, setAvatarFailed] = useState(false);

  const effectiveName =
    userProfile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Pengguna';
  const effectivePhoto = userProfile?.photoURL ?? user?.photoURL ?? '';

  useEffect(() => {
    setAvatarFailed(false);
  }, [effectivePhoto]);

  const navItems: {
    id: ActiveTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }[] = [
    { id: 'beranda', label: 'Beranda', mobileLabel: 'Beranda', icon: Home },
    { id: 'kelas', label: 'Kelas Daring', mobileLabel: 'Kelas', icon: BookOpen },
    {
      id: 'penilaian',
      label: 'Penilaian',
      mobileLabel: 'Nilai',
      icon: ClipboardCheck,
    },
    {
      id: 'forum',
      label: 'Forum Diskusi',
      mobileLabel: 'Forum',
      icon: MessageSquare,
    },
    {
      id: 'sertifikat',
      label: 'Sertifikat',
      mobileLabel: 'Sertifikat',
      icon: Award,
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 print:hidden">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 h-14 md:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-element Dynamic Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('beranda')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 max-w-[165px] sm:max-w-[240px] truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded py-1"
          >
            {appName}
          </button>

          {/* Zone 2: Concise single-line desktop navigation links */}
          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                    isActive
                      ? 'border-[#1D4ED8] text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Actions & Account/Admin Trigger */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {user ? (
              <>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => onSelectTab('admin')}
                    title="Konsol Admin & Laporan"
                    className={`min-h-[40px] md:min-h-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeTab === 'admin'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                    }`}
                  >
                    <SlidersHorizontal
                      className={`w-3.5 h-3.5 ${
                        activeTab === 'admin' ? 'text-white' : 'text-[#1D4ED8]'
                      }`}
                    />
                    <span>Admin</span>
                    {pendingApprovalCount > 0 && (
                      <span className="font-mono text-[11px] font-bold text-amber-500 tabular-nums">
                        ({pendingApprovalCount})
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenCreateCourse}
                  className="min-h-[40px] md:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8]"
                >
                  <Plus className="w-4 h-4 md:hidden" />
                  <span>Buat Kelas</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenAccountModal('profile')}
                  title={`Profil ${effectiveName}`}
                  aria-label={`Buka profil ${effectiveName}`}
                  className="min-h-[44px] min-w-[44px] sm:min-w-0 sm:px-2.5 sm:py-1.5 flex items-center justify-center gap-2 rounded-full sm:rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
                >
                  {effectivePhoto && !avatarFailed ? (
                    <img
                      src={effectivePhoto}
                      alt={effectiveName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-7 h-7 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span className="w-7 h-7 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                      {effectiveName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden lg:inline text-xs font-medium text-slate-700 max-w-[110px] truncate">
                    {effectiveName}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignIn}
                className="min-h-[40px] md:min-h-0 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8]"
              >
                {authLoading ? (
                  'Memuat...'
                ) : (
                  <>
                    <span className="sm:hidden">Masuk</span>
                    <span className="hidden sm:inline">Masuk dengan Google</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_-8px_rgba(15,23,42,0.1)] print:hidden"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] ${
                  isActive
                    ? 'text-[#1D4ED8]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b bg-[#1D4ED8]"
                  />
                )}
                <Icon
                  className="w-5 h-5 shrink-0"
                  strokeWidth={isActive ? 2.25 : 1.75}
                />
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    isActive ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
