import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calculator,
  Check,
  Copy,
  DollarSign,
  Download,
  MousePointerClick,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { resolveAffiliateNetwork } from '../../lib/monetizationMetrics';
import type { AffiliateClick, AffiliateLink, ArticleStat, Product } from '../../types/cms';

interface AffiliateEarningsCalculatorProps {
  links: AffiliateLink[];
  products: Product[];
  articleStats: ArticleStat[];
  clicks: AffiliateClick[];
}

interface ScenarioPreset {
  id: string;
  label: string;
  ctrPct: number;
  conversionPct: number;
  commissionPct: number;
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  { id: 'conservative', label: 'Conservative', ctrPct: 3, conversionPct: 2.5, commissionPct: 3 },
  { id: 'amazon', label: 'Amazon Baseline', ctrPct: 6, conversionPct: 4, commissionPct: 4 },
  { id: 'ltk', label: 'Beauty / LTK', ctrPct: 7.5, conversionPct: 3.5, commissionPct: 10 },
  { id: 'direct', label: 'Brand Partner', ctrPct: 8, conversionPct: 4, commissionPct: 15 },
];

const GROWTH_OPTIONS = [0, 5, 10, 15] as const;

const DEFAULT_NETWORK_COMMISSION_RATES: Record<string, number> = {
  Amazon: 4,
  Sephora: 8,
  Ulta: 6,
  Target: 5,
  Walmart: 4,
  Nordstrom: 11,
  LTK: 12,
  ShopStyle: 10,
  Revolve: 10,
  Anthropologie: 8,
  Wayfair: 7,
  Etsy: 4,
  'CJ Affiliate': 8,
  ShareASale: 10,
  Impact: 12,
  Awin: 8,
  Rakuten: 7,
};

function parseProductPrice(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/\d+(?:\.\d{1,2})?/);
  if (!match) return null;
  const value = Number(match[0]);
  if (!Number.isFinite(value) || value <= 0 || value > 50_000) return null;
  return value;
}

function formatCurrency(amount: number, decimals = 0): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

const ProjectionChart = memo(function ProjectionChart({
  data,
}: {
  data: Array<{ month: string; low: number; projected: number; high: number }>;
}) {
  return (
    <div className="h-[220px] w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="slpProjFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#A56572" stopOpacity={0.28} />
              <stop offset="95%" stopColor="#A56572" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 10, fill: '#7B736C' }}
            axisLine={{ stroke: '#EAE1D8' }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: '#7B736C' }}
            axisLine={false}
            tickLine={false}
            width={58}
            tickFormatter={(v: number) =>
              v >= 1000 ? `$${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k` : `$${v}`
            }
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE1D8',
              borderRadius: '10px',
              fontSize: '11px',
              color: '#34312F',
            }}
            formatter={(val: unknown, name: unknown) => [
              formatCurrency(Number(val || 0), 2),
              name === 'projected'
                ? 'Projected'
                : name === 'high'
                ? 'Upside (+20%)'
                : 'Conservative (−20%)',
            ]}
          />
          <Area
            type="monotone"
            dataKey="high"
            stroke="#4E7D5C"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            fill="none"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="projected"
            stroke="#A56572"
            strokeWidth={2.5}
            fill="url(#slpProjFill)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="low"
            stroke="#C99A49"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            fill="none"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
});

const STORAGE_KEY = 'slp_affiliate_earnings_calc_v1';

interface SavedCalcInputs {
  monthlyViews: number;
  ctrPct: number;
  conversionPct: number;
  avgOrderValue: number;
  commissionPct: number;
  monthlyGrowthPct: number;
}

