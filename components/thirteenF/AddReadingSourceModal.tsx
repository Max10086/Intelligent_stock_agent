import React, { useEffect, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  CreateReadingSourceRequest,
  ReadingSource,
  ReadingSourceGroup,
  ReadingSourceIngestionMode,
} from '../../types/convictionFunnel.ts';
import type { ThirteenFInstitutionSearchResponse } from '../../types/thirteenF.ts';

type InstitutionSearchItem = ThirteenFInstitutionSearchResponse['items'][number];
import { apiFetch, readApiError } from '../../utils/authenticatedFetch.ts';

interface AddReadingSourceModalProps {
  open: boolean;
  language: Language;
  editingSource?: ReadingSource | null;
  onClose: () => void;
  onCreated: (source: ReadingSource, options: { patrolNow: boolean }) => void;
  onUpdated?: (source: ReadingSource) => void;
}

export const AddReadingSourceModal: React.FC<AddReadingSourceModalProps> = ({
  open,
  language,
  editingSource = null,
  onClose,
  onCreated,
  onUpdated,
}) => {
  const isCn = language === 'cn';
  const isEditing = Boolean(editingSource);
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [group, setGroup] = useState<ReadingSourceGroup>('GROWTH');
  const [url, setUrl] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [ingestionMode, setIngestionMode] = useState<ReadingSourceIngestionMode>('AUTO_PATROL');
  const [linkedCik, setLinkedCik] = useState('');
  const [linkedInstitutionName, setLinkedInstitutionName] = useState('');
  const [patrolNow, setPatrolNow] = useState(true);

  const [cikSearchQuery, setCikSearchQuery] = useState('');
  const [cikResults, setCikResults] = useState<InstitutionSearchItem[]>([]);
  const [cikSearching, setCikSearching] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingSource) {
      setName(editingSource.name || '');
      setShortName(editingSource.shortName || '');
      setGroup(editingSource.group === 'PHASE2_RESERVED' ? 'GROWTH' : editingSource.group);
      setUrl(editingSource.urls?.[0] || '');
      setFeedUrl(editingSource.feedUrl || '');
      setIngestionMode(
        editingSource.ingestionMode === 'PHASE2_DATA'
          ? 'MANUAL_CLIP'
          : editingSource.ingestionMode
      );
      setLinkedCik(editingSource.linkedCik || '');
      setLinkedInstitutionName(editingSource.linkedInstitutionName || '');
      setPatrolNow(false);
    } else {
      setName('');
      setShortName('');
      setGroup('GROWTH');
      setUrl('');
      setFeedUrl('');
      setIngestionMode('AUTO_PATROL');
      setLinkedCik('');
      setLinkedInstitutionName('');
      setPatrolNow(true);
    }
    setCikSearchQuery('');
    setCikResults([]);
    setError(null);
  }, [open, editingSource]);

  useEffect(() => {
    if (!open) return;
    const trimmed = cikSearchQuery.trim();
    if (trimmed.length < 2) {
      setCikResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setCikSearching(true);
      try {
        const res = await apiFetch(
          `/api/13f/institutions/search?${new URLSearchParams({ q: trimmed }).toString()}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok: boolean;
          data?: { items?: InstitutionSearchItem[] };
        };
        setCikResults((json.data?.items ?? []).slice(0, 6));
      } catch {
        setCikResults([]);
      } finally {
        setCikSearching(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, cikSearchQuery]);

  if (!open) return null;

  const hasAutoUrl = Boolean(url.trim() || feedUrl.trim());

  const resetAndClose = () => {
    setName('');
    setShortName('');
    setGroup('GROWTH');
    setUrl('');
    setFeedUrl('');
    setIngestionMode('AUTO_PATROL');
    setLinkedCik('');
    setLinkedInstitutionName('');
    setPatrolNow(true);
    setCikSearchQuery('');
    setCikResults([]);
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(isCn ? '请填写机构名称' : 'Institution name is required');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const payload: CreateReadingSourceRequest = {
        name: name.trim(),
        shortName: shortName.trim() || undefined,
        group,
        url: isEditing ? url.trim() : url.trim() || undefined,
        feedUrl: isEditing ? feedUrl.trim() : feedUrl.trim() || undefined,
        ingestionMode: hasAutoUrl ? ingestionMode : 'MANUAL_CLIP',
        linkedCik: linkedCik.trim() || null,
        linkedInstitutionName: linkedInstitutionName.trim() || null,
      };
      const endpoint = isEditing
        ? `/api/13f/insights/sources/${encodeURIComponent(editingSource!.id)}`
        : '/api/13f/insights/sources';
      const res = await apiFetch(endpoint, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res));
      }
      const json = (await res.json()) as { ok: boolean; data: ReadingSource };
      if (isEditing) {
        onUpdated?.(json.data);
      } else {
        const shouldPatrol =
          patrolNow && json.data.ingestionMode === 'AUTO_PATROL' && hasAutoUrl;
        onCreated(json.data, { patrolNow: shouldPatrol });
      }
      resetAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isCn
            ? isEditing
              ? '更新机构失败'
              : '新增机构失败'
            : isEditing
              ? 'Failed to update source'
              : 'Failed to add source'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4"
      onClick={resetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#E5E5EA] shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-[#F0F0F5] flex items-center justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-[#1D1D1F]">
              {isEditing
                ? isCn
                  ? '编辑机构信源'
                  : 'Edit Institutional Source'
                : isCn
                  ? '新增关注机构信源'
                  : 'Add Institutional Source'}
            </h3>
            <p className="text-[12px] text-[#6E6E73] mt-0.5">
              {isEditing
                ? isCn
                  ? '修改机构信息后自动保存，变更名称/分组/官网/13F 绑定时将自动调用 DeepSeek 更新简介'
                  : 'Changes save immediately; DeepSeek auto-updates the one-line bio when details change.'
                : isCn
                  ? '添加后自动接入机构列表、10 秒投喂剪藏舱、公开巡检及 13F 交叉验证'
                  : 'Seamlessly integrates with patrol, 10-second drop box, and 13F cross-verification.'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] text-[#6E6E73] flex items-center justify-center"
            aria-label="Close"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '机构全称 *' : 'Institution Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isCn ? '例如：Pershing Square Capital' : 'e.g. Pershing Square Capital'}
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '列表简称（选填）' : 'Short Name (Optional)'}
              </label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder={isCn ? '留空默认使用全称' : 'Defaults to full name'}
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '投研风格分组' : 'Style Group'}
              </label>
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value as ReadingSourceGroup)}
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
              >
                <option value="GROWTH">{isCn ? '成长买方书信' : 'Growth Letters'}</option>
                <option value="VALUE">{isCn ? '深度价值与资源' : 'Deep Value'}</option>
                <option value="MACRO">{isCn ? '宏观与大行框架' : 'Macro & Banks'}</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '内容获取模式' : 'Ingestion Mode'}
              </label>
              <select
                value={hasAutoUrl ? ingestionMode : 'MANUAL_CLIP'}
                onChange={(e) => setIngestionMode(e.target.value as ReadingSourceIngestionMode)}
                disabled={!hasAutoUrl}
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none disabled:opacity-60"
              >
                <option value="AUTO_PATROL">
                  {isCn ? '公开巡检（自动抓取最新文章）' : 'Auto Patrol'}
                </option>
                <option value="MANUAL_CLIP">
                  {isCn ? '手动剪藏（通过 10 秒投喂录入）' : 'Manual Drop Box'}
                </option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '官网评论 / 投资者信页面 URL（选填）' : 'Insights / Letters URL (Optional)'}
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/insights/"
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? 'RSS / Atom 订阅链接（选填，优先抓取）' : 'RSS / Atom Feed URL (Optional)'}
              </label>
              <input
                type="text"
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://example.com/feed.xml"
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
              />
            </div>
          </div>

          {/* Optional SEC 13F CIK Linking */}
          <div className="rounded-xl bg-[#F5F5F7]/75 border border-[#E5E5EA] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#1D1D1F]">
                {isCn ? '关联 SEC 13F 机构（选填，用于「知行合一」交叉印证）' : 'Link SEC 13F Institution (Optional)'}
              </span>
              {linkedCik && (
                <button
                  type="button"
                  onClick={() => {
                    setLinkedCik('');
                    setLinkedInstitutionName('');
                  }}
                  className="text-[11px] text-[#D93025] hover:underline"
                >
                  {isCn ? '清除绑定' : 'Clear'}
                </button>
              )}
            </div>

            <div className="relative">
              <input
                type="text"
                value={cikSearchQuery}
                onChange={(e) => setCikSearchQuery(e.target.value)}
                placeholder={
                  isCn
                    ? '搜索 SEC 机构名称（如 Pershing Square / Appaloosa / Berkshire）'
                    : 'Search SEC 13F institution name...'
                }
                className="w-full rounded-lg border border-[#D2D2D7] bg-white px-3 py-1.5 text-[12.5px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
              />
              {cikSearching && (
                <span className="absolute right-3 top-2 text-[11px] text-[#86868B]">
                  {isCn ? '搜索中...' : 'Searching...'}
                </span>
              )}
              {cikResults.length > 0 && (
                <div className="mt-1.5 rounded-lg border border-[#E5E5EA] bg-white divide-y divide-[#F0F0F5] max-h-40 overflow-y-auto shadow-sm">
                  {cikResults.map((item) => (
                    <button
                      key={item.cik}
                      type="button"
                      onClick={() => {
                        setLinkedCik(item.cik);
                        setLinkedInstitutionName(item.name);
                        if (!name.trim()) setName(item.shortName || item.name);
                        setCikSearchQuery('');
                        setCikResults([]);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-[#EBF3FE]/70 transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="text-[12px] font-medium text-[#1D1D1F] truncate">
                        {item.name}
                      </span>
                      <span className="text-[11px] text-[#6E6E73] tabular-nums shrink-0">
                        CIK {item.cik}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={linkedCik}
                onChange={(e) => setLinkedCik(e.target.value)}
                placeholder={isCn ? '或直接输入 10 位 CIK（如 0001336528）' : 'Or enter 10-digit CIK'}
                className="flex-1 min-w-[200px] rounded-lg border border-[#D2D2D7] bg-white px-3 py-1.5 text-[12px] text-[#1D1D1F] tabular-nums focus:border-[#0066CC] focus:outline-none"
              />
              {linkedCik && (
                <span className="px-2 py-1 rounded-full text-[11px] font-semibold bg-[#E8F5EE] text-[#0E9F6E]">
                  {linkedInstitutionName || `CIK ${linkedCik}`}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#EBF3FE]/65 border border-[#0066CC]/20 px-3 py-2 text-[11.5px] text-[#004999]">
            {isCn
              ? '✨ 机构一句话简介无需手动填写：保存时将自动调用内置 DeepSeek 模型生成（编辑关键信息时自动更新）。'
              : '✨ One-sentence institution bio is auto-generated by the built-in DeepSeek model upon saving.'}
          </div>

          {!isEditing && hasAutoUrl && ingestionMode === 'AUTO_PATROL' && (
            <label className="flex items-center gap-2 text-[12.5px] text-[#1D1D1F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={patrolNow}
                onChange={(e) => setPatrolNow(e.target.checked)}
                className="rounded border-[#D2D2D7] text-[#0066CC] focus:ring-[#0066CC]"
              />
              <span>
                {isCn
                  ? '添加后立即尝试巡检抓取该机构最新文章 / 季报'
                  : 'Patrol latest articles immediately after adding'}
              </span>
            </label>
          )}

          {error && (
            <div className="rounded-xl bg-[#FDECEC] border border-[#D93025]/25 px-3 py-2 text-[12px] text-[#D93025]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F0F0F5]">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-xl border border-[#D2D2D7] px-4 py-2 text-[13px] font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
            >
              {isCn ? '取消' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className="rounded-xl bg-[#0066CC] hover:bg-[#0055B3] disabled:opacity-50 text-white px-5 py-2 text-[13px] font-semibold transition-colors"
            >
              {submitting
                ? isCn
                  ? isEditing
                    ? '保存并生成简介中...'
                    : '添加并生成简介中...'
                  : 'Saving...'
                : isCn
                  ? isEditing
                    ? '保存修改'
                    : '确认新增机构'
                  : isEditing
                    ? 'Save Changes'
                    : 'Add Institution'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
