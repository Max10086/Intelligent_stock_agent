import React, { useEffect, useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  IngestCommentaryResponse,
  ReadingSource,
} from '../../types/convictionFunnel.ts';
import { apiFetch, readApiError } from '../../utils/authenticatedFetch.ts';
import { formatSignedPct } from './replicabilityUi.tsx';

interface IngestCommentaryModalProps {
  open: boolean;
  language: Language;
  sources: ReadingSource[];
  watchlistCiks: string[];
  prefillTicker?: string;
  prefillSourceId?: string;
  onClose: () => void;
  onIngested: (result: IngestCommentaryResponse) => void;
}

type InputTab = 'paste' | 'url' | 'pdf';

export const IngestCommentaryModal: React.FC<IngestCommentaryModalProps> = ({
  open,
  language,
  sources,
  watchlistCiks,
  prefillTicker,
  prefillSourceId,
  onClose,
  onIngested,
}) => {
  const isCn = language === 'cn';
  const [tab, setTab] = useState<InputTab>('paste');
  const [sourceId, setSourceId] = useState<string>(prefillSourceId || 'baillie-gifford');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [rawText, setRawText] = useState(
    prefillTicker ? `关于 ${prefillTicker} 的机构观点摘录：\n` : ''
  );
  const [pdfBase64, setPdfBase64] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IngestCommentaryResponse | null>(null);

  const activeSources = useMemo(() => {
    const list = sources.filter(
      (s) => s.group !== 'PHASE2_RESERVED' || s.id === prefillSourceId
    );
    return [...list].sort((a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true })
    );
  }, [sources, prefillSourceId]);

  useEffect(() => {
    if (!open) return;
    if (prefillSourceId && sources.some((s) => s.id === prefillSourceId)) {
      setSourceId(prefillSourceId);
    } else if (activeSources.length > 0 && !activeSources.some((s) => s.id === sourceId)) {
      setSourceId(activeSources[0]!.id);
    }
    if (prefillTicker) {
      setRawText(`关于 ${prefillTicker} 的机构观点摘录：\n`);
    }
  }, [open, prefillSourceId, prefillTicker, sources, activeSources]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError(isCn ? 'PDF 文件请控制在 25MB 以内' : 'PDF must be under 25MB');
      return;
    }
    setError(null);
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPdfBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        sourceId,
        title: title.trim() || undefined,
        url: tab === 'url' ? url.trim() : url.trim() || undefined,
        rawText: tab === 'paste' ? rawText.trim() : undefined,
        pdfBase64: tab === 'pdf' ? pdfBase64 : undefined,
        fileName: tab === 'pdf' ? fileName : undefined,
        watchlistCiks,
      };
      const res = await apiFetch('/api/13f/insights/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res));
      }
      const json = (await res.json()) as { ok: boolean; data: IngestCommentaryResponse };
      setResult(json.data);
      onIngested(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '投喂解析失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndClose = () => {
    setResult(null);
    setError(null);
    setTitle('');
    setUrl('');
    setRawText('');
    setPdfBase64('');
    setFileName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4"
      onClick={handleResetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white border border-[#E5E5EA] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#F0F0F5] flex items-center justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-[#1D1D1F]">
              {isCn ? '10 秒投喂剪藏舱' : '10-Second Commentary Drop Box'}
            </h3>
            <p className="text-[12px] text-[#6E6E73] mt-0.5">
              {isCn
                ? '粘贴机构股东信/月报、直链 URL 或上传 PDF，自动提炼核心观点并与 13F 交叉验证'
                : 'Paste commentary, drop a URL, or upload a PDF to extract theses and cross-check 13F.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] text-[#6E6E73] flex items-center justify-center"
            aria-label="Close"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {result ? (
          <div className="p-5 space-y-4">
            <div
              className={`rounded-xl border p-4 ${
                result.extractionMode === 'HEURISTIC'
                  ? 'bg-[#FFF8EB] border-[#F59E0B]/35'
                  : 'bg-[#E8F5EE] border-[#0E9F6E]/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[13px] font-semibold ${
                    result.extractionMode === 'HEURISTIC'
                      ? 'text-[#B45309]'
                      : 'text-[#065F46]'
                  }`}
                >
                  {result.extractionMode === 'HEURISTIC'
                    ? isCn
                      ? '已降级为本地规则摘要（AI 提炼未成功）'
                      : 'Fallback to Heuristic Summary (LLM Unavailable)'
                    : isCn
                      ? '已完成 AI 精读提炼并同步刷新信念漏斗'
                      : 'AI Extracted & Synced to Funnel'}
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    result.extractionMode === 'HEURISTIC'
                      ? 'text-[#B45309]'
                      : 'text-[#0E9F6E]'
                  }`}
                >
                  {result.insight.sourceName}
                </span>
              </div>
              {result.extractionMode === 'HEURISTIC' && result.extractionWarning && (
                <div className="mt-1.5 text-[11px] text-[#92400E] leading-relaxed">
                  {result.extractionWarning}
                </div>
              )}
              <div className="text-[14px] font-semibold text-[#1D1D1F] mt-1.5">
                {result.insight.title}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {result.insight.themes.map((t) => (
                  <span
                    key={t}
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white text-[#0066CC] border border-[#0066CC]/20"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            {result.crossMatches.length > 0 && (
              <div className="space-y-2">
                <div className="text-[12px] font-semibold text-[#1D1D1F]">
                  {isCn ? '实时 13F 交叉印证结果' : 'Live 13F Cross-Verification'}
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {result.crossMatches.map((m) => (
                    <div
                      key={m.ticker}
                      className="rounded-xl border border-[#E5E5EA] bg-[#F5F5F7]/70 px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#1D1D1F]">{m.ticker}</span>
                          {m.wordActionAlignment === 'ALIGNED' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#E8F5EE] text-[#0E9F6E]">
                              知行合一
                            </span>
                          )}
                          {m.wordActionAlignment === 'DIVERGENT' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FDECEC] text-[#D93025]">
                              言行背离
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] truncate mt-0.5">
                          {m.holdersSummaryCn}
                        </div>
                      </div>
                      {m.priceVsCostPct !== null && (
                        <span className="text-[11px] font-medium text-[#0066CC] tabular-nums shrink-0">
                          较成本 {formatSignedPct(m.priceVsCostPct)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setRawText('');
                  setUrl('');
                  setTitle('');
                  setPdfBase64('');
                  setFileName('');
                }}
                className="rounded-xl border border-[#D2D2D7] px-4 py-2 text-[13px] font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
              >
                {isCn ? '继续投喂下一篇' : 'Ingest Another'}
              </button>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="rounded-xl bg-[#0066CC] hover:bg-[#0055B3] text-white px-4 py-2 text-[13px] font-semibold"
              >
                {isCn ? '完成并查看漏斗' : 'Done'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {/* Source & Mode Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                  {isCn ? '信源机构（自动绑定 13F CIK）' : 'Source Institution'}
                </label>
                <select
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                  className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/60 px-3 py-2 text-[13px] text-[#1D1D1F] focus:bg-white focus:border-[#0066CC] focus:outline-none"
                >
                  {activeSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name} {src.linkedCik ? '· 13F已绑定' : ''}
                    </option>
                  ))}
                  <option value="custom-note">{isCn ? '其他自定义来源 / 读书笔记' : 'Custom Note'}</option>
                </select>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                  {isCn ? '投喂方式' : 'Input Method'}
                </label>
                <div className="grid grid-cols-3 gap-1 bg-[#F5F5F7] p-1 rounded-xl">
                  {(
                    [
                      { id: 'paste', cn: '粘贴正文', en: 'Paste' },
                      { id: 'url', cn: '文章直链', en: 'URL' },
                      { id: 'pdf', cn: '上传 PDF', en: 'PDF' },
                    ] as Array<{ id: InputTab; cn: string; en: string }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        setError(null);
                      }}
                      className={`py-1.5 rounded-lg text-[12px] font-medium transition-all ${
                        tab === item.id
                          ? 'bg-white text-[#1D1D1F] shadow-sm'
                          : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {isCn ? item.cn : item.en}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                {isCn ? '标题（可选，留空由 AI 自动提炼）' : 'Title (Optional)'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isCn ? '例如：Baillie Gifford 2026 Q1 新兴市场季报' : 'e.g. Q1 2026 Quarterly Letter'}
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/50 focus:bg-white focus:border-[#0066CC] focus:outline-none px-3 py-2 text-[13px] text-[#1D1D1F]"
              />
            </div>

            {tab === 'paste' && (
              <div>
                <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                  {isCn ? '粘贴评论正文或关键段落' : 'Paste Commentary Excerpt'}
                </label>
                <textarea
                  rows={6}
                  required
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={
                    isCn
                      ? '直接粘贴 Baillie Gifford / Hayden / 淡水泉等机构文章段落（支持中英文混合），系统将自动抽取看多标的、核心逻辑与母题并核验 13F 仓位...'
                      : 'Paste English or Chinese excerpts from quarterly letters...'
                  }
                  className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/50 focus:bg-white focus:border-[#0066CC] focus:outline-none px-3 py-2 text-[13px] text-[#1D1D1F]"
                />
              </div>
            )}

            {tab === 'url' && (
              <div>
                <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                  {isCn ? '公开文章 URL 或 YouTube 访谈链接' : 'Public Article or YouTube URL'}
                </label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... 或机构文章链接"
                  className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/50 focus:bg-white focus:border-[#0066CC] focus:outline-none px-3 py-2 text-[13px] text-[#1D1D1F]"
                />
                <p className="text-[11px] text-[#86868B] mt-1">
                  {isCn
                    ? '支持直接贴入 YouTube 大师访谈链接（自动抽取简介/章节/字幕并提炼双语金句）；若机构官网带免责弹窗请切换到「粘贴正文」或「上传 PDF」。'
                    : 'Supports direct YouTube interview URLs and public articles.'}
                </p>
              </div>
            )}

            {tab === 'pdf' && (
              <div>
                <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1">
                  {isCn ? '选择本地股东信 / 研报 PDF（≤25MB）' : 'Select PDF Letter (≤25MB)'}
                </label>
                <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C7C7CC] bg-[#F5F5F7]/60 hover:bg-[#F5F5F7] p-6 cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <span className="text-[13px] font-medium text-[#1D1D1F]">
                    {fileName || (isCn ? '点击选择 PDF 文件' : 'Choose PDF file')}
                  </span>
                  <span className="text-[11px] text-[#86868B] mt-1">
                    {isCn ? '自动提取前 50 页文本并结构化入库' : 'Automatically extracts up to 50 pages of text and tickers'}
                  </span>
                </label>
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-[#FDECEC] border border-[#D93025]/25 px-3.5 py-2.5 text-[12px] text-[#B91C1C]">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="rounded-xl px-4 py-2 text-[13px] font-medium text-[#6E6E73] hover:bg-[#F5F5F7]"
              >
                {isCn ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting || (tab === 'pdf' && !pdfBase64)}
                className="rounded-xl bg-[#0066CC] hover:bg-[#0055B3] disabled:opacity-50 text-white px-4 py-2 text-[13px] font-semibold transition-colors"
              >
                {submitting
                  ? isCn
                    ? '提炼并核验 13F 中...'
                    : 'Extracting...'
                  : isCn
                  ? '提炼观点并交叉印证'
                  : 'Extract & Cross-Check'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