function loadSavedInputs(): Partial<SavedCalcInputs> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCalcInputs>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function AffiliateEarningsCalculator({
  links,
  products,
  articleStats,
  clicks,
}: AffiliateEarningsCalculatorProps) {
  // Derive genuine baseline metrics from the site's recorded data (no invented numbers)
  const siteBaseline = useMemo(() => {
    const totalViews = articleStats.reduce((sum, st) => sum + (st.views || 0), 0);

    const clicksByLinkId = new Map<string, number>();
    clicks.forEach((c) => {
      if (c.affiliateLinkId) {
        clicksByLinkId.set(c.affiliateLinkId, (clicksByLinkId.get(c.affiliateLinkId) || 0) + 1);
      }
    });
    const recordedClicks = Math.max(
      clicks.length,
      links.reduce((sum, l) => sum + Math.max(l.clicks || 0, clicksByLinkId.get(l.id) || 0), 0)
    );

    const observedCtrPct =
      totalViews > 0 && recordedClicks > 0
        ? Math.min(25, Math.max(0.5, Number(((recordedClicks / totalViews) * 100).toFixed(1))))
        : null;

    const prices = products
      .map((p) => parseProductPrice(p.price))
      .filter((v): v is number => v !== null);
    const avgProductPrice =
      prices.length > 0
        ? Math.min(500, Math.max(10, Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)))
        : null;

    // Network click shares from actual tracked links + click logs
    const productById = new Map<string, Product>();
    products.forEach((p) => productById.set(p.id, p));
    const networkCounts = new Map<string, number>();

    links.forEach((link) => {
      const prod = link.productId ? productById.get(link.productId) : undefined;
      const net = resolveAffiliateNetwork(link.destinationUrl, prod?.network || prod?.marketplace);
      const count = Math.max(link.clicks || 0, clicksByLinkId.get(link.id) || 0);
      networkCounts.set(net, (networkCounts.get(net) || 0) + count);
    });

    if (networkCounts.size === 0) {
      products.forEach((p) => {
        if (!p.amazonUrl) return;
        const net = resolveAffiliateNetwork(p.amazonUrl, p.network || p.marketplace);
        networkCounts.set(net, (networkCounts.get(net) || 0) + 1);
      });
    }

    const totalNetWeight = Array.from(networkCounts.values()).reduce((a, b) => a + b, 0);
    const networkShares = Array.from(networkCounts.entries())
      .map(([name, weight]) => ({
        name,
        weight,
        sharePct: totalNetWeight > 0 ? (weight / totalNetWeight) * 100 : 0,
      }))
      .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name))
      .slice(0, 6);

    return {
      totalViews,
      recordedClicks,
      observedCtrPct,
      avgProductPrice,
      pricedProductsCount: prices.length,
      networkShares,
      hasClickWeights: totalNetWeight > 0,
    };
  }, [articleStats, clicks, links, products]);

  const savedInitial = useMemo(() => loadSavedInputs(), []);

  const [monthlyViews, setMonthlyViews] = useState<number>(
    () =>
      savedInitial?.monthlyViews && savedInitial.monthlyViews >= 500
        ? savedInitial.monthlyViews
        : siteBaseline.totalViews >= 500
        ? Math.min(500_000, Math.round(siteBaseline.totalViews / 500) * 500)
        : 25_000
  );
  const [ctrPct, setCtrPct] = useState<number>(
    () => savedInitial?.ctrPct ?? siteBaseline.observedCtrPct ?? 6
  );
  const [conversionPct, setConversionPct] = useState<number>(
    () => savedInitial?.conversionPct ?? 3.5
  );
  const [avgOrderValue, setAvgOrderValue] = useState<number>(
    () => savedInitial?.avgOrderValue ?? siteBaseline.avgProductPrice ?? 65
  );
  const [commissionPct, setCommissionPct] = useState<number>(
    () => savedInitial?.commissionPct ?? 5
  );
  const [monthlyGrowthPct, setMonthlyGrowthPct] = useState<number>(
    () => savedInitial?.monthlyGrowthPct ?? 5
  );
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [networkRates, setNetworkRates] = useState<Record<string, number>>({});
  const [useBlendedRate, setUseBlendedRate] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Persist user modeling preferences locally
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          monthlyViews,
          ctrPct,
          conversionPct,
          avgOrderValue,
          commissionPct,
          monthlyGrowthPct,
        } satisfies SavedCalcInputs)
      );
    } catch {
      // Ignore quota errors
    }
  }, [avgOrderValue, commissionPct, ctrPct, conversionPct, monthlyGrowthPct, monthlyViews]);

  const getNetworkRate = useCallback(
    (name: string) =>
      networkRates[name] !== undefined
        ? networkRates[name]
        : DEFAULT_NETWORK_COMMISSION_RATES[name] ?? commissionPct,
    [commissionPct, networkRates]
  );

  const blendedCommissionPct = useMemo(() => {
    if (siteBaseline.networkShares.length === 0) return commissionPct;
    const totalShare = siteBaseline.networkShares.reduce((s, n) => s + n.sharePct, 0);
    if (totalShare <= 0) return commissionPct;
    const weighted = siteBaseline.networkShares.reduce(
      (s, n) => s + (n.sharePct / totalShare) * getNetworkRate(n.name),
      0
    );
    return Number(weighted.toFixed(2));
  }, [commissionPct, getNetworkRate, siteBaseline.networkShares]);

  const effectiveCommissionPct =
    useBlendedRate && siteBaseline.networkShares.length > 0 ? blendedCommissionPct : commissionPct;

  const projection = useMemo(() => {
    const estClicks = Math.round(monthlyViews * (ctrPct / 100));
    const estOrders = estClicks * (conversionPct / 100);
    const estGmv = estOrders * avgOrderValue;
    const monthlyEarnings = estGmv * (effectiveCommissionPct / 100);
    const monthlyLow = monthlyEarnings * 0.8;
    const monthlyHigh = monthlyEarnings * 1.2;
    const epc = estClicks > 0 ? monthlyEarnings / estClicks : 0;
    const rpm = monthlyViews > 0 ? (monthlyEarnings / monthlyViews) * 1000 : 0;

    const now = new Date();
    const chartData = Array.from({ length: 12 }, (_, idx) => {
      const d = new Date(now.getFullYear(), now.getMonth() + idx, 1);
      const label = d.toLocaleString('en-US', { month: 'short' });
      const factor = Math.pow(1 + monthlyGrowthPct / 100, idx);
      const proj = Number((monthlyEarnings * factor).toFixed(2));
      return {
        month: label,
        projected: proj,
        low: Number((proj * 0.8).toFixed(2)),
        high: Number((proj * 1.2).toFixed(2)),
      };
    });

    const annualTotal = chartData.reduce((sum, pt) => sum + pt.projected, 0);
    const annualLow = annualTotal * 0.8;
    const annualHigh = annualTotal * 1.2;

    return {
      estClicks,
      estOrders,
      estGmv,
      monthlyEarnings,
      monthlyLow,
      monthlyHigh,
      annualTotal,
      annualLow,
      annualHigh,
      epc,
      rpm,
      chartData,
    };
  }, [avgOrderValue, conversionPct, ctrPct, effectiveCommissionPct, monthlyGrowthPct, monthlyViews]);

  const handleApplyPreset = (preset: ScenarioPreset) => {
    setActivePreset(preset.id);
    setUseBlendedRate(false);
    setCtrPct(preset.ctrPct);
    setConversionPct(preset.conversionPct);
    setCommissionPct(preset.commissionPct);
  };

  const handleUseLiveBaseline = () => {
    setActivePreset(null);
    setUseBlendedRate(false);
    if (siteBaseline.totalViews > 0) {
      setMonthlyViews(Math.max(500, Math.round(siteBaseline.totalViews / 100) * 100));
    }
    if (siteBaseline.observedCtrPct !== null) {
      setCtrPct(siteBaseline.observedCtrPct);
    }
    if (siteBaseline.avgProductPrice !== null) {
      setAvgOrderValue(siteBaseline.avgProductPrice);
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      `SoftLifePicks Affiliate Earnings Projection (${new Date().toLocaleDateString()})`,
      `Assumptions: ${monthlyViews.toLocaleString()} monthly views | ${ctrPct}% CTR | ${conversionPct}% conversion | ${formatCurrency(avgOrderValue)} AOV | ${effectiveCommissionPct}% commission${monthlyGrowthPct > 0 ? ` | ${monthlyGrowthPct}% monthly traffic growth` : ''}`,
      `Est. Monthly Earnings: ${formatCurrency(projection.monthlyEarnings, 2)} (range: ${formatCurrency(projection.monthlyLow)} – ${formatCurrency(projection.monthlyHigh)})`,
      `Est. 12-Month Total: ${formatCurrency(projection.annualTotal)} (range: ${formatCurrency(projection.annualLow)} – ${formatCurrency(projection.annualHigh)})`,
      `Est. Clicks/mo: ${projection.estClicks.toLocaleString()} | Est. Orders/mo: ${projection.estOrders.toFixed(1)} | EPC: ${formatCurrency(projection.epc, 2)} | RPM: ${formatCurrency(projection.rpm, 2)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleExportCsv = () => {
    const header = ['Month', 'Conservative (-20%)', 'Projected', 'Upside (+20%)'].join(',');
    const rows = projection.chartData.map((row) =>
      [row.month, row.low.toFixed(2), row.projected.toFixed(2), row.high.toFixed(2)]
        .map(escapeCsvCell)
        .join(',')
    );
    const meta = [
      ['Assumptions', `Views: ${monthlyViews}`, `CTR: ${ctrPct}%`, `Conv: ${conversionPct}%`, `AOV: $${avgOrderValue}`, `Commission: ${effectiveCommissionPct}%`, `Growth: ${monthlyGrowthPct}%/mo`]
        .map(escapeCsvCell)
        .join(','),
    ];
    const csv = [header, ...rows, '', ...meta].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-earnings-projection-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const hasLiveBaseline =
    siteBaseline.totalViews > 0 ||
    siteBaseline.observedCtrPct !== null ||
    siteBaseline.avgProductPrice !== null;

  return (
    <section
      id="affiliate-earnings-calculator"
      className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F8F1F2] text-[#A56572] flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Affiliate Earnings Projection Calculator
            </h2>
            <p className="text-xs text-[#6B645E] mt-0.5">
              Interactive revenue modeling from click-through rate, conversion rate, average order value &amp; commission %
              {siteBaseline.totalViews > 0
                ? ` · Live recorded baseline: ${siteBaseline.totalViews.toLocaleString()} views, ${siteBaseline.recordedClicks.toLocaleString()} clicks`
                : ' · Adjust sliders below to model target scenarios'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasLiveBaseline && (
            <button
              type="button"
              onClick={handleUseLiveBaseline}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Use Live Data</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
          >
            {copiedSummary ? (
              <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#8C715B]" />
            )}
            <span>{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Presets Strip */}
      <div className="px-6 py-3 bg-[#FAF7F4]/70 border-b border-[#EFE8E1] flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mr-1">
          Scenario Presets:
        </span>
        {SCENARIO_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => handleApplyPreset(preset)}
            className={`px-3 py-1 rounded-full border font-medium transition-colors cursor-pointer ${
              activePreset === preset.id
                ? 'bg-[#A56572] text-white border-[#A56572]'
                : 'bg-white text-[#5E5751] border-[#E5DBD1] hover:border-[#A56572]'
            }`}
          >
            {preset.label}{' '}
            <span className={activePreset === preset.id ? 'opacity-85' : 'text-[#8C715B]'}>
              ({preset.commissionPct}%)
            </span>
          </button>
        ))}
      </div>

      {/* Main Content: Controls Left, Projections Right */}
      <div className="p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Input Sliders Column */}
        <div className="xl:col-span-5 space-y-4">
          {/* Monthly Views */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="calc-monthly-views" className="font-medium text-[#34312F]">
                Monthly Article Views
              </label>
              <input
                id="calc-monthly-views"
                type="number"
                min={500}
                max={2_000_000}
                step={500}
                value={monthlyViews}
                onChange={(e) => {
                  setActivePreset(null);
                  setMonthlyViews(Math.max(500, Math.min(2_000_000, Number(e.target.value) || 500)));
                }}
                className="w-28 px-2.5 py-1 text-right bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs font-semibold text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
              />
            </div>
            <input
              type="range"
              min={1000}
              max={250_000}
              step={1000}
              value={Math.min(250_000, monthlyViews)}
              onChange={(e) => {
                setActivePreset(null);
                setMonthlyViews(Number(e.target.value));
              }}
              aria-label="Monthly article views slider"
              className="w-full accent-[#A56572] cursor-pointer"
            />
          </div>

          {/* Click-Through Rate */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="calc-ctr" className="font-medium text-[#34312F]">
                Click-Through Rate (CTR)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="calc-ctr"
                  type="number"
                  min={0.1}
                  max={35}
                  step={0.1}
                  value={ctrPct}
                  onChange={(e) => {
                    setActivePreset(null);
                    setCtrPct(Math.max(0.1, Math.min(35, Number(e.target.value) || 0.1)));
                  }}
                  className="w-20 px-2.5 py-1 text-right bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs font-semibold text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
                <span className="text-[#7B736C] text-xs">%</span>
              </div>
            </div>
            <input
              type="range"
              min={0.5}
              max={25}
              step={0.1}
              value={Math.min(25, ctrPct)}
              onChange={(e) => {
                setActivePreset(null);
                setCtrPct(Number(e.target.value));
              }}
              aria-label="Click-through rate slider"
              className="w-full accent-[#A56572] cursor-pointer"
            />
          </div>

          {/* Conversion Rate */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="calc-conversion" className="font-medium text-[#34312F]">
                Merchant Conversion Rate
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="calc-conversion"
                  type="number"
                  min={0.1}
                  max={25}
                  step={0.1}
                  value={conversionPct}
                  onChange={(e) => {
                    setActivePreset(null);
                    setConversionPct(Math.max(0.1, Math.min(25, Number(e.target.value) || 0.1)));
                  }}
                  className="w-20 px-2.5 py-1 text-right bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs font-semibold text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
                <span className="text-[#7B736C] text-xs">%</span>
              </div>
            </div>
            <input
              type="range"
              min={0.5}
              max={15}
              step={0.1}
              value={Math.min(15, conversionPct)}
              onChange={(e) => {
                setActivePreset(null);
                setConversionPct(Number(e.target.value));
              }}
              aria-label="Merchant conversion rate slider"
              className="w-full accent-[#A56572] cursor-pointer"
            />
          </div>

          {/* Average Order Value */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="calc-aov" className="font-medium text-[#34312F]">
                Average Order Value (AOV)
                {siteBaseline.pricedProductsCount > 0 && (
                  <span className="ml-1 text-[10px] font-normal text-[#8C715B]">
                    (avg ${siteBaseline.avgProductPrice})
                  </span>
                )}
              </label>
              <div className="flex items-center gap-1">
                <span className="text-[#7B736C] text-xs">$</span>
                <input
                  id="calc-aov"
                  type="number"
                  min={1}
                  max={2000}
                  step={1}
                  value={avgOrderValue}
                  onChange={(e) => {
                    setActivePreset(null);
                    setAvgOrderValue(Math.max(1, Math.min(2000, Number(e.target.value) || 1)));
                  }}
                  className="w-20 px-2.5 py-1 text-right bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs font-semibold text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>
            <input
              type="range"
              min={10}
              max={500}
              step={5}
              value={Math.min(500, avgOrderValue)}
              onChange={(e) => {
                setActivePreset(null);
                setAvgOrderValue(Number(e.target.value));
              }}
              aria-label="Average order value slider"
              className="w-full accent-[#A56572] cursor-pointer"
            />
          </div>

          {/* Commission Rate */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="calc-commission" className="font-medium text-[#34312F]">
                {useBlendedRate ? 'Blended Commission Rate' : 'Commission Rate'}
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="calc-commission"
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.25}
                  disabled={useBlendedRate}
                  value={effectiveCommissionPct}
                  onChange={(e) => {
                    setActivePreset(null);
                    setCommissionPct(Math.max(0.5, Math.min(50, Number(e.target.value) || 0.5)));
                  }}
                  className="w-20 px-2.5 py-1 text-right bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs font-semibold text-[#34312F] tabular-nums disabled:opacity-65 focus:outline-none focus:border-[#A56572]"
                />
                <span className="text-[#7B736C] text-xs">%</span>
              </div>
            </div>
            <input
              type="range"
              min={1}
              max={25}
              step={0.25}
              disabled={useBlendedRate}
              value={Math.min(25, effectiveCommissionPct)}
              onChange={(e) => {
                setActivePreset(null);
                setCommissionPct(Number(e.target.value));
              }}
              aria-label="Commission rate slider"
              className="w-full accent-[#A56572] disabled:opacity-50 cursor-pointer"
            />
            {siteBaseline.networkShares.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6B645E] cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={useBlendedRate}
                  onChange={(e) => setUseBlendedRate(e.target.checked)}
                  className="accent-[#A56572]"
                />
                <span>
                  Use weighted rate from network mix ({blendedCommissionPct.toFixed(2)}%)
                </span>
              </label>
            )}
          </div>
        </div>

        {/* Output KPIs & 12-Month Chart Column */}
        <div className="xl:col-span-7 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[#F8F1F2]/70 border border-[#E6CFD4]">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-medium text-[#7D4652]">
                <span>Monthly Est.</span>
                <DollarSign className="w-3.5 h-3.5" />
              </div>
              <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
                {formatCurrency(projection.monthlyEarnings)}
              </p>
              <p className="text-[10px] text-[#7D4652] mt-0.5 tabular-nums">
                {formatCurrency(projection.monthlyLow)}–{formatCurrency(projection.monthlyHigh)}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F4F8F4] border border-[#D4E4D4]">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-medium text-[#2D5F36]">
                <span>12-Mo Total</span>
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
              <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
                {formatCurrency(projection.annualTotal)}
              </p>
              <p className="text-[10px] text-[#2D5F36] mt-0.5 tabular-nums">
                {monthlyGrowthPct > 0 ? `+${monthlyGrowthPct}%/mo growth` : 'Flat traffic'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#E8DDD4]">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-medium text-[#7B736C]">
                <span>Clicks / Mo</span>
                <MousePointerClick className="w-3.5 h-3.5 text-[#8C715B]" />
              </div>
              <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
                {projection.estClicks.toLocaleString()}
              </p>
              <p className="text-[10px] text-[#6B645E] mt-0.5 tabular-nums">
                EPC: {formatCurrency(projection.epc, 2)}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#E8DDD4]">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-medium text-[#7B736C]">
                <span>Orders / Mo</span>
                <ShoppingBag className="w-3.5 h-3.5 text-[#8C715B]" />
              </div>
              <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
                {projection.estOrders >= 100
                  ? Math.round(projection.estOrders).toLocaleString()
                  : projection.estOrders.toFixed(1)}
              </p>
              <p className="text-[10px] text-[#6B645E] mt-0.5 tabular-nums">
                RPM: {formatCurrency(projection.rpm, 2)}
              </p>
            </div>
          </div>

          {/* 12-Month Growth Projection Chart */}
          <div className="bg-[#FAF7F4]/60 border border-[#EFE8E1] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#34312F]">
                  12-Month Affiliate Revenue Trajectory
                </h3>
                <p className="text-[10px] text-[#7B736C]">
                  Dashed lines reflect ±20% seasonal sensitivity band
                </p>
              </div>
              <div className="flex items-center gap-1 text-[11px]">
                <span className="text-[#7B736C] mr-1">Growth/mo:</span>
                {GROWTH_OPTIONS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setMonthlyGrowthPct(pct)}
                    className={`px-2 py-0.5 rounded-full border font-medium tabular-nums cursor-pointer ${
                      monthlyGrowthPct === pct
                        ? 'bg-[#34312F] text-white border-[#34312F]'
                        : 'bg-white text-[#5E5751] border-[#E5DBD1] hover:border-[#A56572]'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <ProjectionChart data={projection.chartData} />
          </div>
        </div>
      </div>

      {/* Per-Network Commission Breakdown (grounded in real site networks) */}
      {siteBaseline.networkShares.length > 0 && (
        <div className="px-6 py-4 bg-[#FAF7F4]/60 border-t border-[#EFE8E1] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#34312F]">
                Commission Mix by Active Affiliate Network
              </h3>
              <p className="text-[11px] text-[#6B645E]">
                Weighted by your {siteBaseline.hasClickWeights ? 'recorded click share' : 'catalog link share'} — adjust network rates to model a blended payout ({blendedCommissionPct.toFixed(2)}%)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUseBlendedRate((v) => !v)}
              className={`px-3 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                useBlendedRate
                  ? 'bg-[#2D5F36] text-white border-[#2D5F36]'
                  : 'bg-white text-[#34312F] border-[#DFD5CA] hover:border-[#A56572]'
              }`}
            >
              {useBlendedRate ? 'Blended Rate Active' : 'Apply Blended Rate'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[540px]">
              <thead>
                <tr className="border-b border-[#EAE1D8] text-[10px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2 pr-4">Network</th>
                  <th className="py-2 px-3 text-right">Share</th>
                  <th className="py-2 px-3 text-right">Est. Clicks/mo</th>
                  <th className="py-2 px-3 text-right">Commission %</th>
                  <th className="py-2 pl-3 text-right">Projected Earnings/mo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8E1]">
                {siteBaseline.networkShares.map((net) => {
                  const rate = getNetworkRate(net.name);
                  const netClicks = Math.round(projection.estClicks * (net.sharePct / 100));
                  const netEarnings =
                    netClicks * (conversionPct / 100) * avgOrderValue * (rate / 100);
                  return (
                    <tr key={net.name}>
                      <td className="py-2 pr-4 font-medium text-[#34312F]">{net.name}</td>
                      <td className="py-2 px-3 text-right text-[#6B645E] tabular-nums">
                        {net.sharePct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-3 text-right text-[#34312F] tabular-nums">
                        {netClicks.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0.5}
                          max={50}
                          step={0.5}
                          value={rate}
                          aria-label={`${net.name} commission percentage`}
                          onChange={(e) =>
                            setNetworkRates((prev) => ({
                              ...prev,
                              [net.name]: Math.max(0.5, Math.min(50, Number(e.target.value) || 0.5)),
                            }))
                          }
                          className="w-16 px-2 py-0.5 text-right bg-white border border-[#DFD5CA] rounded text-xs tabular-nums focus:outline-none focus:border-[#A56572]"
                        />
                      </td>
                      <td className="py-2 pl-3 text-right font-semibold text-[#2D5F36] tabular-nums">
                        {formatCurrency(netEarnings, 2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
