import { useState } from 'react';
import type { FxStatePayload, SimulationStrategyOutcome, Transaction } from '../../types/finance';
import { addMoney, convertAmount, roundMoney } from '../../utils/currencies';
import { formatMoney } from '../../utils/formatters';

interface CashflowChartProps {
  transactions: Transaction[];
  currency: string;
  fx?: FxStatePayload | null;
}

function buildDynamicBuckets(
  transactions: Transaction[],
  baseCurrency: string,
  fx?: FxStatePayload | null
) {
  if (transactions.length === 0) {
    return [];
  }

  const usdRates = fx?.available ? fx.usdRates : null;
  const toBase = (t: Transaction): number | null => {
    const txCode = (t.currency || baseCurrency).toUpperCase();
    if (txCode === baseCurrency.toUpperCase()) return roundMoney(t.amount);
    const conv = convertAmount(t.amount, txCode, baseCurrency, usdRates);
    return conv ? conv.converted : null;
  };

  const completed = transactions.filter((t) => t.status === 'completed');
  const upcoming = transactions.filter((t) => t.status === 'upcoming');

  const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' });
  const toLabel = (ym: string, half: 1 | 2) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, (m || 1) - 1, 1);
    const mon = Number.isNaN(d.getTime()) ? ym : monthFormat.format(d);
    return `${mon} ${half === 1 ? 'W1–2' : 'W3–4'}`;
  };

  const completedMap = new Map<string, { label: string; income: number; expense: number }>();
  for (const t of completed) {
    const baseVal = toBase(t);
    if (baseVal === null) continue;
    const ym = t.date.slice(0, 7);
    const day = Number(t.date.slice(8, 10)) || 1;
    const half: 1 | 2 = day <= 15 ? 1 : 2;
    const key = `${ym}-${half}`;
    const entry = completedMap.get(key) || { label: toLabel(ym, half), income: 0, expense: 0 };
    if (t.type === 'income') entry.income = addMoney(entry.income, baseVal);
    else entry.expense = addMoney(entry.expense, baseVal);
    completedMap.set(key, entry);
  }

  const sortedCompleted = Array.from(completedMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, val]) => val);

  const buckets = upcoming.length > 0 ? sortedCompleted.slice(-3) : sortedCompleted.slice(-4);

  if (upcoming.length > 0) {
    let upInc = 0;
    let upExp = 0;
    for (const t of upcoming) {
      const baseVal = toBase(t);
      if (baseVal === null) continue;
      if (t.type === 'income') upInc = addMoney(upInc, baseVal);
      else upExp = addMoney(upExp, baseVal);
    }
    buckets.push({
      label: 'Scheduled',
      income: upInc,
      expense: upExp,
    });
  }

  return buckets;
}

