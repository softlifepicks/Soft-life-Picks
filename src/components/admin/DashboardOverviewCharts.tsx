import { useEffect, useMemo, useState } from 'react';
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
import { isProductReviewArticle } from '../../lib/articleKind';
import type { Article, Category } from '../../types/cms';
import type { AdminSection } from '../../pages/admin/AdminShell';

interface DashboardOverviewChartsProps {
  articles: Article[];
  categories: Category[];
  onNavigate?: (section: AdminSection, statusFilter?: 'published' | 'draft' | 'scheduled' | 'unpublished') => void;
}

function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains('dark'));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

const STATUS_META = {
  published: { label: 'Published', light: '#5C8A6B', dark: '#7BB08B' },
  draft: { label: 'Draft', light: '#C3A68D', dark: '#D6B89D' },
  scheduled: { label: 'Scheduled', light: '#A56572', dark: '#CC8694' },
  unpublished: { label: 'Unpublished', light: '#B8AEA4', dark: '#8C8178' },
} as const;

export function DashboardOverviewCharts({
  articles,
  categories,
  onNavigate,
}: DashboardOverviewChartsProps) {
  const isDark = useIsDarkTheme();

  const statusData = useMemo(() => {
    const counts = { published: 0, draft: 0, scheduled: 0, unpublished: 0 };
    for (const a of articles) {
      if (a.status in counts) counts[a.status] += 1;
    }
    return (Object.keys(counts) as Array<keyof typeof counts>).map((status) => ({
      status,
      name: STATUS_META[status].label,
      value: counts[status],
      color: isDark ? STATUS_META[status].dark : STATUS_META[status].light,
    }));
  }, [articles, isDark]);

  const activeStatusSlices = useMemo(
    () => statusData.filter((d) => d.value > 0),
    [statusData]
  );

  const categoryData = useMemo(() => {
    const topCats = categories.filter((c) => !c.parentSlug);
    const map = new Map<string, { name: string; reviews: number; blog: number }>();

    for (const cat of topCats) {
      map.set(cat.slug, {
        name: cat.name.length > 14 ? `${cat.name.slice(0, 12)}…` : cat.name,
        reviews: 0,
        blog: 0,
      });
    }

    for (const art of articles) {
      const slug = art.categorySlug || 'other';
      if (!map.has(slug)) {
        const pretty = slug
          .split('-')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
        map.set(slug, {
          name: pretty.length > 14 ? `${pretty.slice(0, 12)}…` : pretty,
          reviews: 0,
          blog: 0,
        });
      }
      const entry = map.get(slug)!;
      if (isProductReviewArticle(art)) {
        entry.reviews += 1;
      } else {
        entry.blog += 1;
      }
    }

    return Array.from(map.values())
      .filter((item) => item.reviews > 0 || item.blog > 0 || topCats.length <= 6)
      .slice(0, 6);
  }, [articles, categories]);

  const gridStroke = isDark ? '#3D3733' : '#EFE8E1';
  const tickFill = isDark ? '#B7AEA6' : '#7B736C';
  const tooltipStyle = {
    backgroundColor: isDark ? '#2B2623' : '#FFFFFF',
    border: `1px solid ${isDark ? '#453E39' : '#EAE1D8'}`,
    borderRadius: '10px',
    fontSize: '12px',
    color: isDark ? '#F3ECE5' : '#34312F',
    boxShadow: '0 8px 24px -12px rgba(49,45,42,0.2)',
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Status Breakdown */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-5 flex flex-col">
        <div className="flex items-start justify-between gap-2 mb-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Content Status
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Distribution across all {articles.length} {articles.length === 1 ? 'piece' : 'pieces'}
            </p>
          </div>
        </div>

        {articles.length === 0 ? (
          <div className="flex-1 min-h-[200px] flex items-center justify-center text-xs text-[#7B736C]">
            Status breakdown will appear once you add reviews or blog posts.
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center gap-5 flex-1">
            <div className="w-44 h-44 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeStatusSlices}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={72}
                    paddingAngle={activeStatusSlices.length > 1 ? 3 : 0}
                    strokeWidth={0}
                  >
                    {activeStatusSlices.map((entry) => (
                      <Cell key={entry.status} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: isDark ? '#F3ECE5' : '#34312F' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              {statusData.map((row) => {
                const pct = articles.length > 0 ? Math.round((row.value / articles.length) * 100) : 0;
                return (
                  <button
                    key={row.status}
                    type="button"
                    disabled={!onNavigate || row.value === 0}
                    onClick={() => onNavigate?.('reviews', row.status)}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg hover:bg-[#FAF7F4] disabled:hover:bg-transparent transition-colors text-left cursor-pointer disabled:cursor-default"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="text-xs font-medium text-[#34312F] truncate">
                        {row.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums text-xs">
                      <span className="font-semibold text-[#34312F]">{row.value}</span>
                      <span className="text-[#8C715B] w-9 text-right">{pct}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Content by Category */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-5 flex flex-col">
        <div className="flex items-start justify-between gap-2 mb-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Content by Category
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Product reviews vs. blog articles
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#6B645E] shrink-0 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm"
                style={{ backgroundColor: isDark ? '#CC8694' : '#A56572' }}
              />
              Reviews
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm"
                style={{ backgroundColor: isDark ? '#D6B89D' : '#C3A68D' }}
              />
              Blog
            </span>
          </div>
        </div>

        {categoryData.length === 0 ? (
          <div className="flex-1 min-h-[200px] flex items-center justify-center text-xs text-[#7B736C]">
            Add categories and articles to see distribution.
          </div>
        ) : (
          <div className="w-full h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryData}
                margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(244,232,229,0.5)' }}
                />
                <Bar
                  dataKey="reviews"
                  name="Reviews"
                  fill={isDark ? '#CC8694' : '#A56572'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                />
                <Bar
                  dataKey="blog"
                  name="Blog"
                  fill={isDark ? '#D6B89D' : '#C3A68D'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
