import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, ChevronDown } from 'lucide-react';
import {
  getLocalDateKey,
  loadDailyReadingGoal,
  READING_GOAL_UPDATED_EVENT,
  type DailyReadingGoalState,
} from '../lib/readingGoal';

type RangeDays = 7 | 14;

interface DayDatum {
  dateKey: string;
  label: string;
  fullDate: string;
  minutes: number;
  goalMet: boolean;
  isToday: boolean;
  pctOfGoal: number;
}

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function buildRangeSeries(state: DailyReadingGoalState, days: RangeDays): DayDatum[] {
  const result: DayDatum[] = [];
  const today = new Date();
  const goal = Math.max(1, state.goalMinutes);

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = getLocalDateKey(d);
    const minutes = state.history[key] || 0;
    const isToday = offset === 0;
    const shortWeekday = d.toLocaleDateString('en-US', { weekday: 'short' });
    const monthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const label =
      days === 7
        ? isToday
          ? 'Today'
          : shortWeekday
        : isToday
        ? 'Now'
        : String(d.getDate());

    result.push({
      dateKey: key,
      label,
      fullDate: isToday ? `Today · ${monthDay}` : `${shortWeekday} · ${monthDay}`,
      minutes,
      goalMet: minutes >= goal,
      isToday,
      pctOfGoal: Math.round((minutes / goal) * 100),
    });
  }

  return result;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DayDatum }>;
  goalMinutes: number;
}

function ReadingHabitTooltip({ active, payload, goalMinutes }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0].payload;

  return (
    <div className="rounded-xl bg-[#FFFDFA] border border-[#E2C9C2] px-3 py-2 text-[11px] matte-shadow-sm space-y-0.5">
      <p className="font-semibold text-[#34312F]">{datum.fullDate}</p>
      <p className="text-[#5E5751] tabular-nums">
        <span className="font-semibold text-[#A56572]">{datum.minutes} min</span>
        {' / '}
        {goalMinutes} min goal
      </p>
      <p className="text-[10px] text-[#7B736C] tabular-nums">
        {datum.goalMet ? 'Goal reached' : `${datum.pctOfGoal}% of daily target`}
      </p>
    </div>
  );
}

