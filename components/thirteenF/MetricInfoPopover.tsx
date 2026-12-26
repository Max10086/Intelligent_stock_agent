import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Language } from '../../types.ts';

export interface MetricGuideItem {
  titleCn: string;
  titleEn: string;
  summaryCn: string;
  formulaCn?: string;
  rangesCn: Array<{ tone: 'good' | 'neutral' | 'warn'; text: string }>;
  pitfallCn?: string;
}

export const QUANT_METRIC_GUIDES: Record<string, MetricGuideItem> = {
  risk_reward: {
    titleCn: '基准盈亏比 (Risk/Reward)',
    titleEn: 'Base Risk / Reward Ratio',
    summaryCn: '衡量“看对能赚多少”与“看错最多亏多少”的赔率比，帮你优先筛选下行有保护、上行有弹性的非对称机会。',
    formulaCn: '3 年基准上行空间 (%) ÷ 有效下行幅度 (%)（下行最低按 12% 兜底）',
    rangesCn: [
      { tone: 'good', text: '≥ 5 : 1 — 理想击球区，赔率极佳' },
      { tone: 'neutral', text: '3 ~ 5 : 1 — 值得跟踪，等待更好买点' },
      { tone: 'warn', text: '< 3 : 1 — 赔率偏低，缺乏足够安全边际' },
    ],
    pitfallCn: '盈亏比高但触发“财务脆弱”红线的公司，可能是高杠杆价值陷阱，需先过排雷关。',
  },
  strike_price: {
    titleCn: '5:1 击球买入价 P*',
    titleEn: '5:1 Strike Price P*',
    summaryCn: '反推出来的“理想买入上限价”：只要买入价 ≤ P*，按当前熊市底价与 3 年基准目标价测算，盈亏比即可达到 5:1 以上。',
    formulaCn: 'P* = min((V_base + 5 × V_bear) / 6, V_base / 1.60)',
    rangesCn: [
      { tone: 'good', text: '现价 ≤ P* — 已进入 5:1 击球区' },
      { tone: 'neutral', text: '现价高于 P* 10%~25% — 设提醒耐心等待回调' },
      { tone: 'warn', text: '现价远高于 P* — 追高赔率显著恶化' },
    ],
  },
  position_sizing: {
    titleCn: '以损定仓上限',
    titleEn: 'Risk-Budget Position Cap',
    summaryCn: '用你能承受的最大单笔亏损（如总资产 2%）反推最大仓位，确保即使看错跌至熊市底价也不会伤筋动骨。',
    formulaCn: '仓位上限 = min(亏损预算 ÷ 有效下行幅度, 15%)',
    rangesCn: [
      { tone: 'good', text: '10% ~ 15% — 下行垫很厚，可配核心仓位' },
      { tone: 'neutral', text: '5% ~ 10% — 常规卫星仓位' },
      { tone: 'warn', text: '< 5% — 潜在回撤大，严格轻仓防风险' },
    ],
  },
  expected_cagr: {
    titleCn: '概率加权 3 年期望年化',
    titleEn: 'Probability-Weighted 3Y CAGR',
    summaryCn: '按 20% 熊市 + 55% 基准 + 25% 乐观三种情景加权折算出的 3 年复合年化收益率，用于横向对比不同标的的长期回报。',
    rangesCn: [
      { tone: 'good', text: '≥ 15% / 年 — 显著跑赢宽基指数的优质赔率' },
      { tone: 'neutral', text: '8% ~ 15% / 年 — 稳健回报区间' },
      { tone: 'warn', text: '< 8% / 年 — 性价比一般，不如持有指数或现金' },
    ],
    pitfallCn: '务必结合下方“近 5 年最大回撤”评估持有过程中心理波动承受度。',
  },
  upside_compounding: {
    titleCn: '盈利 / 现金流复利',
    titleEn: 'Earnings / FCF Compounding',
    summaryCn: '3 年内单纯靠公司内生业绩增长（不靠估值涨跌）能带来的股价涨幅，是长期投资最扎实的收益来源。',
    rangesCn: [
      { tone: 'good', text: '年化 ≥ 10%（3 年 +33%+）— 强复利机器' },
      { tone: 'neutral', text: '年化 4% ~ 10% — 稳健成长/成熟龙头' },
      { tone: 'warn', text: '年化 < 0% — 业绩萎缩，只能博弈估值修复' },
    ],
  },
  upside_multiple: {
    titleCn: '估值倍数回归',
    titleEn: 'Multiple Re-rating',
    summaryCn: '假设 3 年后估值倍数向公司自身历史中枢（或行业合理中枢）靠拢所带来的估值扩张（正值）或估值消化（负值）。',
    rangesCn: [
      { tone: 'good', text: '> +15% — 当前处于估值洼地，戴维斯双击潜力' },
      { tone: 'neutral', text: '-10% ~ +15% — 估值合理，回报靠业绩驱动' },
      { tone: 'warn', text: '< -20% — 当前估值偏贵，未来需靠高增长消化' },
    ],
  },
  upside_yield: {
    titleCn: '净股东回报（3 年复利）',
    titleEn: 'Net Shareholder Yield',
    summaryCn: '公司在分红与回购中真正回馈给股东、并扣除股权激励（SBC）和增发稀释后的净年化回报率。',
    formulaCn: '净股东回报 = (现金分红 + 股票回购 − SBC / 增发稀释) ÷ 总市值',
    rangesCn: [
      { tone: 'good', text: '≥ 3% / 年 — 管理层大方回报股东，增厚每股价值' },
      { tone: 'neutral', text: '0% ~ 3% / 年 — 正常留存利润用于再投资' },
      { tone: 'warn', text: '< -2% / 年 — 持续定增或高 SBC 稀释小股东权益' },
    ],
  },
  reverse_dcf: {
    titleCn: '反向 DCF 预期差校验',
    titleEn: 'Reverse DCF Expectation Gap',
    summaryCn: '倒推当前股价已经隐含了未来 10 年多高的年化业绩增速，并与历史真实增速对比，判断市场预期是悲观还是过于亢奋。',
    rangesCn: [
      { tone: 'good', text: '隐含增速明显低于历史增速 — 市场定价悲观，存在预期差' },
      { tone: 'neutral', text: '隐含增速接近历史增速 — 定价公允' },
      { tone: 'warn', text: '隐含增速 ≥ 15% 且远高于历史 — 预期打得太满，容错极窄' },
    ],
  },
  downside_anchors: {
    titleCn: '下行安全垫与四重底价',
    titleEn: 'Downside Anchors',
    summaryCn: '从技术前低、200 周均线/常态回撤、历史 25% 杀估值底、有形净资产底四个维度测算现实跌幅，取偏保守的中下位作为熊市底价。',
    rangesCn: [
      { tone: 'good', text: '有效下行 12% ~ 20% — 安全垫极厚，跌无可跌' },
      { tone: 'neutral', text: '有效下行 20% ~ 35% — 常规风险区间，需控制仓位' },
      { tone: 'warn', text: '有效下行 > 40% — 高位或高估值，跌起来较深' },
    ],
  },
  vol_percentile: {
    titleCn: '3 年波动率分位',
    titleEn: '3Y Volatility Percentile',
    summaryCn: '把当前 60 日年化波动率放到过去 3 年里排队，越低说明市场情绪越冷静、筹码越稳定，介入风险越小。',
    rangesCn: [
      { tone: 'good', text: '< 25% — 低波压缩区，适合左侧潜伏或右侧变盘前介入' },
      { tone: 'neutral', text: '25% ~ 75% — 常态波动区间' },
      { tone: 'warn', text: '≥ 80% — 情绪过热/剧烈分歧，谨防追高' },
    ],
    pitfallCn: '需配合右侧“相对 200 日线”与“年线斜率”看，避免把无量阴跌误判为低波筑底。',
  },
  vol_persistence: {
    titleCn: '持续低波周数 & 压缩比',
    titleEn: 'Low-Vol Persistence & Compression',
    summaryCn: '统计股价连续处于低波动状态的周数，以及短期波动相对年波动的收敛程度（压缩比 = RV20 ÷ RV252）。',
    rangesCn: [
      { tone: 'good', text: '持续 ≥ 6 周 且 压缩比 < 0.75 — 长期低波蓄势，风险收益比佳' },
      { tone: 'neutral', text: '压缩比 0.75 ~ 1.15 — 波动常态' },
      { tone: 'warn', text: '压缩比 > 1.35 — 短期波动突然放大，风险升高' },
    ],
  },
  vol_rv: {
    titleCn: 'RV20 / RV60 / RV252 & 下行波动',
    titleEn: 'Realized & Downside Volatility',
    summaryCn: '近 20/60/252 个交易日的年化已实现波动率；“下行波动”只统计下跌日，把好波动（上涨）和坏波动（下跌）区分开。',
    rangesCn: [
      { tone: 'good', text: '年化波动 < 25% — 稳健低波蓝筹特征' },
      { tone: 'neutral', text: '25% ~ 45% — 成长股常见波动区间' },
      { tone: 'warn', text: '> 50% — 高弹性/高风险，严控单票仓位' },
    ],
  },
  vol_sortino: {
    titleCn: '1Y 索提诺比率 & 12-1M 动量',
    titleEn: '1Y Sortino & 12-1M Momentum',
    summaryCn: '索提诺比率衡量“每承担 1 单位下跌风险换来多少超额收益”；12-1M 动量是剔除近 1 个月短期噪音后的机构经典趋势因子。',
    rangesCn: [
      { tone: 'good', text: 'Sortino ≥ 1.2 — 下跌少、涨得稳，优质风险收益特征' },
      { tone: 'neutral', text: 'Sortino 0 ~ 1.2 — 收益与下行风险基本匹配' },
      { tone: 'warn', text: 'Sortino < 0 — 过去一年跑输无风险利率' },
    ],
  },
  f_score: {
    titleCn: 'Piotroski F-Score (九维基本面打分)',
    titleEn: 'Piotroski F-Score',
    summaryCn: '华尔街买方最经典的 9 项基本面改善打分（盈利性 4 项 + 去杠杆/流动性 3 项 + 毛利率/周转率提升 2 项），专治价值陷阱。',
    rangesCn: [
      { tone: 'good', text: '7 ~ 9 分 — 基本面强劲改善，景气向上' },
      { tone: 'neutral', text: '4 ~ 6 分 — 基本面平稳' },
      { tone: 'warn', text: '0 ~ 3 分 — 基本面恶化，警惕“越跌越贵”的陷阱' },
    ],
  },
  roic_roe: {
    titleCn: '最新 ROIC / ROE (资本回报率)',
    titleEn: 'ROIC & ROE',
    summaryCn: '衡量公司每投入 100 元资本（股东+债权）一年能赚回多少税后经营利润，是区分“复利机器”与“资本黑洞”的第一指标。',
    formulaCn: 'ROIC = 税后营业利润 (NOPAT) ÷ 投入资本（剔除超额现金）',
    rangesCn: [
      { tone: 'good', text: 'ROIC ≥ 15% — 具备强护城河的优质复利生意' },
      { tone: 'neutral', text: '8% ~ 15% — 略高于资本成本，中规中矩' },
      { tone: 'warn', text: '< 8% — 低于资本成本，扩产往往毁灭价值' },
    ],
  },
  ev_ebitda_fcf: {
    titleCn: 'EV/EBITDA & FCF 收益率',
    titleEn: 'EV/EBITDA & FCF Yield',
    summaryCn: 'EV/EBITDA 衡量“全资买断整家公司（含还债+拿走现金）几年回本”；FCF 收益率衡量扣除资本开支后真正落袋的现金回报率。',
    formulaCn: 'EV/EBITDA = (市值+负债−现金) ÷ EBITDA；FCF 收益率 = (OCF−CapEx) ÷ 市值',
    rangesCn: [
      { tone: 'good', text: 'EV/EBITDA < 10~12x 且 FCF 收益率 5% ~ 8%+ — 估值安全垫足、造血强' },
      { tone: 'neutral', text: 'EV/EBITDA 12~18x，FCF 收益率 3% ~ 5% — 合理区间' },
      { tone: 'warn', text: 'FCF 收益率 < 0% 或远低于 PE 倒数 — 利润全砸进 CapEx，现金留不住' },
    ],
    pitfallCn: 'EV/EBITDA 未扣资本开支，必须与旁边的 FCF 收益率联动看；扩产/周期顶峰需结合 3~5 年均值。',
  },
  cash_conversion: {
    titleCn: '盈利收现比 & Sloan 应计率',
    titleEn: 'Cash Conversion & Accruals',
    summaryCn: '检验“赚到的是真现金还是白条”。收现比看经营现金流能否覆盖净利润；应计率 = (净利 − OCF) ÷ 总资产，越低（负值）含金量越高。',
    formulaCn: '收现比 = 经营现金流 (OCF) ÷ 归母净利润',
    rangesCn: [
      { tone: 'good', text: '收现比 ≥ 0.9x 且 应计率 < 0% — 现金含金量极高' },
      { tone: 'neutral', text: '收现比 0.7 ~ 0.9x — 正常水平' },
      { tone: 'warn', text: '收现比 < 0.7x 或 应计率 > +8% — 警惕应收账款/存货虚增利润' },
    ],
  },
  yoy_growth: {
    titleCn: '最新景气同比增速 (YoY)',
    titleEn: 'Latest YoY Growth',
    summaryCn: '基于最新一期季报/年报与上年同期对比，第一时间捕捉公司业绩拐点、周期反转或增长失速。',
    rangesCn: [
      { tone: 'good', text: '营收与净利同比 ≥ +20% — 强景气/高成长阶段' },
      { tone: 'neutral', text: '0% ~ +20% — 稳健扩张' },
      { tone: 'warn', text: '营收与净利双负 — 需求承压或进入下行周期' },
    ],
  },
  margins_rd: {
    titleCn: '毛利率 / 营业利润率 / 研发率',
    titleEn: 'Margins & R&D Ratio',
    summaryCn: '毛利率反映产品定价权与竞争格局，毛利率同比上升（+pp）通常是景气上行或壁垒增强的硬信号；研发率反映科技/制造护城河投入。',
    rangesCn: [
      { tone: 'good', text: '毛利率 ≥ 40% 或 同比扩张 > +2pp — 定价权强/景气上行' },
      { tone: 'neutral', text: '毛利率 20% ~ 40% 且平稳 — 正常制造业/消费品' },
      { tone: 'warn', text: '毛利率 < 15% 或 同比明显下滑 — 警惕价格战内卷' },
    ],
  },
  shareholder_core: {
    titleCn: '股东回报 & 扣非主业纯度',
    titleEn: 'Shareholder Yield & Core Purity',
    summaryCn: '股东回报看“分红+净回购”每年真金白银回馈市值百分之几；扣非纯度看账面利润有多少是主业踏实赚的（非补贴/卖资产）。',
    formulaCn: '股东回报 = 股息率 + 净回购率；扣非纯度 = 扣非归母净利 ÷ 归母净利',
    rangesCn: [
      { tone: 'good', text: '股东回报 ≥ 3.5% 且 扣非纯度 90% ~ 110% — 真赚钱且大方分红' },
      { tone: 'neutral', text: '扣非纯度 > 110% — 主业很强，被一次性减值拉低了表观利润（可能存在预期差）' },
      { tone: 'warn', text: '扣非纯度 < 70%（甚至为负）— 靠外快粉饰报表，低 PE 往往是假便宜' },
    ],
    pitfallCn: '若股东回报长期大于 FCF 收益率，说明在借债分红或吃老本，难以持续。',
  },
  val_percentiles: {
    titleCn: '5 年历史 PE / PB / 股价分位',
    titleEn: '5Y Valuation & Price Percentiles',
    summaryCn: '将当前 PE、PB、股价分别放在近 5 年周线历史序列中排队。把 PE 分位与股价分位分开看，避免把“业绩翻倍带来的新高”误判成高估。',
    rangesCn: [
      { tone: 'good', text: 'PE / PB 分位 ≤ 30% — 处于近 5 年历史低估区' },
      { tone: 'neutral', text: '30% ~ 70% — 历史中枢常态区间' },
      { tone: 'warn', text: '≥ 75% — 处于近 5 年高位，需防杀估值' },
    ],
  },
  shareholder_count: {
    titleCn: 'A 股股东户数与筹码集中度',
    titleEn: 'A-Share Shareholder Count',
    summaryCn: 'A 股散户占比高：股东户数连续减少、户均持股金额上升，通常意味着散户离场、筹码向大资金与机构集中，后续抛压减轻。',
    rangesCn: [
      { tone: 'good', text: '连续 ≥ 2 期减少 或 1 年降幅 ≥ 12% — 筹码持续集中（利好）' },
      { tone: 'neutral', text: '环比 ±5% 以内 — 筹码结构平稳' },
      { tone: 'warn', text: '单期暴增 ≥ 12% 或 1 年增 ≥ 20% — 散户涌入接盘，警惕见顶' },
    ],
    pitfallCn: '最好与“低波筑底”结合看：低位低波 + 户数连降是最经典的机构吸筹信号。',
  },
};

