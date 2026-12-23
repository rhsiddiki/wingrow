'use client';

import { useState, useMemo } from 'react';

export type TimeSeriesRow = {
  period?: string;      // YYYY-MM
  date_key?: string;    // YYYY-MM-DD
  month_key?: string;   // YYYY-MM
  llc_id: number;
  llc_name: string;
  order_count: number;
  total_invoice: number;
  total_expense?: number;
  total_profit: number;
};

interface LlcTimeLineChartsProps {
  monthlyData: TimeSeriesRow[];
  dailyData: TimeSeriesRow[];
  onFilterLlc?: (llcId: string) => void;
}

const LLC_COLORS: Record<string, string> = {
  'TRI STATES CONSTRUCTION LLC': '#6366f1',
  'Americare Property Solutions': '#10b981',
  'Rentafix Property Maintenance & Management LLC': '#f59e0b',
  'Kona Property Preservation': '#06b6d4',
  'Goldbrick Contracting Services': '#ec4899',
  'Credence Contracting Services Co': '#8b5cf6',
  'Prime Home Restoration': '#14b8a6',
  'Ezze Field Services Inc.': '#f97316',
  'Unassigned LLC': '#94a3b8',
};

const COLOR_PALETTE = [
  '#6366f1', '#10b981', '#f59e0b', '#06b6d4', '#ec4899',
  '#8b5cf6', '#14b8a6', '#f97316', '#3b82f6', '#e11d48',
];

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

