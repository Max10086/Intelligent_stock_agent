import type { Language } from '../types.ts';
import type { ThirteenFInstitution, ThirteenFWatchlistItem } from '../types/thirteenF.ts';

const displayName = (item: { name: string; shortName?: string | null }): string =>
  (item.shortName ?? item.name).trim() || item.name.trim();

export const compareInstitutionByName = (
  a: { name: string; shortName?: string | null },
  b: { name: string; shortName?: string | null },
  language: Language
): number => {
  const locale = language === 'cn' ? 'zh-CN' : 'en';
  return displayName(a).localeCompare(displayName(b), locale, {
    sensitivity: 'base',
    numeric: true,
  });
};

export const sortThirteenFInstitutions = (
  institutions: ThirteenFInstitution[],
  language: Language
): ThirteenFInstitution[] =>
  [...institutions].sort((a, b) => compareInstitutionByName(a, b, language));

export const sortWatchlistItems = (
  items: ThirteenFWatchlistItem[],
  language: Language
): ThirteenFWatchlistItem[] =>
  [...items].sort((a, b) =>
    compareInstitutionByName({ name: a.name }, { name: b.name }, language)
  );