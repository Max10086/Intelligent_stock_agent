import React from 'react';
import type { Language } from '../types.ts';
import { getUIText } from '../constants.ts';

type BrandMarkVariant = 'hero' | 'header' | 'login';

interface BrandMarkProps {
  language: Language;
  variant: BrandMarkVariant;
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ language, variant, className = '' }) => {
  const ui = getUIText(language);

  if (variant === 'hero') {
    return (
      <div className={`text-center ${className}`}>
        <h1 className="text-3xl font-bold text-[#1D1D1F] sm:text-4xl tracking-tight">
          {ui.brandName}
        </h1>
        <p className="mt-2.5 text-base sm:text-lg text-[#6E6E73] leading-relaxed">
          <span className="font-semibold text-[#0066CC]">{ui.productSubtitle}</span>
          <span className="mx-2 text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>{ui.searchSubtitle}</span>
        </p>
      </div>
    );
  }

  if (variant === 'login') {
    return (
      <div className={`text-center ${className}`}>
        <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
          {ui.brandName}
        </h1>
        <p className="mt-2 text-lg font-medium text-blue-300">
          {ui.productSubtitle}
        </p>
      </div>
    );
  }

  return (
    <div className={`leading-tight ${className}`}>
      <span className="block text-base sm:text-lg font-bold text-[#1D1D1F] tracking-tight">
        {ui.brandName}
      </span>
      <span className="hidden md:block text-[11px] text-[#6E6E73] font-medium">
        {ui.productSubtitle}
      </span>
    </div>
  );
};
