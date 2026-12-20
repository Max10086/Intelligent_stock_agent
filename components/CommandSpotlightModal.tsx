import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Language } from '../types.ts';
import type { ThirteenFWatchlistItem } from '../types/thirteenF.ts';

interface CommandSpotlightModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  watchlist: ThirteenFWatchlistItem[];
  onSelectInstitution: (cik: string) => void;
  onLookupTicker: (ticker: string) => void;
  onRunAiResearch: (query: string) => void;
}

export const CommandSpotlightModal: React.FC<CommandSpotlightModalProps> = ({
  isOpen,
  onClose,
  language,
  watchlist,
  onSelectInstitution,
  onLookupTicker,
  onRunAiResearch,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const trimmed = query.trim();
  const normalizedTicker = trimmed.toUpperCase().replace(/[^A-Z0-9.-]/g, '');

  const matchedInstitutions = useMemo(() => {
    if (!trimmed) return watchlist.slice(0, 5);
    const lower = trimmed.toLowerCase();
    return watchlist
      .filter(
        item =>
          item.name.toLowerCase().includes(lower) ||
          item.cik.toLowerCase().includes(lower)
      )
      .slice(0, 5);
  }, [trimmed, watchlist]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/25 backdrop-blur-sm px-4 pt-20"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={language === 'cn' ? '全局速搜' : 'Quick Search'}
        className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-900/10 overflow-hidden fade-in"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-900/10">
          <svg className="w-4 h-4 text-[#6E6E73] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && trimmed) {
                event.preventDefault();
                if (event.metaKey || event.ctrlKey) {
                  onRunAiResearch(trimmed);
                } else if (matchedInstitutions.length > 0 && !/^[A-Za-z]{1,5}$/.test(trimmed)) {
                  onSelectInstitution(matchedInstitutions[0]!.cik);
                } else {
                  onLookupTicker(normalizedTicker || trimmed);
                }
                onClose();
              }
            }}
            placeholder={
              language === 'cn'
                ? '输入股票代码（如 UBER / NVDA）或机构名称（如 Duquesne）...'
                : 'Search ticker (e.g. UBER, NVDA) or institution (e.g. Duquesne)...'
            }
            className="flex-1 bg-transparent text-sm text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
          />
          <kbd className="px-2 py-0.5 rounded-md bg-[#F5F5F7] text-[11px] font-mono text-[#6E6E73]">
            ESC
          </kbd>
        </div>

        <div className="p-2 max-h-[60vh] overflow-y-auto space-y-2">
          {trimmed && (
            <div className="space-y-1">
              <div className="px-3 pt-1 text-[11px] font-medium text-[#86868B]">
                {language === 'cn' ? '直达操作' : 'Direct Actions'}
              </div>
              <button
                type="button"
                onClick={() => {
                  onLookupTicker(normalizedTicker || trimmed);
                  onClose();
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-sm hover:bg-[#EBF3FF] transition-colors"
              >
                <span className="font-medium text-[#1D1D1F]">
                  {language === 'cn'
                    ? `分析「${normalizedTicker || trimmed}」谁在持有及机构成本`
                    : `Lookup institutional holders & cost for ${normalizedTicker || trimmed}`}
                </span>
                <span className="text-xs text-[#0066CC] font-medium">↵</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onRunAiResearch(trimmed);
                  onClose();
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-sm hover:bg-black/[0.04] transition-colors"
              >
                <span className="text-[#1D1D1F]">
                  {language === 'cn'
                    ? `对「${trimmed}」发起 AI 个股深度研报`
                    : `Run AI deep research on ${trimmed}`}
                </span>
                <span className="text-xs text-[#6E6E73] font-mono">⌘↵</span>
              </button>
            </div>
          )}

          {matchedInstitutions.length > 0 && (
            <div className="space-y-1">
              <div className="px-3 pt-1 text-[11px] font-medium text-[#86868B]">
                {language === 'cn' ? '关注机构' : 'Tracked Institutions'}
              </div>
              {matchedInstitutions.map(item => (
                <button
                  key={item.cik}
                  type="button"
                  onClick={() => {
                    onSelectInstitution(item.cik);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-sm hover:bg-black/[0.04] transition-colors"
                >
                  <span className="font-medium text-[#1D1D1F]">{item.name}</span>
                  <span className="text-xs font-mono text-[#86868B] tabular-nums">
                    CIK {item.cik}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
