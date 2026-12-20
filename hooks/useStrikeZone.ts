import { useCallback, useEffect, useState } from 'react';
import type { ConvictionDossier, StrikeZoneSlot } from '../types/convictionFunnel.ts';

const STORAGE_KEY = 'trade_alpha_strike_zone_v1';
export const MAX_STRIKE_ZONE_SLOTS = 3;

const normalizeTicker = (ticker: string) => ticker.trim().toUpperCase();

const readStorage = (): StrikeZoneSlot[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is StrikeZoneSlot => Boolean(item && typeof item.ticker === 'string'))
      .slice(0, MAX_STRIKE_ZONE_SLOTS)
      .map((item, idx) => ({
        ...item,
        slotIndex: idx as 0 | 1 | 2,
      }));
  } catch {
    return [];
  }
};

export interface PromoteToStrikeZonePayload {
  dossier: ConvictionDossier;
  userThesisNote: string;
  replaceTicker?: string | null;
}

export const useStrikeZone = () => {
  const [slots, setSlots] = useState<StrikeZoneSlot[]>(() => readStorage());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
    } catch {
      // Ignore storage quota errors
    }
  }, [slots]);

  const isInStrikeZone = useCallback(
    (ticker: string) => {
      const sym = normalizeTicker(ticker);
      return slots.some((s) => normalizeTicker(s.ticker) === sym);
    },
    [slots]
  );

  const promoteToStrikeZone = useCallback(
    ({ dossier, userThesisNote, replaceTicker }: PromoteToStrikeZonePayload): {
      ok: boolean;
      demotedSlot?: StrikeZoneSlot;
      reason?: string;
    } => {
      const sym = normalizeTicker(dossier.ticker);
      const note = userThesisNote.trim();
      if (!note) {
        return { ok: false, reason: '请先写下一句话击球核心逻辑再晋升' };
      }

      let demotedSlot: StrikeZoneSlot | undefined;

      setSlots((prev) => {
        const existingIdx = prev.findIndex((s) => normalizeTicker(s.ticker) === sym);
        const nextEntry: StrikeZoneSlot = {
          slotIndex: 0,
          ticker: sym,
          companyName: dossier.companyName,
          sector: dossier.sector,
          promotedAt: new Date().toISOString(),
          userThesisNote: note,
          litPillarsCount: dossier.litPillarsCount,
          convergenceScore: dossier.convergenceScore,
          estimatedCostUsd: dossier.replicability.estimatedCostUsd,
          currentPriceUsd: dossier.replicability.currentPriceUsd,
          priceVsCostPct: dossier.replicability.priceVsCostPct,
          primaryInstitutionName: dossier.primaryInstitutionName,
          wordActionAlignment: dossier.wordActionAlignment,
        };

        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = { ...nextEntry, slotIndex: existingIdx as 0 | 1 | 2 };
          return updated;
        }

        if (prev.length < MAX_STRIKE_ZONE_SLOTS) {
          const appended = [...prev, nextEntry];
          return appended.map((item, idx) => ({ ...item, slotIndex: idx as 0 | 1 | 2 }));
        }

        // Full 3-slot cap: replace specified ticker
        const replaceSym = replaceTicker ? normalizeTicker(replaceTicker) : '';
        const replaceIdx = prev.findIndex((s) => normalizeTicker(s.ticker) === replaceSym);
        if (replaceIdx < 0) {
          return prev;
        }
        demotedSlot = prev[replaceIdx];
        const updated = [...prev];
        updated[replaceIdx] = { ...nextEntry, slotIndex: replaceIdx as 0 | 1 | 2 };
        return updated;
      });

      return { ok: true, demotedSlot };
    },
    []
  );

  const removeFromStrikeZone = useCallback((ticker: string): StrikeZoneSlot | null => {
    const sym = normalizeTicker(ticker);
    let removed: StrikeZoneSlot | null = null;
    setSlots((prev) => {
      const target = prev.find((s) => normalizeTicker(s.ticker) === sym);
      if (target) removed = target;
      return prev
        .filter((s) => normalizeTicker(s.ticker) !== sym)
        .map((item, idx) => ({ ...item, slotIndex: idx as 0 | 1 | 2 }));
    });
    return removed;
  }, []);

  const updateSlotThesis = useCallback((ticker: string, userThesisNote: string) => {
    const sym = normalizeTicker(ticker);
    setSlots((prev) =>
      prev.map((s) =>
        normalizeTicker(s.ticker) === sym ? { ...s, userThesisNote: userThesisNote.trim() } : s
      )
    );
  }, []);

  return {
    slots,
    remainingSlots: Math.max(0, MAX_STRIKE_ZONE_SLOTS - slots.length),
    isFull: slots.length >= MAX_STRIKE_ZONE_SLOTS,
    isInStrikeZone,
    promoteToStrikeZone,
    removeFromStrikeZone,
    updateSlotThesis,
  };
};
