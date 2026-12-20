import React from 'react';
import type { Language } from '../types.ts';
import type { UserProfile } from '../types/auth.ts';
import { getUIText } from '../constants.ts';
import { PayPalSubscribeButton } from './PayPalSubscribeButton.tsx';

interface SubscriptionModalProps {
  isOpen: boolean;
  language: Language;
  user: UserProfile | null;
  onClose: () => void;
  onActivated: () => void | Promise<void>;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  isOpen,
  language,
  user,
  onClose,
  onActivated,
}) => {
  const ui = getUIText(language);
  const [error, setError] = React.useState<string | null>(null);
  const isSubscribed = user?.isPaid || user?.hasSubscription;

  if (!isOpen) return null;

  if (!user) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
        <div className="w-full max-w-lg rounded-xl border border-slate-900/10 bg-white p-6 shadow-2xl">
          <p className="text-sm text-[#D93025]">
            {language === 'cn'
              ? '无法加载账户信息。请刷新页面或检查数据库迁移是否已执行。'
              : 'Could not load your account. Refresh the page or ensure database migrations have been applied.'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-md bg-slate-200/80 px-3 py-2 text-sm text-[#1D1D1F] hover:bg-slate-300/70"
          >
            {language === 'cn' ? '关闭' : 'Close'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
      <div
        className="w-full max-w-lg rounded-xl border border-slate-900/10 bg-white p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscription-modal-title"
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 id="subscription-modal-title" className="text-xl font-semibold text-[#1D1D1F]">
              {ui.subscriptionTitle}
            </h2>
            <p className="text-sm text-[#6E6E73] mt-1">{ui.subscriptionSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
            aria-label={language === 'cn' ? '关闭' : 'Close'}
          >
            ×
          </button>
        </div>

        <ul className="mb-5 space-y-2 text-sm text-[#3A3A3C]">
          {ui.subscriptionBenefits.map((benefit, index) => (
            <li key={index} className="flex gap-2">
              <span className="text-[#0E9F6E]">✓</span>
              <span>{benefit}</span>
            </li>
          ))}
        </ul>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-[#FDECEB] px-3 py-2 text-sm text-[#D93025]">
            {error}
          </div>
        )}

        <PayPalSubscribeButton
          userId={user.id}
          userEmail={user.email}
          disabled={isSubscribed}
          onActivated={async () => {
            setError(null);
            await onActivated();
            onClose();
          }}
          onError={setError}
        />

        <p className="mt-4 text-xs text-[#86868B]">{ui.subscriptionFootnote}</p>
      </div>
    </div>
  );
};
