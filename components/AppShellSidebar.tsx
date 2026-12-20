import React, { useEffect, useRef, useState } from 'react';
import type { Language } from '../types.ts';
import type { SubscriptionSummary } from '../types/auth.ts';

export type PrimarySection = 'signals' | 'insights' | 'institution' | 'ticker' | 'watchpool' | 'ai';

interface AppShellSidebarProps {
  activeSection: PrimarySection;
  onSelectSection: (section: PrimarySection) => void;
  language: Language;
  onLanguageChange: (lang: Language) => void;
  watchpoolCount: number;
  watchpoolAlertCount: number;
  hasActiveBatchJob?: boolean;
  onToggleHistory: () => void;
  userEmail?: string | null;
  isPaidMember?: boolean;
  showUpgradeButton?: boolean;
  onUpgrade?: () => void;
  onFeedback?: () => void;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  onSignOut?: () => void;
  subscription?: SubscriptionSummary | null;
}

export const AppShellSidebar: React.FC<AppShellSidebarProps> = ({
  activeSection,
  onSelectSection,
  language,
  onLanguageChange,
  watchpoolCount,
  watchpoolAlertCount,
  hasActiveBatchJob = false,
  onToggleHistory,
  userEmail,
  isPaidMember = false,
  showUpgradeButton = false,
  onUpgrade,
  onFeedback,
  isAdmin = false,
  onOpenAdmin,
  onSignOut,
}) => {
  const [accountOpen, setAccountOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [accountOpen]);

  const navItems: Array<{
    id: PrimarySection;
    labelCn: string;
    labelEn: string;
    badge?: number;
    alertDot?: boolean;
    activeDot?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: 'signals',
      labelCn: '信号',
      labelEn: 'Signals',
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12h4l3-9 5 18 3-9h5" />
        </svg>
      ),
    },
    {
      id: 'insights',
      labelCn: '洞见',
      labelEn: 'Insights',
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          <path d="M8 7h8M8 11h6" />
        </svg>
      ),
    },
    {
      id: 'institution',
      labelCn: '机构',
      labelEn: 'Funds',
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21h18" />
          <path d="M5 21V7l7-4 7 4v14" />
          <path d="M9 10h.01M15 10h.01M9 14h.01M15 14h.01" />
        </svg>
      ),
    },
    {
      id: 'ticker',
      labelCn: '分析',
      labelEn: 'Analyze',
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      ),
    },
    {
      id: 'watchpool',
      labelCn: '观察池',
      labelEn: 'Watch',
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      ),
    },
    {
      id: 'ai',
      labelCn: 'AI投研',
      labelEn: 'Research',
      activeDot: hasActiveBatchJob,
      icon: (
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 3 1.8 5.6L19.5 10.5l-5.7 1.8L12 18l-1.8-5.7-5.7-1.8 5.7-1.9z" />
        </svg>
      ),
    },
  ];

  const userInitial = userEmail ? userEmail.slice(0, 1).toUpperCase() : 'T';

  return (
    <>
      {/* Desktop 64px frosted left icon rail */}
      <aside
        aria-label={language === 'cn' ? '主导航' : 'Primary navigation'}
        className="hidden md:flex fixed left-3 top-3 bottom-3 z-30 w-16 flex-col items-center justify-between rounded-2xl ta-glass py-3 px-1.5"
      >
        <div className="flex flex-col items-center gap-1.5 w-full">
          <button
            type="button"
            onClick={() => onSelectSection('signals')}
            title="Trade Alpha"
            className="w-10 h-10 rounded-xl bg-[#1D1D1F] text-white font-semibold text-sm tracking-tight flex items-center justify-center hover:bg-[#0066CC] transition-colors"
          >
            TA
          </button>

          <div className="w-8 h-px bg-slate-900/10 my-1.5" />

          {navItems.map(item => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full py-2 px-1 rounded-xl flex flex-col items-center gap-1 text-[11px] font-medium transition-all ${
                  active
                    ? 'bg-[#EBF3FF] text-[#0066CC]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.04]'
                }`}
              >
                {item.badge != null && (
                  <span
                    className={`absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] leading-4 text-center font-semibold tabular-nums ${
                      item.alertDot
                        ? 'bg-[#D93025] text-white'
                        : 'bg-[#0066CC] text-white'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
                {item.activeDot && (
                  <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-[#0066CC]" />
                )}
                {item.icon}
                <span className="leading-none">{language === 'cn' ? item.labelCn : item.labelEn}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2 w-full" ref={menuRef}>
          <button
            type="button"
            onClick={onToggleHistory}
            title={language === 'cn' ? '分析历史记录' : 'Analysis history'}
            aria-label={language === 'cn' ? '分析历史记录' : 'Analysis history'}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.04] transition-colors"
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => onLanguageChange(language === 'cn' ? 'en' : 'cn')}
            title={language === 'cn' ? '切换至 English' : 'Switch to 中文'}
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#6E6E73] bg-black/[0.04] hover:text-[#1D1D1F] hover:bg-black/[0.08] transition-colors"
          >
            {language === 'cn' ? 'EN' : '中'}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountOpen(prev => !prev)}
              aria-expanded={accountOpen}
              aria-label={language === 'cn' ? '账号与设置' : 'Account & settings'}
              className="w-9 h-9 rounded-full bg-slate-900/10 text-[#1D1D1F] font-semibold text-xs flex items-center justify-center hover:bg-slate-900/15 transition-colors"
            >
              {userInitial}
            </button>

            {accountOpen && (
              <div className="absolute left-14 bottom-0 w-60 rounded-2xl ta-glass p-2 shadow-xl border border-slate-900/10 z-50">
                {userEmail && (
                  <div className="px-3 py-2 border-b border-slate-900/10">
                    <div className="text-xs font-medium text-[#1D1D1F] truncate">{userEmail}</div>
                    <div className="text-[11px] text-[#6E6E73] mt-0.5">
                      {isPaidMember
                        ? language === 'cn'
                          ? 'Pro 专业会员'
                          : 'Pro Member'
                        : language === 'cn'
                          ? '标准账户'
                          : 'Standard Plan'}
                    </div>
                  </div>
                )}
                <div className="py-1 space-y-0.5">
                  {showUpgradeButton && onUpgrade && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onUpgrade();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#0066CC] hover:bg-[#EBF3FF] transition-colors"
                    >
                      {language === 'cn' ? '升级 Pro 会员' : 'Upgrade to Pro'}
                    </button>
                  )}
                  {isAdmin && onOpenAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onOpenAdmin();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-[#B45309] hover:bg-[#FEF4E6] transition-colors"
                    >
                      {language === 'cn' ? '管理员控制台' : 'Admin Dashboard'}
                    </button>
                  )}
                  {onFeedback && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onFeedback();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-[#1D1D1F] hover:bg-black/[0.04] transition-colors"
                    >
                      {language === 'cn' ? '意见反馈' : 'Send Feedback'}
                    </button>
                  )}
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onSignOut();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-[#D93025] hover:bg-[#FDECEB] transition-colors"
                    >
                      {language === 'cn' ? '退出登录' : 'Sign Out'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile bottom frosted tab bar */}
      <nav
        aria-label={language === 'cn' ? '底部导航' : 'Bottom navigation'}
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 ta-glass border-t border-slate-900/10 px-2 py-1.5 flex items-center justify-around"
      >
        {navItems.map(item => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-medium ${
                active ? 'text-[#0066CC] bg-[#EBF3FF]' : 'text-[#6E6E73]'
              }`}
            >
              {item.badge != null && (
                <span className="absolute -top-0.5 right-1 min-w-[14px] h-3.5 px-1 rounded-full bg-[#0066CC] text-white text-[9px] leading-[14px] text-center font-semibold">
                  {item.badge}
                </span>
              )}
              {item.icon}
              <span>{language === 'cn' ? item.labelCn : item.labelEn}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
