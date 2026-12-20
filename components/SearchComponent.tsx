import React, { useState } from 'react';
import { Language, RuntimeModelConfig } from '../types.ts';
import { getUIText } from '../constants.ts';
import { BrandMark } from './BrandMark.tsx';
import { SearchIcon } from './icons.tsx';
import { AnalysisModeSplitButton } from './AnalysisModeSplitButton.tsx';

interface SearchComponentProps {
  onSearch: (query: string) => void | Promise<void>;
  language: Language;
  runtimeModelConfig: RuntimeModelConfig;
  onConfigApplied: (config: RuntimeModelConfig) => void;
  isAdmin?: boolean;
}

export const SearchComponent: React.FC<SearchComponentProps> = ({
  onSearch,
  language,
  runtimeModelConfig,
  onConfigApplied,
  isAdmin = false,
}) => {
  const [query, setQuery] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const uiText = getUIText(language);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    void Promise.resolve(onSearch(trimmed)).finally(() => setIsSubmitting(false));
  };

  return (
    <section className="w-full max-w-4xl mx-auto px-2 sm:px-4 py-8 fade-in">
      <BrandMark language={language} variant="hero" />

      <form onSubmit={handleSubmit} className="mt-8 sm:mt-10">
        <div className="flex flex-col sm:flex-row sm:items-stretch gap-3 sm:gap-2 sm:rounded-2xl ta-glass sm:p-2">
          <div className="relative flex-1 min-w-0">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <SearchIcon className="h-5 w-5 text-[#6E6E73]" />
            </div>
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-full pl-11 pr-4 py-3.5 text-base bg-white border border-slate-900/10 rounded-xl sm:rounded-xl sm:border-0 sm:bg-transparent text-[#1D1D1F] placeholder-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0066CC] sm:focus:ring-0"
              placeholder={uiText.searchPlaceholder}
              aria-label={uiText.searchPlaceholder}
            />
          </div>

          <AnalysisModeSplitButton
            language={language}
            runtimeModelConfig={runtimeModelConfig}
            onConfigApplied={onConfigApplied}
            isAdmin={isAdmin}
            submitLabel={uiText.searchButton}
            submittingLabel={uiText.startingSearch}
            isSubmitting={isSubmitting}
            canSubmit={Boolean(query.trim())}
          />
        </div>
      </form>
    </section>
  );
};
