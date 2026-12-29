import { memo, useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface CategoryHealthDatum {
  slug: string;
  name: string;
  healthy: number;
  gapsOrWarning: number;
  broken: number;
  unchecked: number;
  total: number;
  readinessPct: number;
}

export interface ReadinessSliceDatum {
  name: string;
  value: number;
  color: string;
}

interface AffiliateCategoryHealthChartProps {
  categoryData: CategoryHealthDatum[];
  readinessSlices: ReadinessSliceDatum[];
  readinessPct: number;
  activeCategoryFilter: string;
  onSelectCategory?: (slug: string) => void;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #EAE1D8',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#34312F',
  boxShadow: '0 8px 24px -12px rgba(49,45,42,0.18)',
};

export const AffiliateCategoryHealthChart = memo(function AffiliateCategoryHealthChart({
  categoryData,
  readinessSlices,
  readinessPct,
  activeCategoryFilter,
  onSelectCategory,
}: AffiliateCategoryHealthChartProps) {
  const activeSlices = useMemo(
    () => readinessSlices.filter((s) => s.value > 0),
    [readinessSlices]
  );

  if (categoryData.length === 0) {
    return null;
  }

  return (
    <div className="px-6 pb-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Stacked Bar Chart: Healthy vs Gaps/Warn vs Broken vs Unchecked by Category */}
      <div className="lg:col-span-8 bg-[#FAF7F4]/70 border border-[#EAE1D8] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5E5751]">
              Link Health by Category
            </h3>
            <p className="text-[11px] text-[#7B736C] mt-0.5">
              Healthy vs. warning/untagged vs. broken outbound affiliate links
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] font-medium text-[#6B645E]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#4E7D5C]" />
              <span>Healthy</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#C99A49]" />
              <span>Warn / Gap</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#B84A4A]" />
              <span>Broken</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#C9BEB4]" />
              <span>Unchecked</span>
            </span>
          </div>
        </div>

        <div className="w-full h-[210px]">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart
              data={categoryData}
              margin={{ top: 8, right: 8, left: -20, bottom: 2 }}
              barSize={categoryData.length <= 3 ? 38 : 26}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EAE1D8" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: '#5E5751' }}
                axisLine={{ stroke: '#DFD5CA' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#7B736C' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(165, 101, 114, 0.06)' }} />
              <Bar dataKey="healthy" name="Healthy" stackId="health" fill="#4E7D5C" />
              <Bar dataKey="gapsOrWarning" name="Warning / Tag Gap" stackId="health" fill="#C99A49" />
              <Bar dataKey="broken" name="Broken / Dead" stackId="health" fill="#B84A4A" />
              <Bar
                dataKey="unchecked"
                name="Unchecked"
                stackId="health"
                fill="#C9BEB4"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {onSelectCategory && categoryData.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#EAE1D8]/80 text-[11px]">
            <span className="text-[#7B736C] mr-1">Filter table:</span>
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className={`px-2.5 py-0.5 rounded-full border cursor-pointer transition-colors ${
                activeCategoryFilter === 'all'
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
              }`}
            >
              All
            </button>
            {categoryData.map((cat) => {
              const active = activeCategoryFilter === cat.slug;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => onSelectCategory(active ? 'all' : cat.slug)}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#A56572] text-white border-[#A56572]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
                  }`}
                >
                  <span>{cat.name}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-white/80' : 'text-[#8C715B]'}`}>
                    {cat.readinessPct}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Donut Chart: Overall Commission Readiness Breakdown */}
      <div className="lg:col-span-4 bg-[#FAF7F4]/70 border border-[#EAE1D8] rounded-xl p-4 flex flex-col justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5E5751]">
            Commission Readiness
          </h3>
          <p className="text-[11px] text-[#7B736C] mt-0.5">
            Share of reviews ready to earn commissions
          </p>
        </div>

        <div className="relative w-full h-[170px]">
          <ResponsiveContainer width="100%" height={170}>
            <PieChart>
              <Pie
                data={activeSlices}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={48}
                outerRadius={72}
                paddingAngle={2}
                strokeWidth={0}
              >
                {activeSlices.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={TOOLTIP_STYLE} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums leading-none">
              {readinessPct}%
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#7B736C] mt-1">
              Ready
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
          {readinessSlices.map((slice) => (
            <div key={slice.name} className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[#5E5751] truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="truncate">{slice.name}</span>
              </span>
              <span className="font-semibold text-[#34312F] tabular-nums">{slice.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