export function CashflowChart({ transactions, currency, fx }: CashflowChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const buckets = buildDynamicBuckets(transactions, currency, fx);

  if (buckets.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-sm text-slate-500">
        No transactions recorded yet. Add an entry or scan a receipt to view cashflow cadence.
      </div>
    );
  }

  const maxVal = Math.max(100, ...buckets.flatMap((b) => [b.income, b.expense]));

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-4 min-h-[20px]">
        <div className="flex items-center gap-5 text-xs text-slate-600">
          <span className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#0A0F1E]" />
            Income
          </span>
          <span className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
            Expenses
          </span>
        </div>
        {hoveredIdx !== null && buckets[hoveredIdx] && (
          <div className="text-xs font-mono tabular-nums text-slate-700">
            {buckets[hoveredIdx].label}: +{formatMoney(buckets[hoveredIdx].income, currency, true)} / -
            {formatMoney(buckets[hoveredIdx].expense, currency, true)}
          </div>
        )}
      </div>

      <div className="grid grid-cols-4 gap-3 sm:gap-5 items-end h-44 pt-4 border-b border-slate-200 pb-2">
        {buckets.map((bucket, idx) => {
          const incomeH = Math.max(4, Math.round((bucket.income / maxVal) * 130));
          const expenseH = Math.max(4, Math.round((bucket.expense / maxVal) * 130));
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={bucket.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex flex-col items-center justify-end h-full rounded-lg transition-colors px-1 ${
                isHovered ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-end gap-1.5 sm:gap-2.5 w-full justify-center">
                <div className="flex flex-col items-center gap-1">
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 hidden sm:inline">
                    {bucket.income > 0 ? formatMoney(bucket.income, currency, true) : ''}
                  </span>
                  <div
                    style={{ height: `${incomeH}px` }}
                    className="w-5 sm:w-7 rounded-t-md bg-[#0A0F1E] transition-all duration-200"
                    title={`Income: ${formatMoney(bucket.income, currency)}`}
                  />
                </div>
                <div className="flex flex-col items-center gap-1">
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 hidden sm:inline">
                    {bucket.expense > 0 ? formatMoney(bucket.expense, currency, true) : ''}
                  </span>
                  <div
                    style={{ height: `${expenseH}px` }}
                    className="w-5 sm:w-7 rounded-t-md bg-[#10B981] transition-all duration-200"
                    title={`Expenses: ${formatMoney(bucket.expense, currency)}`}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-4 gap-3 sm:gap-5 pt-2 text-center">
        {buckets.map((b) => (
          <span key={b.label} className="text-xs font-medium text-slate-500 truncate">
            {b.label}
          </span>
        ))}
      </div>
    </div>
  );
}

interface CategoryBarsProps {
  categories: Array<{ category: string; amount: number; share: number }>;
  currency: string;
}

export function CategoryBars({ categories, currency }: CategoryBarsProps) {
  if (categories.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        No expense categories recorded yet.
      </div>
    );
  }

  const barColors = [
    'bg-[#0A0F1E]',
    'bg-[#10B981]',
    'bg-[#059669]',
    'bg-slate-600',
    'bg-slate-400',
    'bg-slate-300',
  ];

  return (
    <div className="space-y-3.5">
      {categories.slice(0, 6).map((item, idx) => (
        <div key={item.category} className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-800 truncate pr-3">{item.category}</span>
            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-xs">
              <span className="text-slate-900 font-semibold">{formatMoney(item.amount, currency)}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 w-8 text-right">{item.share}%</span>
            </div>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full ${barColors[idx % barColors.length]} transition-all duration-300`}
              style={{ width: `${Math.max(4, item.share)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

interface ThreeWayChartProps {
  outcomes: SimulationStrategyOutcome[];
  currency: string;
}

const STRATEGY_COLORS: Record<SimulationStrategyOutcome['strategyKey'], string> = {
  spend_now: '#64748B',
  delay_purchase: '#0A0F1E',
  cheaper_alternative: '#10B981',
};

export function ThreeWayComparisonChart({ outcomes, currency }: ThreeWayChartProps) {
  const [hoveredStage, setHoveredStage] = useState<number | null>(null);

  if (!outcomes || outcomes.length === 0 || !outcomes[0].timeline?.length) return null;

  const stages = outcomes[0].timeline.map((t) => t.stageLabel);
  const allVals = outcomes.flatMap((o) => o.timeline.map((t) => t.balance));
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(100, ...allVals);
  const range = Math.max(100, maxVal - minVal);

  const width = 680;
  const height = 240;
  const padX = 56;
  const padY = 24;

  const getX = (i: number) =>
    padX + (i / Math.max(1, stages.length - 1)) * (width - padX * 2);
  const getY = (val: number) =>
    height - padY - ((val - minVal) / range) * (height - padY * 2);

  const activeIdx = hoveredStage ?? stages.length - 1;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {outcomes.map((o) => (
            <span key={o.strategyKey} className="inline-flex items-center gap-2">
              <span
                className="inline-block w-3 h-0.5"
                style={{ backgroundColor: STRATEGY_COLORS[o.strategyKey] }}
              />
              <span>{o.strategyLabel}</span>
            </span>
          ))}
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-700">
          {stages[activeIdx]}:{' '}
          {outcomes.map((o, idx) => (
            <span key={o.strategyKey}>
              {idx > 0 ? ' · ' : ''}
              <span style={{ color: STRATEGY_COLORS[o.strategyKey] }} className="font-semibold">
                {formatMoney(o.timeline[activeIdx]?.balance ?? 0, currency, true)}
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-56 overflow-visible"
          role="img"
          aria-label="Deterministic 3-strategy cashflow trajectory"
        >
          {[0, 0.5, 1].map((ratio) => {
            const y = padY + ratio * (height - padY * 2);
            const val = maxVal - ratio * range;
            return (
              <g key={ratio}>
                <line
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {formatMoney(val, currency, true)}
                </text>
              </g>
            );
          })}

          {minVal < 0 && (
            <line
              x1={padX}
              x2={width - padX}
              y1={getY(0)}
              y2={getY(0)}
              stroke="#FCA5A5"
              strokeWidth="1"
            />
          )}

          {outcomes.map((outcome) => {
            const d = outcome.timeline
              .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(pt.balance)}`)
              .join(' ');
            const color = STRATEGY_COLORS[outcome.strategyKey];
            return (
              <g key={outcome.strategyKey}>
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={outcome.strategyKey === 'spend_now' ? '2.2' : '2.8'}
                  strokeDasharray={outcome.strategyKey === 'spend_now' ? '5 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {outcome.timeline.map((pt, idx) => (
                  <circle
                    key={idx}
                    cx={getX(idx)}
                    cy={getY(pt.balance)}
                    r={activeIdx === idx ? 5 : 3.2}
                    fill={color}
                  />
                ))}
              </g>
            );
          })}

          {stages.map((label, idx) => {
            const x = getX(idx);
            return (
              <g
                key={label}
                onMouseEnter={() => setHoveredStage(idx)}
                onMouseLeave={() => setHoveredStage(null)}
                className="cursor-pointer"
              >
                <rect x={x - 32} y={0} width={64} height={height} fill="transparent" />
                <text
                  x={x}
                  y={height - 4}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-medium"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