export function WeeklyReadingChart() {
  const [goalState, setGoalState] = useState<DailyReadingGoalState>(() => loadDailyReadingGoal());
  const [range, setRange] = useState<RangeDays>(7);
  const [expanded, setExpanded] = useState(true);
  const isDark = useIsDarkMode();

  useEffect(() => {
    const sync = () => setGoalState(loadDailyReadingGoal());
    window.addEventListener(READING_GOAL_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(READING_GOAL_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const data = useMemo(() => buildRangeSeries(goalState, range), [goalState, range]);

  const stats = useMemo(() => {
    const totalMinutes = data.reduce((sum, d) => sum + d.minutes, 0);
    const activeDays = data.filter((d) => d.minutes > 0).length;
    const metDays = data.filter((d) => d.goalMet).length;
    const avgMinutes = Math.round(totalMinutes / range);
    const maxDataMinutes = data.reduce((max, d) => Math.max(max, d.minutes), 0);
    const yMax = Math.max(goalState.goalMinutes, maxDataMinutes, 10);
    // Round up cleanly to nearest 5 or 10 for uncluttered axis ticks
    const step = yMax <= 30 ? 5 : 10;
    const axisMax = Math.ceil((yMax * 1.12) / step) * step;

    return {
      totalMinutes,
      activeDays,
      metDays,
      avgMinutes,
      axisMax,
      allMet: metDays === range,
    };
  }, [data, goalState.goalMinutes, range]);

  const palette = useMemo(
    () =>
      isDark
        ? {
            goalMetBar: '#E3A3B1',
            partialBar: '#B87B86',
            emptyBar: '#352D29',
            todayStroke: '#F3EDE7',
            grid: '#332B27',
            axisText: '#ACA096',
            goalLine: '#D6B597',
            cursor: 'rgba(227, 163, 177, 0.08)',
          }
        : {
            goalMetBar: '#A56572',
            partialBar: '#D4958A',
            emptyBar: '#EAE1D6',
            todayStroke: '#34312F',
            grid: '#EFE8E1',
            axisText: '#7B736C',
            goalLine: '#8C715B',
            cursor: 'rgba(165, 101, 114, 0.07)',
          },
    [isDark]
  );

  return (
    <section
      aria-label="Weekly reading habit statistics"
      className={`mb-4 rounded-2xl border p-3.5 transition-[background-color,border-color,box-shadow] duration-300 ${
        stats.allMet
          ? 'bg-[#FAF2EE] border-[#E2C9C2] matte-shadow-xs'
          : 'bg-[#FFFDFA] border-[#EAE1D8]'
      }`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
        >
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
              stats.allMet
                ? 'bg-[#A56572] text-white badge-pulse-rose'
                : 'bg-[#F4E8E5] text-[#A56572]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.85} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B] leading-tight">
                {range === 7 ? 'Weekly Reading Habits' : '14-Day Reading Habits'}
              </p>
              {stats.allMet && (
                <span className="badge-pop-in badge-pulse-rose inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#FFFDFA] border border-[#E2C9C2] text-[9px] font-semibold uppercase tracking-wider text-[#A56572] whitespace-nowrap leading-none">
                  <span
                    aria-hidden="true"
                    className="badge-ping-dot w-1.5 h-1.5 rounded-full bg-[#A56572] text-[#A56572]"
                  />
                  <span>Perfect</span>
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-[#34312F] tabular-nums truncate">
              {stats.totalMinutes} min{' '}
              <span className="font-normal text-[#7B736C]">
                · {stats.avgMinutes}m/day avg · {stats.metDays}/{range} goals
              </span>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {expanded && (
            <div
              role="group"
              aria-label="Chart date range"
              className="inline-flex items-center p-0.5 rounded-full bg-[#F4ECE7] border border-[#E8DDD4]"
            >
              {([7, 14] as RangeDays[]).map((days) => {
                const active = range === days;
                return (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRange(days)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#FFFDFA] text-[#34312F] matte-shadow-xs'
                        : 'text-[#6B645E] hover:text-[#34312F]'
                    }`}
                  >
                    {days}d
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse reading statistics chart' : 'Expand reading statistics chart'}
            className="p-1 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                expanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Smooth Accordion Chart Panel */}
      <div
        className="drawer-accordion"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="drawer-accordion-inner">
          <div className="pt-3 mt-2.5 border-t border-[#F0E8E0] space-y-2.5">
            {/* Recharts BarChart */}
            <div className="w-full h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  key={range}
                  data={data}
                  margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
                  barCategoryGap={range === 7 ? '26%' : '18%'}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke={palette.grid}
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={range === 14 ? 1 : 0}
                    tick={{ fontSize: 10, fill: palette.axisText }}
                    dy={4}
                  />
                  <YAxis
                    domain={[0, stats.axisMax]}
                    axisLine={false}
                    tickLine={false}
                    tickCount={4}
                    tick={{ fontSize: 10, fill: palette.axisText }}
                  />
                  <Tooltip
                    cursor={{ fill: palette.cursor, radius: 6 }}
                    content={<ReadingHabitTooltip goalMinutes={goalState.goalMinutes} />}
                  />
                  <ReferenceLine
                    y={goalState.goalMinutes}
                    stroke={palette.goalLine}
                    strokeDasharray="4 3"
                    strokeWidth={1.25}
                  />
                  <Bar
                    dataKey="minutes"
                    radius={[5, 5, 2, 2]}
                    minPointSize={3}
                    maxBarSize={range === 7 ? 28 : 16}
                    animationDuration={450}
                    animationEasing="ease-out"
                  >
                    {data.map((entry) => {
                      const fill = entry.goalMet
                        ? palette.goalMetBar
                        : entry.minutes > 0
                        ? palette.partialBar
                        : palette.emptyBar;
                      return (
                        <Cell
                          key={entry.dateKey}
                          fill={fill}
                          stroke={entry.isToday ? palette.todayStroke : 'none'}
                          strokeWidth={entry.isToday ? 1.2 : 0}
                          strokeOpacity={entry.isToday ? 0.55 : 0}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Compact Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#7B736C]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-sm bg-[#A56572]"
                  />
                  <span>Goal met</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-sm bg-[#D4958A]"
                  />
                  <span>In progress</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="w-3 border-t border-dashed border-[#8C715B]"
                  />
                  <span className="tabular-nums">{goalState.goalMinutes}m goal</span>
                </span>
              </div>
              <span className="tabular-nums">
                {stats.activeDays}/{range} active
              </span>
            </div>

            {stats.totalMinutes === 0 && (
              <p className="text-[11px] text-[#7B736C] bg-[#F8F4F0] border border-[#EAE1D8] rounded-xl px-3 py-2 leading-relaxed">
                Complete a reading sprint or tap <strong className="font-medium text-[#34312F]">+5m</strong> above to watch your weekly progress take shape.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