export default function LlcTimeLineCharts({
  monthlyData,
  dailyData,
  onFilterLlc,
}: LlcTimeLineChartsProps) {
  // Mode: 'span' (Multi-Month Span, e.g. June - Nov), 'single' (Single Month Focus), 'custom' (Date Range)
  const [viewMode, setViewMode] = useState<'span' | 'single' | 'custom'>('span');

  // Month Span Preset: 'all' | 'summer' | 'recent3' | 'recent6'
  const [spanPreset, setSpanPreset] = useState<'all' | 'summer' | 'recent3' | 'recent6'>('all');

  // Selected single month for 'single' mode (e.g. '2026-10')
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-10');

  // Custom date range
  const [customFrom, setCustomFrom] = useState('2026-06-01');
  const [customTo, setCustomTo] = useState('2026-11-30');

  // Selected LLCs to display (empty set means ALL LLCs visible)
  const [hiddenLlcs, setHiddenLlcs] = useState<Set<string>>(new Set());

  // Hover state for interactive tooltip
  const [hoveredPoint, setHoveredPoint] = useState<{
    chartType: 'invoice' | 'profit';
    periodLabel: string;
    llcName: string;
    value: number;
    orderCount: number;
    x: number;
    y: number;
  } | null>(null);

  // Extract all unique LLC names
  const allLlcNames = useMemo(() => {
    const set = new Set<string>();
    monthlyData.forEach(d => { if (d.llc_name) set.add(d.llc_name); });
    dailyData.forEach(d => { if (d.llc_name) set.add(d.llc_name); });
    return Array.from(set).sort();
  }, [monthlyData, dailyData]);

  // Extract all available months from data
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    monthlyData.forEach(d => { if (d.period) set.add(d.period); });
    dailyData.forEach(d => { if (d.month_key) set.add(d.month_key); });
    const arr = Array.from(set).sort();
    return arr.length > 0 ? arr : ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  }, [monthlyData, dailyData]);

  // Get color for LLC
  const getLlcColor = (name: string, index: number) => {
    return LLC_COLORS[name] || COLOR_PALETTE[index % COLOR_PALETTE.length];
  };

  const toggleLlc = (name: string) => {
    setHiddenLlcs(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        // Prevent hiding everything
        if (next.size < allLlcNames.length - 1) {
          next.add(name);
        }
      }
      return next;
    });
  };

  const showAllLlcs = () => setHiddenLlcs(new Set());

  // Determine active periods / time buckets
  const timeBuckets = useMemo(() => {
    if (viewMode === 'single') {
      // Daily breakdown for the selected single month
      const daysSet = new Set<string>();
      dailyData
        .filter(d => (d.month_key || d.date_key?.substring(0, 7)) === selectedMonth)
        .forEach(d => { if (d.date_key) daysSet.add(d.date_key); });

      const sorted = Array.from(daysSet).sort();
      if (sorted.length === 0) {
        // Fallback default days for chosen month
        const [y, m] = selectedMonth.split('-').map(Number);
        const daysInMonth = new Date(y, m, 0).getDate();
        for (let d = 1; d <= daysInMonth; d += 3) {
          sorted.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
        }
      }
      return sorted.map(d => ({
        key: d,
        label: `${MONTH_NAMES[parseInt(d.substring(5, 7), 10) - 1]} ${parseInt(d.substring(8, 10), 10)}`,
        shortLabel: String(parseInt(d.substring(8, 10), 10)),
      }));
    }

    if (viewMode === 'custom') {
      // Filter monthly data by custom range
      const startYm = customFrom.substring(0, 7);
      const endYm = customTo.substring(0, 7);
      const months = availableMonths.filter(m => m >= startYm && m <= endYm);
      return months.map(m => {
        const parts = m.split('-');
        const monthIdx = parseInt(parts[1], 10) - 1;
        return {
          key: m,
          label: `${MONTH_NAMES[monthIdx]} '${parts[0].substring(2)}`,
          shortLabel: MONTH_NAMES[monthIdx],
        };
      });
    }

    // Default 'span': Multi-Month Span
    let months = [...availableMonths];
    if (spanPreset === 'recent3') {
      months = months.slice(-3);
    } else if (spanPreset === 'recent6') {
      months = months.slice(-6);
    } else if (spanPreset === 'summer') {
      months = months.filter(m => m.endsWith('-06') || m.endsWith('-07') || m.endsWith('-08'));
    }

    return months.map(m => {
      const parts = m.split('-');
      const monthIdx = parseInt(parts[1], 10) - 1;
      return {
        key: m,
        label: `${MONTH_NAMES[monthIdx]} '${parts[0].substring(2)}`,
        shortLabel: MONTH_NAMES[monthIdx],
      };
    });
  }, [viewMode, spanPreset, selectedMonth, customFrom, customTo, availableMonths, dailyData]);

  // Aggregate matrix: Map<LLC, Map<PeriodKey, { invoice, profit, count }>>
  const chartMatrix = useMemo(() => {
    const matrix = new Map<string, Map<string, { invoice: number; profit: number; count: number }>>();

    allLlcNames.forEach(llc => {
      const pMap = new Map<string, { invoice: number; profit: number; count: number }>();
      timeBuckets.forEach(b => pMap.set(b.key, { invoice: 0, profit: 0, count: 0 }));
      matrix.set(llc, pMap);
    });

    if (viewMode === 'single') {
      dailyData
        .filter(d => (d.month_key || d.date_key?.substring(0, 7)) === selectedMonth)
        .forEach(d => {
          if (!d.date_key || !matrix.has(d.llc_name)) return;
          const pMap = matrix.get(d.llc_name)!;
          if (pMap.has(d.date_key)) {
            const current = pMap.get(d.date_key)!;
            current.invoice += Number(d.total_invoice || 0);
            current.profit += Number(d.total_profit || 0);
            current.count += Number(d.order_count || 0);
          }
        });
    } else {
      monthlyData.forEach(d => {
        if (!d.period || !matrix.has(d.llc_name)) return;
        const pMap = matrix.get(d.llc_name)!;
        if (pMap.has(d.period)) {
          const current = pMap.get(d.period)!;
          current.invoice += Number(d.total_invoice || 0);
          current.profit += Number(d.total_profit || 0);
          current.count += Number(d.order_count || 0);
        }
      });
    }

    return matrix;
  }, [allLlcNames, timeBuckets, viewMode, selectedMonth, dailyData, monthlyData]);

  // SVG Geometry Constants
  const SVG_WIDTH = 760;
  const SVG_HEIGHT = 280;
  const PADDING = { top: 25, right: 30, bottom: 40, left: 65 };
  const CHART_INNER_W = SVG_WIDTH - PADDING.left - PADDING.right;
  const CHART_INNER_H = SVG_HEIGHT - PADDING.top - PADDING.bottom;

  // Maximum scales
  const activeLlcs = allLlcNames.filter(name => !hiddenLlcs.has(name));

  const maxInvoiceVal = useMemo(() => {
    let max = 100;
    activeLlcs.forEach(llc => {
      const pMap = chartMatrix.get(llc);
      if (!pMap) return;
      pMap.forEach(val => {
        if (val.invoice > max) max = val.invoice;
      });
    });
    // Round up to clean ceiling (e.g., 2000, 5000, 10000)
    const factor = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / factor) * factor;
  }, [activeLlcs, chartMatrix]);

  const maxProfitVal = useMemo(() => {
    let max = 100;
    activeLlcs.forEach(llc => {
      const pMap = chartMatrix.get(llc);
      if (!pMap) return;
      pMap.forEach(val => {
        if (val.profit > max) max = val.profit;
      });
    });
    const factor = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / factor) * factor;
  }, [activeLlcs, chartMatrix]);

  // Generate X, Y coordinates
  const getX = (index: number) => {
    if (timeBuckets.length <= 1) return PADDING.left + CHART_INNER_W / 2;
    return PADDING.left + (index / (timeBuckets.length - 1)) * CHART_INNER_W;
  };

  const getY = (val: number, maxVal: number) => {
    const ratio = Math.max(0, Math.min(1, val / (maxVal || 1)));
    return PADDING.top + CHART_INNER_H - ratio * CHART_INNER_H;
  };

  // Generate smooth SVG curve path string
  const generatePath = (points: { x: number; y: number }[]) => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = i > 0 ? points[i - 1] : points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = i < points.length - 2 ? points[i + 2] : p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
    return path;
  };

  // Generate closed area path for subtle gradient fill under lines
  const generateAreaPath = (points: { x: number; y: number }[]) => {
    if (points.length === 0) return '';
    const linePath = generatePath(points);
    const bottomY = PADDING.top + CHART_INNER_H;
    const lastPoint = points[points.length - 1];
    const firstPoint = points[0];
    return `${linePath} L ${lastPoint.x} ${bottomY} L ${firstPoint.x} ${bottomY} Z`;
  };

  // Render SVG Gridlines & Y-Axis Labels
  const renderGridlines = (maxVal: number) => {
    const ticks = [0, 0.25, 0.5, 0.75, 1.0];
    return ticks.map(t => {
      const y = PADDING.top + CHART_INNER_H - t * CHART_INNER_H;
      const val = Math.round(t * maxVal);
      const label = val >= 1000 ? `$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `$${val}`;

      return (
        <g key={`grid-${t}`}>
          <line
            x1={PADDING.left}
            y1={y}
            x2={PADDING.left + CHART_INNER_W}
            y2={y}
            stroke="var(--border-secondary)"
            strokeDasharray={t === 0 ? 'none' : '3,3'}
            strokeWidth={t === 0 ? '1.5' : '1'}
          />
          <text
            x={PADDING.left - 8}
            y={y + 3.5}
            textAnchor="end"
            fontSize="10.5"
            fill="var(--text-muted)"
            fontFamily="inherit"
          >
            {label}
          </text>
        </g>
      );
    });
  };

  // Render X-Axis Labels
  const renderXLabels = () => {
    return timeBuckets.map((bucket, idx) => {
      const x = getX(idx);
      const y = PADDING.top + CHART_INNER_H + 20;

      // In daily mode, skip some labels if too dense
      if (timeBuckets.length > 15 && idx % 2 !== 0 && idx !== timeBuckets.length - 1) {
        return null;
      }

      return (
        <g key={`x-label-${bucket.key}`}>
          <line
            x1={x}
            y1={PADDING.top + CHART_INNER_H}
            x2={x}
            y2={PADDING.top + CHART_INNER_H + 5}
            stroke="var(--border-secondary)"
          />
          <text
            x={x}
            y={y}
            textAnchor="middle"
            fontSize="11"
            fill="var(--text-muted)"
            fontWeight="500"
            fontFamily="inherit"
          >
            {bucket.label}
          </text>
        </g>
      );
    });
  };

  return (
    <div
      className="card"
      style={{
        marginBottom: 'var(--space-xl)',
        padding: '22px 24px',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      {/* Top Header & Time Selectors Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '18px',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '16px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
              📈 LLC Time-Series Financial Analytics
            </h3>
            <span
              className="tag"
              style={{
                fontSize: '11px',
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--accent-primary-hover)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
                fontWeight: 600,
              }}
            >
              All {allLlcNames.length} Entities View
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
            Comparative line charts tracking invoice volume and net profits over time. Toggle LLC entities or change date resolution below.
          </p>
        </div>

        {/* View Mode & Range Selectors */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Mode Switcher Tabs */}
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg-tertiary)',
              borderRadius: 'var(--radius-md)',
              padding: '3px',
              border: '1px solid var(--border-color)',
            }}
          >
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'span' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '12px', padding: '4px 10px' }}
              onClick={() => setViewMode('span')}
            >
              📅 Span of Months
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'single' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '12px', padding: '4px 10px' }}
              onClick={() => setViewMode('single')}
            >
              📆 Single Month Focus
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'custom' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '12px', padding: '4px 10px' }}
              onClick={() => setViewMode('custom')}
            >
              ⏱️ Date Range
            </button>
          </div>

          {/* Controls conditioned on viewMode */}
          {viewMode === 'span' && (
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              <select
                className="form-select form-input-sm"
                value={spanPreset}
                onChange={(e) => setSpanPreset(e.target.value as any)}
                style={{ fontSize: '12px', padding: '4px 8px', minWidth: '160px' }}
              >
                <option value="all">Full Span (Jun - Nov 2026)</option>
                <option value="summer">Summer (Jun - Aug 2026)</option>
                <option value="recent3">Past 3 Months</option>
                <option value="recent6">Past 6 Months</option>
              </select>
            </div>
          )}

          {viewMode === 'single' && (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Month:</span>
              <select
                className="form-select form-input-sm"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                style={{ fontSize: '12px', padding: '4px 10px', minWidth: '150px' }}
              >
                {availableMonths.map(m => {
                  const parts = m.split('-');
                  const monthName = MONTH_NAMES[parseInt(parts[1], 10) - 1];
                  return (
                    <option key={m} value={m}>
                      {monthName} {parts[0]}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {viewMode === 'custom' && (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input
                type="date"
                className="form-input form-input-sm"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                style={{ fontSize: '12px', width: '130px' }}
              />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>to</span>
              <input
                type="date"
                className="form-input form-input-sm"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                style={{ fontSize: '12px', width: '130px' }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Interactive LLC Entity Legend Filter Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '20px',
          background: 'var(--bg-tertiary)',
          padding: '10px 14px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-secondary)',
        }}
      >
        <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-muted)', marginRight: '4px', textTransform: 'uppercase' }}>
          Entities:
        </div>

        {allLlcNames.map((name, idx) => {
          const isHidden = hiddenLlcs.has(name);
          const color = getLlcColor(name, idx);

          return (
            <button
              key={name}
              type="button"
              onClick={() => toggleLlc(name)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: '20px',
                border: `1.5px solid ${isHidden ? 'var(--border-color)' : color}`,
                background: isHidden ? 'transparent' : `${color}18`,
                color: isHidden ? 'var(--text-muted)' : 'var(--text-primary)',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                opacity: isHidden ? 0.45 : 1,
              }}
              title={isHidden ? `Click to show ${name}` : `Click to hide ${name}`}
            >
              <span
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: isHidden ? 'var(--text-muted)' : color,
                }}
              />
              {name}
            </button>
          );
        })}

        {hiddenLlcs.size > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={showAllLlcs}
            style={{ fontSize: '11px', padding: '2px 8px', color: 'var(--accent-primary-hover)', marginLeft: 'auto' }}
          >
            Show All ({allLlcNames.length})
          </button>
        )}
      </div>

      {/* Side-by-Side Line Charts Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '22px' }}>
        {/* CHART 1: TOTAL INVOICE AMOUNT PER LLC */}
        <div
          style={{
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '18px 20px',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '16px' }}>📈</span>
                <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Total Invoice Amount per LLC
                </h4>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Gross client billing timeline ({timeBuckets[0]?.label || ''} → {timeBuckets[timeBuckets.length - 1]?.label || ''})
              </p>
            </div>
            <span
              className="tag"
              style={{
                fontSize: '11px',
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--accent-primary-hover)',
              }}
            >
              Peak: ${maxInvoiceVal.toLocaleString('en-US')}
            </span>
          </div>

          {/* SVG Line Chart */}
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              style={{ width: '100%', height: 'auto', display: 'block' }}
              onMouseLeave={() => setHoveredPoint(null)}
            >
              <defs>
                {activeLlcs.map((llc, idx) => {
                  const color = getLlcColor(llc, idx);
                  return (
                    <linearGradient
                      key={`grad-inv-${llc}`}
                      id={`grad-inv-${idx}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={color} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={color} stopOpacity="0.0" />
                    </linearGradient>
                  );
                })}
              </defs>

              {/* Gridlines */}
              {renderGridlines(maxInvoiceVal)}

              {/* Render Lines & Areas */}
              {activeLlcs.map((llc, idx) => {
                const color = getLlcColor(llc, idx);
                const pMap = chartMatrix.get(llc);
                if (!pMap) return null;

                const points = timeBuckets.map((bucket, bIdx) => {
                  const val = pMap.get(bucket.key)?.invoice || 0;
                  return {
                    x: getX(bIdx),
                    y: getY(val, maxInvoiceVal),
                    val,
                    orderCount: pMap.get(bucket.key)?.count || 0,
                    bucketLabel: bucket.label,
                  };
                });

                return (
                  <g key={`inv-series-${llc}`}>
                    {/* Area under curve */}
                    <path
                      d={generateAreaPath(points)}
                      fill={`url(#grad-inv-${idx})`}
                      stroke="none"
                    />
                    {/* Main Line */}
                    <path
                      d={generatePath(points)}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Data Points */}
                    {points.map((pt, pIdx) => (
                      <circle
                        key={`pt-inv-${llc}-${pIdx}`}
                        cx={pt.x}
                        cy={pt.y}
                        r="4.5"
                        fill="var(--bg-secondary)"
                        stroke={color}
                        strokeWidth="2.5"
                        style={{ cursor: 'pointer', transition: 'r 0.15s ease' }}
                        onMouseEnter={() => {
                          setHoveredPoint({
                            chartType: 'invoice',
                            periodLabel: pt.bucketLabel,
                            llcName: llc,
                            value: pt.val,
                            orderCount: pt.orderCount,
                            x: pt.x,
                            y: pt.y,
                          });
                        }}
                      />
                    ))}
                  </g>
                );
              })}

              {/* Interactive Scrubber Indicator on Hover */}
              {hoveredPoint && hoveredPoint.chartType === 'invoice' && (
                <g>
                  <line
                    x1={hoveredPoint.x}
                    y1={PADDING.top}
                    x2={hoveredPoint.x}
                    y2={PADDING.top + CHART_INNER_H}
                    stroke="var(--accent-primary)"
                    strokeWidth="1.5"
                    strokeDasharray="4,4"
                    opacity="0.8"
                  />
                  <circle
                    cx={hoveredPoint.x}
                    cy={hoveredPoint.y}
                    r="7"
                    fill={getLlcColor(hoveredPoint.llcName, 0)}
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                </g>
              )}

              {/* X-Axis labels */}
              {renderXLabels()}
            </svg>
          </div>
        </div>

        {/* CHART 2: TOTAL PROFIT PER LLC */}
        <div
          style={{
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '18px 20px',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '16px' }}>💵</span>
                <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Total Profit per LLC
                </h4>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Net profit timeline after contractor pay & materials ({timeBuckets[0]?.label || ''} → {timeBuckets[timeBuckets.length - 1]?.label || ''})
              </p>
            </div>
            <span
              className="tag"
              style={{
                fontSize: '11px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#10b981',
              }}
            >
              Peak: ${maxProfitVal.toLocaleString('en-US')}
            </span>
          </div>

          {/* SVG Line Chart */}
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              style={{ width: '100%', height: 'auto', display: 'block' }}
              onMouseLeave={() => setHoveredPoint(null)}
            >
              <defs>
                {activeLlcs.map((llc, idx) => {
                  const color = getLlcColor(llc, idx);
                  return (
                    <linearGradient
                      key={`grad-prof-${llc}`}
                      id={`grad-prof-${idx}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={color} stopOpacity="0.25" />
                      <stop offset="100%" stopColor={color} stopOpacity="0.0" />
                    </linearGradient>
                  );
                })}
              </defs>

              {/* Gridlines */}
              {renderGridlines(maxProfitVal)}

              {/* Render Lines & Areas */}
              {activeLlcs.map((llc, idx) => {
                const color = getLlcColor(llc, idx);
                const pMap = chartMatrix.get(llc);
                if (!pMap) return null;

                const points = timeBuckets.map((bucket, bIdx) => {
                  const val = pMap.get(bucket.key)?.profit || 0;
                  return {
                    x: getX(bIdx),
                    y: getY(val, maxProfitVal),
                    val,
                    orderCount: pMap.get(bucket.key)?.count || 0,
                    bucketLabel: bucket.label,
                  };
                });

                return (
                  <g key={`prof-series-${llc}`}>
                    {/* Area under curve */}
                    <path
                      d={generateAreaPath(points)}
                      fill={`url(#grad-prof-${idx})`}
                      stroke="none"
                    />
                    {/* Main Line */}
                    <path
                      d={generatePath(points)}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Data Points */}
                    {points.map((pt, pIdx) => (
                      <circle
                        key={`pt-prof-${llc}-${pIdx}`}
                        cx={pt.x}
                        cy={pt.y}
                        r="4.5"
                        fill="var(--bg-secondary)"
                        stroke={color}
                        strokeWidth="2.5"
                        style={{ cursor: 'pointer', transition: 'r 0.15s ease' }}
                        onMouseEnter={() => {
                          setHoveredPoint({
                            chartType: 'profit',
                            periodLabel: pt.bucketLabel,
                            llcName: llc,
                            value: pt.val,
                            orderCount: pt.orderCount,
                            x: pt.x,
                            y: pt.y,
                          });
                        }}
                      />
                    ))}
                  </g>
                );
              })}

              {/* Interactive Scrubber Indicator on Hover */}
              {hoveredPoint && hoveredPoint.chartType === 'profit' && (
                <g>
                  <line
                    x1={hoveredPoint.x}
                    y1={PADDING.top}
                    x2={hoveredPoint.x}
                    y2={PADDING.top + CHART_INNER_H}
                    stroke="#10b981"
                    strokeWidth="1.5"
                    strokeDasharray="4,4"
                    opacity="0.8"
                  />
                  <circle
                    cx={hoveredPoint.x}
                    cy={hoveredPoint.y}
                    r="7"
                    fill={getLlcColor(hoveredPoint.llcName, 0)}
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                </g>
              )}

              {/* X-Axis labels */}
              {renderXLabels()}
            </svg>
          </div>
        </div>
      </div>

      {/* Floating Tooltip Detail Box when hovering a point */}
      {hoveredPoint && (
        <div
          style={{
            marginTop: '12px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 16px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '14px',
            fontSize: '12.5px',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: getLlcColor(hoveredPoint.llcName, 0),
              }}
            />
            <strong>{hoveredPoint.llcName}</strong>
          </div>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span>📅 {hoveredPoint.periodLabel}</span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span>
            {hoveredPoint.chartType === 'invoice' ? 'Invoiced:' : 'Profit:'}{' '}
            <strong style={{ color: hoveredPoint.chartType === 'invoice' ? 'var(--accent-primary-hover)' : '#10b981' }}>
              ${Number(hoveredPoint.value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span style={{ color: 'var(--text-muted)' }}>{hoveredPoint.orderCount} work order(s)</span>
        </div>
      )}
    </div>
  );
}