interface MetricInfoButtonProps {
  metricKey: keyof typeof QUANT_METRIC_GUIDES;
  language?: Language;
  className?: string;
}

export const MetricInfoButton: React.FC<MetricInfoButtonProps> = ({
  metricKey,
  language = 'cn',
  className = '',
}) => {
  const guide = QUANT_METRIC_GUIDES[metricKey];
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>({
    top: 0,
    left: 0,
    placement: 'bottom',
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = Math.min(340, window.innerWidth - 24);
      const estimatedHeight = 250;
      const spaceBelow = window.innerHeight - rect.bottom;
      const placement: 'top' | 'bottom' =
        spaceBelow < estimatedHeight && rect.top > estimatedHeight ? 'top' : 'bottom';
      const rawLeft = rect.left + rect.width / 2 - popWidth / 2;
      const clampedLeft = Math.max(12, Math.min(rawLeft, window.innerWidth - popWidth - 12));
      const top = placement === 'bottom' ? rect.bottom + 8 : rect.top - 8;
      setCoords({ top, left: clampedLeft, placement });
    };

    updatePosition();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  if (!guide) return null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={language === 'cn' ? `查看${guide.titleCn}说明` : `Info about ${guide.titleEn}`}
        aria-expanded={open}
        className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-full text-[9.5px] font-serif font-bold border transition-colors shrink-0 ${
          open
            ? 'bg-[#0066CC] text-white border-[#0066CC]'
            : 'bg-white/90 text-[#86868B] border-[#D2D2D7] hover:text-[#0066CC] hover:border-[#0066CC]/50'
        } ${className}`}
      >
        i
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: Math.min(340, window.innerWidth - 24),
              transform: coords.placement === 'top' ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="rounded-xl bg-white border border-[#D2D2D7] shadow-[0_12px_32px_rgba(0,0,0,0.14)] p-3.5 text-left space-y-2.5 animate-in fade-in duration-100"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-[12.5px] font-semibold text-[#1D1D1F] leading-snug">
                {language === 'cn' ? guide.titleCn : guide.titleEn}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[#86868B] hover:text-[#1D1D1F] text-[13px] leading-none px-1"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <p className="text-[11.5px] text-[#48484A] leading-relaxed">{guide.summaryCn}</p>

            {guide.formulaCn && (
              <div className="rounded-lg bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1.5 text-[10.5px] text-[#1D1D1F] font-mono leading-relaxed">
                {guide.formulaCn}
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[10.5px] font-semibold text-[#86868B] uppercase tracking-wider">
                参考区间
              </div>
              <ul className="space-y-1">
                {guide.rangesCn.map((r, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-1.5 text-[11px] text-[#1D1D1F] leading-snug"
                  >
                    <span
                      className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${
                        r.tone === 'good'
                          ? 'bg-[#0E9F6E]'
                          : r.tone === 'warn'
                            ? 'bg-[#D93025]'
                            : 'bg-[#86868B]'
                      }`}
                    />
                    <span>{r.text}</span>
                  </li>
                ))}
              </ul>
            </div>

            {guide.pitfallCn && (
              <div className="rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/25 px-2.5 py-1.5 text-[10.5px] text-[#92400E] leading-relaxed">
                <span className="font-semibold">避坑：</span>
                {guide.pitfallCn}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
