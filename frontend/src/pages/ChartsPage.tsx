import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
  usePlotArea,
  useXAxisInverseScale,
  useYAxisInverseScale,
} from "recharts";
import {
  api,
  type ChartsResponse,
  type GameReport,
  type HistoryResponse2,
  type MetaResponse,
  type StudyFilters,
  type TimelineResponse,
} from "../api/client";
import { CHART, binLabel, compactNumber, compactUsd, logDomain, logTicks, zoomLogTicks } from "../lib/chartTheme";
import { formatDay, monthsBefore, parseIsoDate, tickLabel, timeTicks, toIsoDate } from "../lib/dates";
import { formatCurrency, formatInt } from "../lib/format";

interface Props {
  meta: MetaResponse;
  active: boolean;
  refreshToken: number;
  currentGame: GameReport | null;
  suggestFilters: StudyFilters | null;
  onOpenGame?: (appid: number) => void;
}

type Point = ChartsResponse["points"][number];

const axisProps = {
  stroke: CHART.axis,
  tick: { fill: CHART.subtle, fontSize: 11 },
  tickLine: false,
} as const;

/** Tooltip shell: value first (strong), label secondary; text tokens only. */
function TipBox({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{title}</div>
      {rows.map(([label, value]) => (
        <div className="chart-tooltip-row" key={label}>
          <strong>{value}</strong> <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function ChartCard(props: {
  id: string;
  title: string;
  subtitle: string;
  table: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={`panel chart-card${props.wide ? " wide" : ""}`} aria-labelledby={`${props.id}-title`}>
      <div className="chart-card-head">
        <div>
          <h2 id={`${props.id}-title`} className="chart-title">
            {props.title}
          </h2>
          <p className="chart-subtitle">{props.subtitle}</p>
        </div>
        <button
          className="ghost-button chart-table-toggle"
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((s) => !s)}
        >
          {showTable ? "Chart" : "Table"}
        </button>
      </div>
      {showTable ? <div className="chart-table-wrap">{props.table}</div> : props.children}
    </section>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className="research-table chart-table">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Dot with a 2px surface ring and a transparent hit area (default 24px). Hovering the hit area
 * enlarges and rings the dot (CSS `.chart-dot:hover`), so it is clear which game the tooltip is
 * about. */
function Dot(color: string, radius: number, opacity: number, hitRadius = 12) {
  return function DotShape(props: unknown) {
    const { cx, cy } = props as { cx?: number; cy?: number };
    if (cx === undefined || cy === undefined) return <g />;
    return (
      <g className="chart-dot">
        <circle cx={cx} cy={cy} r={hitRadius} fill="transparent" />
        <circle
          className="chart-dot-core"
          cx={cx}
          cy={cy}
          r={radius}
          fill={color}
          fillOpacity={opacity}
          stroke={CHART.surface}
          strokeWidth={radius > 3 ? 2 : 0}
        />
      </g>
    );
  };
}

function YearChips({
  years,
  value,
  onChange,
}: {
  years: number[];
  value: number[];
  onChange: (v: number[]) => void;
}) {
  return (
    <div className="chip-row" role="group" aria-label="Release years">
      {years.map((year) => {
        const on = value.includes(year);
        return (
          <button
            key={year}
            type="button"
            className={`chip${on ? " on" : ""}`}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((y) => y !== year) : [...value, year].sort())}
          >
            {year}
          </button>
        );
      })}
      <span className="chip-hint">{value.length ? "" : "all years"}</span>
    </div>
  );
}

function GameHistory({
  appid,
  refreshToken,
  asTable = false,
}: {
  appid: number | null;
  refreshToken: number;
  asTable?: boolean;
}) {
  const [history, setHistory] = useState<HistoryResponse2 | null>(null);
  useEffect(() => {
    if (appid === null) return;
    let cancelled = false;
    api
      .gameHistory(appid)
      .then((h) => !cancelled && setHistory(h))
      .catch(() => !cancelled && setHistory(null));
    return () => {
      cancelled = true;
    };
  }, [appid, refreshToken]);

  if (appid === null) {
    return <p className="settings-help">Open a game in the Suggest tab to see its review history.</p>;
  }
  if (!history) return <p className="settings-help">Loading…</p>;
  const legacy = history.points.find((p) => !p.observed_at);
  const dated = history.points
    .filter((p) => p.observed_at)
    .map((p) => ({ ...p, t: new Date(p.observed_at as string).getTime() }));
  if (asTable) {
    return (
      <DataTable
        head={["Observed", "Source", "Reviews", "Est. revenue"]}
        rows={history.points.map((p) => [
          p.observed_at ? new Date(p.observed_at).toLocaleString() : "date unknown",
          p.source === "legacy_import" ? "legacy import" : "Steam",
          formatInt(p.total_reviews),
          compactUsd(p.estimated_revenue),
        ])}
      />
    );
  }
  return (
    <>
      {legacy && (
        <p className="settings-help">
          Legacy import (date unknown): {formatInt(legacy.total_reviews)} reviews,{" "}
          {compactUsd(legacy.estimated_revenue)} estimated.
        </p>
      )}
      {!history.enough_history ? (
        <p className="settings-help" data-testid="history-empty">
          Not enough history yet - {dated.length === 0 ? "no Steam updates" : "only one Steam update"}{" "}
          for {history.name}. Each data update adds a point (Data tab).
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={dated} margin={{ top: 12, right: 24, bottom: 4, left: 8 }}>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t: number) => new Date(t).toLocaleDateString()}
              {...axisProps}
            />
            <YAxis tickFormatter={compactNumber} width={56} {...axisProps} />
            <Tooltip
              cursor={{ stroke: CHART.axis }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (typeof dated)[number] | undefined;
                if (!active || !p) return null;
                return (
                  <TipBox
                    title={new Date(p.t).toLocaleString()}
                    rows={[
                      ["reviews", formatInt(p.total_reviews)],
                      ["est. revenue", compactUsd(p.estimated_revenue)],
                    ]}
                  />
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="total_reviews"
              stroke={CHART.series1}
              strokeWidth={2}
              dot={{ r: 4, fill: CHART.series1, stroke: CHART.surface, strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </>
  );
}

type Preset = 1 | 3 | 6 | 12 | "custom";
const PRESETS: { months: 1 | 3 | 6 | 12; label: string }[] = [
  { months: 1, label: "1 month" },
  { months: 3, label: "3 months" },
  { months: 6, label: "6 months" },
  { months: 12, label: "12 months" },
];
const DAY_MS = 86_400_000;

interface TimelineScope {
  use_study_filters: boolean;
  filters: StudyFilters | null;
  include_below_threshold: boolean;
}

/** Zoomed view of the timeline: [from, to] in ms on X, [low, high] revenue on Y. */
interface Zoom {
  x: [number, number];
  y: [number, number];
}

/** Pixel -> data converters of a chart, captured by ScaleProbe (rendered inside the chart). */
interface Scales {
  x: (px: number) => unknown;
  y: (px: number) => unknown;
  area: { x: number; y: number; width: number; height: number };
}

function ScaleProbe({ targetRef }: { targetRef: RefObject<Scales | null> }) {
  const x = useXAxisInverseScale();
  const y = useYAxisInverseScale();
  const area = usePlotArea();
  useEffect(() => {
    targetRef.current = x && y && area ? { x, y, area } : null;
  });
  return null;
}

/** Drag box in pixels relative to the chart's SVG. */
interface DragBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MIN_DRAG_PX = 8;
// Smaller hit areas than the other scatters: release dates cluster, and a big hit area makes
// neighbours steal the hover.
const TIMELINE_GAME_DOT = Dot(CHART.series1, 3.5, 0.6, 7);
const TIMELINE_STUDY_DOT = Dot(CHART.series2, 5, 1, 8);

/** Recent releases: each game on its exact Steam release date, estimated revenue on a log axis.
 * Its own time window (default: the last 3 months) replaces the page's year chips. */
function ReleaseTimeline({
  scope,
  active,
  refreshToken,
  onOpenGame,
}: {
  scope: TimelineScope;
  active: boolean;
  refreshToken: number;
  onOpenGame?: (appid: number) => void;
}) {
  const [preset, setPreset] = useState<Preset>(3);
  const [range, setRange] = useState(() => {
    const today = new Date();
    return { start: toIsoDate(monthsBefore(today, 3)), end: toIsoDate(today) };
  });
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [error, setError] = useState("");
  const [showTable, setShowTable] = useState(false);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [drag, setDrag] = useState<DragBox | null>(null);
  // Where the button went down; a drag only starts once the mouse moves (a click opens a dot).
  const press = useRef<{ x: number; y: number } | null>(null);
  const scales = useRef<Scales | null>(null);

  const startDate = parseIsoDate(range.start);
  const endDate = parseIsoDate(range.end);
  const rangeError =
    !startDate || !endDate ? "Enter both dates." : startDate > endDate ? "The start date is after the end date." : "";

  const choosePreset = (months: 1 | 3 | 6 | 12) => {
    const today = new Date();
    setPreset(months);
    setRange({ start: toIsoDate(monthsBefore(today, months)), end: toIsoDate(today) });
  };
  const setDay = (key: "start" | "end", value: string) => {
    setPreset("custom");
    setRange((r) => ({ ...r, [key]: value }));
  };

  useEffect(() => {
    if (!active || rangeError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .timeline({ ...scope, start: range.start, end: range.end }, controller.signal)
        .then((r) => {
          setData(r);
          setZoom(null); // new data, new extent
          setError("");
        })
        .catch((e: unknown) => {
          if (!(e instanceof DOMException)) setError("Could not load the release timeline.");
        });
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [scope, range, rangeError, active, refreshToken]);

  const view = useMemo(() => {
    const points = (data?.points ?? []).map((p) => ({ ...p, t: parseIsoDate(p.release_date)?.getTime() ?? 0 }));
    const plotted = points.filter((p) => p.revenue > 0);
    const values = plotted.map((p) => p.revenue);
    const start = data ? parseIsoDate(data.start) : null;
    const end = data ? parseIsoDate(data.end) : null;
    const full = start && end ? ([start.getTime(), end.getTime() + DAY_MS - 1] as [number, number]) : null;
    const visible = zoom
      ? plotted.filter(
          (p) => p.t >= zoom.x[0] && p.t <= zoom.x[1] && p.revenue >= zoom.y[0] && p.revenue <= zoom.y[1],
        )
      : plotted;
    const fullTicks = values.length ? logTicks(Math.min(...values), Math.max(...values)) : [];
    const domain = zoom ? zoom.x : full;
    const spanDays = domain ? (domain[1] - domain[0]) / DAY_MS : 0;
    return {
      points,
      games: visible.filter((p) => !p.in_studies),
      studies: visible.filter((p) => p.in_studies),
      visibleCount: visible.length,
      zero: points.length - plotted.length,
      revenueTicks: zoom ? zoomLogTicks(zoom.y[0], zoom.y[1]) : fullTicks,
      yDomain: zoom ? zoom.y : logDomain(fullTicks),
      domain,
      ticks: domain ? timeTicks(new Date(domain[0]), new Date(domain[1])) : [],
      spanDays,
    };
  }, [data, zoom]);

  /** Mouse position relative to the chart's SVG (the coordinate space of the scales). */
  const svgPoint = (e: MouseEvent<HTMLDivElement>) => {
    // The chart wrapper starts where the chart SVG starts (legend icons are SVGs too).
    const svg = e.currentTarget.querySelector(".recharts-wrapper");
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const startDrag = (e: MouseEvent<HTMLDivElement>) => {
    const s = scales.current;
    const at = svgPoint(e);
    if (e.button !== 0 || !s || !at) return;
    const { area } = s;
    if (at.x < area.x || at.x > area.x + area.width || at.y < area.y || at.y > area.y + area.height) return;
    e.preventDefault(); // no text selection while dragging
    press.current = at;
  };
  const moveDrag = (e: MouseEvent<HTMLDivElement>) => {
    const s = scales.current;
    const at = svgPoint(e);
    const from = press.current;
    if (!from || !s || !at) return;
    if (!drag && Math.hypot(at.x - from.x, at.y - from.y) < MIN_DRAG_PX) return;
    const { area } = s;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    setDrag({
      x0: from.x,
      y0: from.y,
      x1: clamp(at.x, area.x, area.x + area.width),
      y1: clamp(at.y, area.y, area.y + area.height),
    });
  };
  const endDrag = () => {
    const s = scales.current;
    const box = drag;
    press.current = null;
    if (box) setDrag(null);
    if (!box || !s || Math.abs(box.x1 - box.x0) < MIN_DRAG_PX) return; // a click, not a drag
    const xs = [Number(s.x(box.x0)), Number(s.x(box.x1))].sort((a, b) => a - b) as [number, number];
    // A flat drag zooms the time axis only and keeps the current revenue range.
    const flat = Math.abs(box.y1 - box.y0) < MIN_DRAG_PX;
    const ys = flat
      ? (Array.isArray(view.yDomain) && typeof view.yDomain[0] === "number"
          ? (view.yDomain as [number, number])
          : null)
      : ([Number(s.y(box.y0)), Number(s.y(box.y1))].sort((a, b) => a - b) as [number, number]);
    if (!ys || xs.some((v) => !Number.isFinite(v)) || ys.some((v) => !(v > 0))) return;
    setZoom({ x: xs, y: ys });
  };
  type TimelineDot = (typeof view.points)[number];

  const tip = ({ active: on, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
    const p = payload?.[0]?.payload as TimelineDot | undefined;
    if (!on || !p) return null;
    return (
      <TipBox
        title={`${p.name}${p.in_studies ? " · in Studies" : ""}`}
        rows={[
          ["released", formatDay(p.release_date)],
          ["reviews", formatInt(p.reviews)],
          ["price", formatCurrency(p.price)],
          ["positive", `${p.score.toFixed(1)}%`],
          ["est. revenue", compactUsd(p.revenue)],
        ]}
      />
    );
  };
  const open = (p: unknown) => {
    const point = (p as { payload?: TimelineDot } | undefined)?.payload;
    if (point && onOpenGame) onOpenGame(point.appid);
  };

  const notes: string[] = [];
  if (data) {
    notes.push(
      `${formatInt(data.points_total)} games released ${formatDay(data.start)} – ${formatDay(data.end)}`,
    );
    if (data.points.length < data.points_total)
      notes.push(`showing ${formatInt(data.points.length)} (Studies always shown)`);
    if (view.zero) notes.push(`${formatInt(view.zero)} with $0 est. revenue not plotted`);
    if (zoom) notes.push(`zoomed in: ${formatInt(view.visibleCount)} in view`);
  }

  return (
    <section className="panel chart-card wide" aria-labelledby="chart-timeline-title" data-testid="release-timeline">
      <div className="chart-card-head">
        <div>
          <h2 id="chart-timeline-title" className="chart-title">
            Recent releases: estimated revenue by release date
          </h2>
          <p className="chart-subtitle">
            Each dot is a game on its Steam release date · log revenue scale · hover for details, click to
            open it · drag a box to zoom in
          </p>
        </div>
        <button
          className="ghost-button chart-table-toggle"
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((s) => !s)}
        >
          {showTable ? "Chart" : "Table"}
        </button>
      </div>

      <div className="timeline-controls" role="group" aria-label="Release date range">
        <div className="chip-row">
          {PRESETS.map((p) => (
            <button
              key={p.months}
              type="button"
              className={`chip${preset === p.months ? " on" : ""}`}
              aria-pressed={preset === p.months}
              onClick={() => choosePreset(p.months)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="settings-check">
          From
          <input
            type="date"
            className="date-input"
            aria-label="Released from"
            value={range.start}
            max={range.end || undefined}
            onChange={(e) => setDay("start", e.target.value)}
          />
        </label>
        <label className="settings-check">
          To
          <input
            type="date"
            className="date-input"
            aria-label="Released until"
            value={range.end}
            min={range.start || undefined}
            onChange={(e) => setDay("end", e.target.value)}
          />
        </label>
        {zoom && !showTable && (
          <button className="ghost-button" type="button" onClick={() => setZoom(null)}>
            Reset zoom
          </button>
        )}
      </div>

      {(rangeError || error) && (
        <p className="settings-warning" role="alert">
          {rangeError || error}
        </p>
      )}
      {data && (
        <p className="settings-help" data-testid="timeline-summary">
          {notes.join(" · ")}
          {data.undated_count > 0 &&
            ` · ${formatInt(data.undated_count)} games from these years have no exact release date (the legacy data has the year only; a Data-tab update adds it)`}
        </p>
      )}

      {data && data.points_total === 0 ? (
        <p className="settings-help" data-testid="timeline-empty">
          No games with an exact release date in this range and scope. Release dates come from Steam
          data updates (Data tab).
        </p>
      ) : showTable ? (
        <div className="chart-table-wrap">
          <DataTable
            head={["Released", "Game", "Reviews", "Positive", "Price", "Est. revenue", "In Studies"]}
            rows={view.points
              .slice()
              .sort((a, b) => b.t - a.t || b.revenue - a.revenue) // newest first
              .slice(0, 500)
              .map((p) => [
                formatDay(p.release_date),
                onOpenGame ? (
                  <button
                    className="link-button"
                    type="button"
                    title="Open this game in the Suggest tab"
                    onClick={() => onOpenGame(p.appid)}
                  >
                    {p.name}
                  </button>
                ) : (
                  p.name
                ),
                formatInt(p.reviews),
                `${p.score.toFixed(1)}%`,
                formatCurrency(p.price),
                compactUsd(p.revenue),
                p.in_studies ? "yes" : "",
              ])}
          />
        </div>
      ) : (
        view.domain && (
          <div
            className={`timeline-zoom${drag ? " dragging" : ""}`}
            data-testid="timeline-chart"
            onMouseDown={startDrag}
            onMouseMove={moveDrag}
            onMouseUp={endDrag}
            onMouseLeave={endDrag}
            onDoubleClick={() => setZoom(null)}
          >
          <ResponsiveContainer width="100%" height={380}>
            <ScatterChart margin={{ top: 16, right: 24, bottom: 8, left: 8 }}>
              <ScaleProbe targetRef={scales} />
              <CartesianGrid stroke={CHART.grid} />
              <XAxis
                type="number"
                dataKey="t"
                name="Released"
                scale="time"
                domain={view.domain}
                ticks={view.ticks}
                tickFormatter={(t: number) => tickLabel(t, view.spanDays)}
                allowDataOverflow
                {...axisProps}
              />
              <YAxis
                type="number"
                dataKey="revenue"
                name="Est. revenue"
                scale="log"
                domain={view.yDomain}
                ticks={view.revenueTicks}
                tickFormatter={compactUsd}
                allowDataOverflow
                width={60}
                {...axisProps}
              />
              <ZAxis range={[40, 40]} />
              {!drag && <Tooltip cursor={false} content={tip} isAnimationActive={false} />}
              <Legend wrapperStyle={{ color: CHART.muted, fontSize: 12 }} />
              <Scatter name="Games" data={view.games} fill={CHART.series1} shape={TIMELINE_GAME_DOT} onClick={open} isAnimationActive={false} />
              <Scatter name="In Studies" data={view.studies} fill={CHART.series2} shape={TIMELINE_STUDY_DOT} onClick={open} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
          {drag && (
            <div
              className="timeline-zoom-box"
              style={{
                left: Math.min(drag.x0, drag.x1),
                top: Math.min(drag.y0, drag.y1),
                width: Math.abs(drag.x1 - drag.x0),
                height: Math.abs(drag.y1 - drag.y0),
              }}
            />
          )}
          </div>
        )
      )}
    </section>
  );
}

export default function ChartsPage({
  meta,
  active,
  refreshToken,
  currentGame,
  suggestFilters,
  onOpenGame,
}: Props) {
  const [useStudyFilters, setUseStudyFilters] = useState(false);
  const [years, setYears] = useState<number[]>([]);
  const [includeBelow, setIncludeBelow] = useState(false);
  const [minTagCount, setMinTagCount] = useState("20");
  const [data, setData] = useState<ChartsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const request = useMemo(
    () => ({
      use_study_filters: useStudyFilters,
      filters: useStudyFilters ? suggestFilters : null,
      include_below_threshold: includeBelow,
      years: useStudyFilters ? [] : years,
      min_tag_count: Math.max(1, Number(minTagCount) || 20),
      tag_limit: 20,
    }),
    [useStudyFilters, suggestFilters, includeBelow, years, minTagCount],
  );
  // The timeline shares the scope controls except the year chips (it has its own date range).
  const timelineScope = useMemo(
    () => ({
      use_study_filters: useStudyFilters,
      filters: useStudyFilters ? suggestFilters : null,
      include_below_threshold: includeBelow,
    }),
    [useStudyFilters, suggestFilters, includeBelow],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      api
        .charts(request, controller.signal)
        .then((r) => {
          setData(r);
          setError("");
        })
        .catch((e: unknown) => {
          if (!(e instanceof DOMException)) setError("Could not load chart data.");
        })
        .finally(() => setLoading(false));
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [request, active, refreshToken]);

  const scatter = useMemo(() => {
    const points = data?.points ?? [];
    return {
      all: points.filter((p) => !p.in_studies && p.revenue > 0),
      studies: points.filter((p) => p.in_studies && p.revenue > 0),
      reviews: points.filter((p) => p.reviews > 0),
    };
  }, [data]);

  const revenueTicks = useMemo(() => {
    const values = [...scatter.all, ...scatter.studies].map((p) => p.revenue);
    return values.length ? logTicks(Math.min(...values), Math.max(...values)) : [];
  }, [scatter]);
  const reviewTicks = useMemo(() => {
    const values = scatter.reviews.map((p) => p.reviews);
    return values.length ? logTicks(Math.min(...values), Math.max(...values)) : [];
  }, [scatter]);

  const tags = useMemo(
    () => [...(data?.tags ?? [])].sort((a, b) => b.median_revenue - a.median_revenue),
    [data],
  );
  const bins = (data?.revenue_bins ?? []).map((b) => ({ ...b, label: binLabel(b.start, b.end) }));

  const pointTip = ({ active: on, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
    const p = payload?.[0]?.payload as Point | undefined;
    if (!on || !p) return null;
    return (
      <TipBox
        title={`${p.name} (${p.year})${p.in_studies ? " · in Studies" : ""}`}
        rows={[
          ["est. revenue", compactUsd(p.revenue)],
          ["price", formatCurrency(p.price)],
          ["reviews", formatInt(p.reviews)],
          ["positive", `${p.score.toFixed(1)}%`],
        ]}
      />
    );
  };
  const openPoint = (p: unknown) => {
    const point = (p as { payload?: Point } | undefined)?.payload;
    if (point && onOpenGame) onOpenGame(point.appid);
  };

  const scope = data?.scope_label ?? "";
  const sampled = data && data.points.length < data.points_total;
  const k = data?.kpis;

  return (
    <div className="charts-page">
      <div className="panel chart-filters" role="group" aria-label="Chart scope">
        <label className="settings-check">
          <input
            type="radio"
            name="chart-scope"
            checked={!useStudyFilters}
            onChange={() => setUseStudyFilters(false)}
          />
          Qualified catalog
        </label>
        <label className="settings-check">
          <input
            type="radio"
            name="chart-scope"
            checked={useStudyFilters}
            disabled={!suggestFilters}
            onChange={() => setUseStudyFilters(true)}
          />
          Same filters as the Suggest tab
        </label>
        {!useStudyFilters && <YearChips years={meta.years} value={years} onChange={setYears} />}
        <label className="settings-check">
          <input
            type="checkbox"
            checked={includeBelow}
            onChange={(e) => setIncludeBelow(e.target.checked)}
          />
          Include games below the floor
        </label>
        <label className="settings-check">
          Min games per tag
          <input
            className="inline-number"
            type="number"
            min={1}
            value={minTagCount}
            onChange={(e) => setMinTagCount(e.target.value)}
          />
        </label>
      </div>

      {error && (
        <p className="settings-warning" role="alert">
          {error}
        </p>
      )}

      <div className={`charts-body${loading && data ? " refetching" : ""}`}>
        {k && (
          <div className="metric-grid data-stats" data-testid="chart-kpis">
            <div className="metric stat-tile">
              <span className="metric-label">Games in scope</span>
              <span className="metric-value">{formatInt(k.count)}</span>
            </div>
            <div className="metric stat-tile">
              <span className="metric-label">Median est. revenue</span>
              <span className="metric-value green">
                {k.median_revenue === null || k.median_revenue === undefined ? "–" : compactUsd(k.median_revenue)}
              </span>
            </div>
            <div className="metric stat-tile">
              <span className="metric-label">Median price</span>
              <span className="metric-value">
                {k.median_price === null || k.median_price === undefined ? "–" : formatCurrency(k.median_price)}
              </span>
            </div>
            <div className="metric stat-tile">
              <span className="metric-label">Median reviews</span>
              <span className="metric-value">
                {k.median_reviews === null || k.median_reviews === undefined ? "–" : formatInt(Math.round(k.median_reviews))}
              </span>
            </div>
            <div className="metric stat-tile">
              <span className="metric-label">Median positive</span>
              <span className="metric-value">
                {k.median_score === null || k.median_score === undefined ? "–" : `${k.median_score.toFixed(1)}%`}
              </span>
            </div>
          </div>
        )}
        {data && (
          <p className="settings-help chart-scope" data-testid="chart-scope">
            {scope} · {formatInt(data.kpis.count)} games of {formatInt(data.catalog_total)} in the
            catalog · {data.revenue_model} · as of {new Date(data.as_of).toLocaleString()}
          </p>
        )}

        <div className="chart-grid timeline-grid">
          <ReleaseTimeline scope={timelineScope} active={active} refreshToken={refreshToken} onOpenGame={onOpenGame} />
        </div>

        {data && data.kpis.count === 0 && (
          <p className="settings-help">No games in this scope. Widen the filters above.</p>
        )}

        {data && data.kpis.count > 0 && (
          <div className="chart-grid">
            <ChartCard
              id="chart-revenue"
              title="Estimated revenue distribution"
              subtitle={`Games per revenue band (log-spaced bands) · ${formatInt(data.kpis.count)} games`}
              table={<DataTable head={["Est. revenue", "Games"]} rows={bins.map((b) => [b.label, formatInt(b.count)])} />}
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={bins} margin={{ top: 16, right: 12, bottom: 4, left: 0 }} barCategoryGap={2}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="label" interval={0} angle={-30} textAnchor="end" height={54} {...axisProps} />
                  <YAxis tickFormatter={compactNumber} width={48} allowDecimals={false} {...axisProps} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    content={({ active: on, payload }) => {
                      const b = payload?.[0]?.payload as (typeof bins)[number] | undefined;
                      if (!on || !b) return null;
                      return <TipBox title={b.label} rows={[["games", formatInt(b.count)]]} />;
                    }}
                  />
                  <Bar dataKey="count" fill={CHART.series1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              id="chart-years"
              title="Games per release year"
              subtitle="Count per year in scope; median revenue in the tooltip and table"
              table={
                <DataTable
                  head={["Year", "Games", "Median est. revenue"]}
                  rows={data.years.map((y) => [y.year, formatInt(y.count), compactUsd(y.median_revenue)])}
                />
              }
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.years} margin={{ top: 16, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="year" {...axisProps} />
                  <YAxis tickFormatter={compactNumber} width={48} allowDecimals={false} {...axisProps} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    content={({ active: on, payload }) => {
                      const y = payload?.[0]?.payload as ChartsResponse["years"][number] | undefined;
                      if (!on || !y) return null;
                      return (
                        <TipBox
                          title={String(y.year)}
                          rows={[
                            ["games", formatInt(y.count)],
                            ["median est. revenue", compactUsd(y.median_revenue)],
                          ]}
                        />
                      );
                    }}
                  />
                  <Bar dataKey="count" fill={CHART.series1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              id="chart-price"
              wide
              title="Price vs estimated revenue"
              subtitle={`Each dot is a game${sampled ? ` (showing ${formatInt(data.points.length)} of ${formatInt(data.points_total)}, Studies always shown)` : ""} · log revenue scale · click a dot to open it`}
              table={
                <DataTable
                  head={["Game", "Year", "Price", "Est. revenue", "Reviews", "In Studies"]}
                  rows={data.points
                    .slice()
                    .sort((a, b) => b.revenue - a.revenue)
                    .slice(0, 200)
                    .map((p) => [p.name, p.year, formatCurrency(p.price), compactUsd(p.revenue), formatInt(p.reviews), p.in_studies ? "yes" : ""])}
                />
              }
            >
              <ResponsiveContainer width="100%" height={340}>
                <ScatterChart margin={{ top: 16, right: 24, bottom: 8, left: 8 }}>
                  <CartesianGrid stroke={CHART.grid} />
                  <XAxis
                    type="number"
                    dataKey="price"
                    name="Price"
                    tickFormatter={(v: number) => `$${v}`}
                    domain={[0, "dataMax"]}
                    {...axisProps}
                  />
                  <YAxis
                    type="number"
                    dataKey="revenue"
                    name="Est. revenue"
                    scale="log"
                    domain={logDomain(revenueTicks)}
                    ticks={revenueTicks}
                    tickFormatter={compactUsd}
                    allowDataOverflow
                    width={60}
                    {...axisProps}
                  />
                  <ZAxis range={[40, 40]} />
                  <Tooltip cursor={false} content={pointTip} />
                  <Legend wrapperStyle={{ color: CHART.muted, fontSize: 12 }} />
                  <Scatter name="Games" data={scatter.all} fill={CHART.series1} shape={Dot(CHART.series1, 3, 0.55)} onClick={openPoint} isAnimationActive={false} />
                  <Scatter name="In Studies" data={scatter.studies} fill={CHART.series2} shape={Dot(CHART.series2, 5, 1)} onClick={openPoint} isAnimationActive={false} />
                </ScatterChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              id="chart-tags"
              wide
              title="Tags by median estimated revenue"
              subtitle={`The 20 most common tags with at least ${request.min_tag_count} games, ranked by median · sample size in brackets`}
              table={
                <DataTable
                  head={["Tag", "Games", "Median est. revenue", "Median reviews", "Median positive"]}
                  rows={tags.map((t) => [t.tag, formatInt(t.count), compactUsd(t.median_revenue), formatInt(Math.round(t.median_reviews)), `${t.median_score.toFixed(1)}%`])}
                />
              }
            >
              {tags.length === 0 ? (
                <p className="settings-help">No tag has enough games in this scope.</p>
              ) : (
                <ResponsiveContainer width="100%" height={Math.max(200, tags.length * 26 + 40)}>
                  <BarChart
                    layout="vertical"
                    data={tags.map((t) => ({ ...t, label: `${t.tag} (${formatInt(t.count)})` }))}
                    margin={{ top: 8, right: 56, bottom: 4, left: 8 }}
                    barCategoryGap={4}
                  >
                    <CartesianGrid stroke={CHART.grid} horizontal={false} />
                    <XAxis type="number" tickFormatter={compactUsd} {...axisProps} />
                    <YAxis type="category" dataKey="label" width={190} interval={0} {...axisProps} />
                    <Tooltip
                      cursor={{ fill: "rgba(255,255,255,0.04)" }}
                      content={({ active: on, payload }) => {
                        const t = payload?.[0]?.payload as ChartsResponse["tags"][number] | undefined;
                        if (!on || !t) return null;
                        return (
                          <TipBox
                            title={t.tag}
                            rows={[
                              ["median est. revenue", compactUsd(t.median_revenue)],
                              ["games", formatInt(t.count)],
                              ["median reviews", formatInt(Math.round(t.median_reviews))],
                              ["median positive", `${t.median_score.toFixed(1)}%`],
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="median_revenue"
                      fill={CHART.series1}
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                      isAnimationActive={false}
                      label={{ position: "right", fill: CHART.muted, fontSize: 11, formatter: (v: unknown) => compactUsd(Number(v)) }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              id="chart-score"
              title="Review count vs positive score"
              subtitle="Log review scale. Revenue is derived from review count, so the two are mechanically linked."
              table={
                <DataTable
                  head={["Game", "Reviews", "Positive"]}
                  rows={scatter.reviews
                    .slice()
                    .sort((a, b) => b.reviews - a.reviews)
                    .slice(0, 200)
                    .map((p) => [p.name, formatInt(p.reviews), `${p.score.toFixed(1)}%`])}
                />
              }
            >
              <ResponsiveContainer width="100%" height={280}>
                <ScatterChart margin={{ top: 16, right: 24, bottom: 8, left: 0 }}>
                  <CartesianGrid stroke={CHART.grid} />
                  <XAxis
                    type="number"
                    dataKey="reviews"
                    scale="log"
                    domain={logDomain(reviewTicks)}
                    ticks={reviewTicks}
                    tickFormatter={compactNumber}
                    allowDataOverflow
                    {...axisProps}
                  />
                  <YAxis type="number" dataKey="score" domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} {...axisProps} />
                  <ZAxis range={[30, 30]} />
                  <Tooltip cursor={false} content={pointTip} />
                  <Scatter data={scatter.reviews} shape={Dot(CHART.series1, 3, 0.5)} onClick={openPoint} isAnimationActive={false} />
                </ScatterChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              id="chart-history"
              title={`Review history${currentGame ? `: ${currentGame.name}` : ""}`}
              subtitle="Total reviews (all languages) at each Steam update of this game"
              table={<GameHistory appid={currentGame?.appid ?? null} refreshToken={refreshToken} asTable />}
            >
              <GameHistory appid={currentGame?.appid ?? null} refreshToken={refreshToken} />
            </ChartCard>
          </div>
        )}
      </div>
    </div>
  );
}
