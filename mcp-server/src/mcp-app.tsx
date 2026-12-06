import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useApp, useAutoResize, useHostStyles } from '@modelcontextprotocol/ext-apps/react';
import './styles.css';

type TimeframeKey = '1week' | '2weeks' | '1month' | '2months';
type TabKey = 'upcoming' | 'progress';

interface MuscleBalanceItem {
  muscle: string;
  sets: number;
}

interface WorkoutEntry {
  id: string;
  date: string;
}

interface TimeframeData {
  muscleBalance: MuscleBalanceItem[];
  consistency: {
    workoutDates: string[];
    totalWorkouts: number;
    workouts: WorkoutEntry[];
  };
  actualMetrics: {
    workouts: number;
    exercises: number;
    sets: number;
  };
}

interface AllTimeframeData {
  '1week': TimeframeData;
  '2weeks': TimeframeData;
  '1month': TimeframeData;
  '2months': TimeframeData;
  lastUpdated: string;
}

interface ScheduledSetDetail {
  setNumber: number;
  repsLabel: string;
  weightLabel: string;
}

interface ScheduledExercise {
  id: string;
  name: string;
  muscleGroup: string;
  description?: string;
  equipment?: string;
  primaryMuscles?: string[];
  sets: number;
  repRange: string;
  targetWeight: string;
  restSeconds: number;
  setDetails?: ScheduledSetDetail[];
}

interface UpcomingWorkout {
  id: string;
  title: string;
  focus: string[];
  scheduledLabel: string;
  estimatedMinutes: number;
  exercises: ScheduledExercise[];
}

interface ActiveSetLog {
  exerciseId: string;
  setIndex: number;
  reps: number;
  weight: string;
  completed: boolean;
}

interface ActiveWorkoutSession {
  sessionId: string;
  workoutId: string;
  title: string;
  startedAt: string;
  completedAt: string | null;
  status: 'in_progress' | 'completed';
  logs: ActiveSetLog[];
}

interface WorkoutDetail {
  id: string;
  name: string;
  date: string;
  notes?: string;
  exercises: Array<{
    name: string;
    notes?: string;
    description?: string;
    equipment?: string;
    primaryMuscles?: string[];
    sets: Array<{ weight: number | null; reps: number | null; rpe?: number | null }>;
  }>;
}

interface ExerciseInfoModalData {
  name: string;
  description?: string;
  equipment?: string;
  primaryMuscles?: string[];
  notes?: string;
}

interface StrengthTrendItem {
  name: string;
  start_e1rm: number;
  current_e1rm: number;
  delta_kg: number;
  delta_pct: number;
  points: Array<{ date: string; e1rm: number; weight?: number | null; reps?: number | null }>;
}

interface VolcPayload {
  active_tab?: TabKey;
  timeframe?: TimeframeKey;
  data_source?: 'backend' | 'unavailable';
  backend_error?: string | null;
  backend_url?: string;
  user_name?: string | null;
  upcoming_workout?: UpcomingWorkout | null;
  active_session?: ActiveWorkoutSession | null;
  dashboard?: AllTimeframeData | null;
  recent_workouts?: WorkoutDetail[];
  strength_trends?: StrengthTrendItem[];
}

const TIMEFRAME_LABELS: Array<{ key: TimeframeKey; label: string }> = [
  { key: '1week', label: '1W' },
  { key: '2weeks', label: '2W' },
  { key: '1month', label: '1M' },
  { key: '2months', label: '2M' },
];

// Precomputed 2D value-noise table for 60fps procedural lava-and-stone oil/water shader
const NOISE_TABLE = (() => {
  const arr = new Float32Array(256 * 256);
  let seed = 0x9e3779b9;
  for (let i = 0; i < arr.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    arr[i] = ((seed >>> 0) % 65536) / 65535;
  }
  return arr;
})();

function sampleNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);

  const x0 = xi & 255;
  const x1 = (xi + 1) & 255;
  const y0 = (yi & 255) << 8;
  const y1 = ((yi + 1) & 255) << 8;

  const a = NOISE_TABLE[y0 + x0];
  const b = NOISE_TABLE[y0 + x1];
  const c = NOISE_TABLE[y1 + x0];
  const d = NOISE_TABLE[y1 + x1];

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2(x: number, y: number): number {
  return sampleNoise(x, y) * 0.65 + sampleNoise(x * 2.07 + 13.7, y * 2.07 + 7.9) * 0.35;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function LavaStoneCanvas({
  active,
  pourTrigger,
  completionRatio,
  slideDurationMs,
}: {
  active: boolean;
  pourTrigger: number;
  completionRatio: number;
  slideDurationMs: number;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const pourStartRef = React.useRef<number>(performance.now());
  const ratioRef = React.useRef(completionRatio);
  const durRef = React.useRef(slideDurationMs);

  ratioRef.current = completionRatio;
  durRef.current = slideDurationMs;

  React.useEffect(() => {
    if (pourTrigger > 0) {
      pourStartRef.current = performance.now();
    }
  }, [pourTrigger]);

  React.useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 124;
    const H = 64;
    const field = new Float32Array(W * H);
    const grain = new Float32Array(W * H);
    const imgData = ctx.createImageData(W, H);
    const data = imgData.data;

    let rafId = 0;
    const tOrigin = performance.now();

    const render = (now: number) => {
      const t = (now - tOrigin) * 0.001;
      const sincePour = Math.max(0, now - pourStartRef.current);
      const pourDur = Math.max(500, durRef.current);
      const pourFrac = Math.max(0, 1 - sincePour / (pourDur * 1.15));
      // Downward viscous pour surge while sliding out from Pause/Play button
      const pourFlow = (1 - pourFrac * pourFrac * pourFrac) * 1.85;
      const comp = ratioRef.current;

      // Pass 1: Double-domain-warped immiscible oil & water scalar field
      for (let y = 0; y < H; y++) {
        const ny = (y / H) * 1.55;
        const rowOff = y * W;
        for (let x = 0; x < W; x++) {
          const nx = (x / W) * 2.95;

          const qx = fbm2(nx + t * 0.26, ny - pourFlow + t * 0.14);
          const qy = fbm2(nx + 5.2 - t * 0.21, ny + 1.4 - pourFlow * 0.85);

          const rx = fbm2(nx + 2.75 * qx + 1.7 + t * 0.16, ny + 2.75 * qy + 8.9);
          const ry = fbm2(nx + 2.75 * qx + 7.4 - t * 0.19, ny + 2.75 * qy + 2.6);

          const f = fbm2(nx + 2.35 * rx, ny + 2.35 * ry);
          field[rowOff + x] = f;
          grain[rowOff + x] = qx * 0.55 + rx * 0.45;
        }
      }

      // Orbiting specular light for liquid shimmer
      const lx = Math.cos(t * 1.35) * 0.55 - 0.35;
      const ly = Math.sin(t * 1.05) * 0.45 - 0.55;
      const lz = 0.72;
      const lLen = Math.hypot(lx, ly, lz);
      const lnx = lx / lLen;
      const lny = ly / lLen;
      const lnz = lz / lLen;

      // Travelling liquid sheen band
      const sheenPos = ((t * 0.42) % 2.2) - 0.6;
      const thresh = 0.5 - comp * 0.07;

      // Pass 2: Phase separation (basalt grey stone vs molten Volc orange lava) + 3D meniscus lighting
      for (let y = 0; y < H; y++) {
        const yPrev = Math.max(0, y - 1) * W;
        const yNext = Math.min(H - 1, y + 1) * W;
        const rowOff = y * W;
        const uy = y / H;

        for (let x = 0; x < W; x++) {
          const idx = rowOff + x;
          const f = field[idx];
          const g = grain[idx];

          const fx = field[rowOff + Math.min(W - 1, x + 1)] - field[rowOff + Math.max(0, x - 1)];
          const fy = field[yNext + x] - field[yPrev + x];

          // 3D surface normal from scalar gradient
          const sx = -fx * 11.5;
          const sy = -fy * 11.5;
          const invN = 1 / Math.hypot(sx, sy, 1);
          const normX = sx * invN;
          const normY = sy * invN;
          const normZ = invN;

          const d = f - thresh;
          // Crisp immiscible oil-vs-water meniscus boundary
          const lava = smoothstep(-0.04, 0.04, d);

          // Basalt / slate grey stone phase
          const stoneShade = Math.max(0, Math.min(1, (g - 0.22) * 1.65));
          const stoneBevel = Math.max(0, normX * -0.4 + normY * -0.5 + normZ * 0.55);
          const sr = 24 + stoneShade * 48 + stoneBevel * 22;
          const sg = 26 + stoneShade * 52 + stoneBevel * 24;
          const sb = 32 + stoneShade * 60 + stoneBevel * 29;

          // Molten orange lava phase (deep ember rim -> Volc orange -> white-gold core)
          const core = smoothstep(0.02, 0.19, d);
          const hotVein = smoothstep(0.13, 0.25, d);
          const lr = 188 + core * 67;
          const lg = 46 + core * 78 + hotVein * 82;
          const lb = 20 + core * 22 + hotVein * 48;

          let r = sr + (lr - sr) * lava;
          let gr = sg + (lg - sg) * lava;
          let b = sb + (lb - sb) * lava;

          // Surface-tension dark meniscus groove right between oil & water
          const meniscus = Math.exp(-(d * d) / 0.00095);
          const grooveMul = 1 - meniscus * 0.42;
          r *= grooveMul;
          gr *= grooveMul;
          b *= grooveMul;

          // Wet Blinn-Phong liquid specular glint along curved droplet rims
          const ndotl = Math.max(0, normX * lnx + normY * lny + normZ * lnz);
          const spec = Math.pow(ndotl, 18) * (0.45 + meniscus * 0.85);
          const ux = x / W;
          const diag = ux * 0.75 + uy * 0.45 - sheenPos;
          const sheen = Math.exp(-(diag * diag) / 0.035) * 0.22 * (0.4 + lava * 0.6);

          const specAdd = (spec + sheen) * 255;
          // Warm amber-white glint on lava, cool silver glint on stone
          r = Math.min(255, r + specAdd * (0.88 + lava * 0.12));
          gr = Math.min(255, gr + specAdd * (0.84 - lava * 0.06));
          b = Math.min(255, b + specAdd * (0.92 - lava * 0.34));

          const p = idx << 2;
          data[p] = r;
          data[p + 1] = gr;
          data[p + 2] = b;
          data[p + 3] = 255;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [active]);

  return <canvas ref={canvasRef} width={124} height={64} className="volc-lava-canvas" aria-hidden="true" />;
}

function MuscleSpiderChart({ items }: { items: MuscleBalanceItem[] }) {
  const size = 150;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 50;
  const levels = [0.25, 0.5, 0.75, 1];

  const maxSets = Math.max(1, ...items.map((i) => i.sets));
  const count = Math.max(3, items.length);

  const pointAt = (index: number, ratio: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const dataPoints = items
    .map((item, idx) => {
      const p = pointAt(idx, item.sets / maxSets);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
      <svg
        width="100%"
        viewBox={`-42 -42 ${size + 84} ${size + 84}`}
        style={{ width: '70%', maxWidth: '70%', aspectRatio: '1 / 1', height: 'auto', display: 'block', margin: '0 auto' }}
      >
      {levels.map((lvl) => {
        const ring = Array.from({ length: count }, (_, idx) => {
          const p = pointAt(idx, lvl);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }).join(' ');
        return (
          <polygon
            key={lvl}
            points={ring}
            fill="none"
            stroke="#202020"
            strokeWidth="1"
          />
        );
      })}

      {items.map((_, idx) => {
        const outer = pointAt(idx, 1);
        return (
          <line
            key={idx}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke="#202020"
            strokeWidth="1"
          />
        );
      })}

      {items.length >= 3 && (
        <polygon
          points={dataPoints}
          fill="rgba(248, 79, 62, 0.22)"
          stroke="#f84f3e"
          strokeWidth="2"
        />
      )}

      {items.map((item, idx) => {
        const p = pointAt(idx, item.sets / maxSets);
        const labelPos = pointAt(idx, 1.3);
        return (
          <g key={item.muscle}>
            <circle cx={p.x} cy={p.y} r="3" fill="#f84f3e" />
            <text
              x={labelPos.x}
              y={labelPos.y}
              fill="#888888"
              fontSize="13"
              fontWeight="500"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {item.muscle}
            </text>
          </g>
        );
      })}
      </svg>
    </div>
  );
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const TREND_COLORS = ['#f84f3e', '#30d158', '#ff8c00'];
const TIMEFRAME_WEEKS: Record<TimeframeKey, number> = {
  '1week': 1,
  '2weeks': 2,
  '1month': 4,
  '2months': 8,
};

function ConsistencyHeatmap({
  workoutDates,
  workoutsByDate,
  numWeeks,
  onSelectDate,
}: {
  workoutDates: string[];
  workoutsByDate: Map<string, WorkoutDetail[]>;
  numWeeks: number;
  onSelectDate: (date: string) => void;
}) {
  const scrollerRef = React.useRef<HTMLDivElement | null>(null);
  const [activePage, setActivePage] = React.useState(Math.max(0, numWeeks - 1));

  const activeSet = useMemo(() => new Set(workoutDates.map((d) => d.slice(0, 10))), [workoutDates]);
  const todayStr = new Date().toISOString().slice(0, 10);

  const weeks = useMemo(() => {
    const rows: Array<{
      weekOffset: number;
      days: Array<{ date: string; dayNum: number; active: boolean; isToday: boolean; isFuture: boolean; label: string }>;
    }> = [];
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    // Monday-based day index (0 = Mon .. 6 = Sun)
    const dow = (todayUtc.getUTCDay() + 6) % 7;
    const currentWeekMonday = new Date(todayUtc);
    currentWeekMonday.setUTCDate(todayUtc.getUTCDate() - dow);

    const firstWeekMonday = new Date(currentWeekMonday);
    firstWeekMonday.setUTCDate(currentWeekMonday.getUTCDate() - 7 * Math.max(0, numWeeks - 1));

    for (let w = 0; w < numWeeks; w++) {
      const days: Array<{ date: string; dayNum: number; active: boolean; isToday: boolean; isFuture: boolean; label: string }> = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(firstWeekMonday);
        cur.setUTCDate(firstWeekMonday.getUTCDate() + w * 7 + d);
        const iso = cur.toISOString().slice(0, 10);
        const dayNum = cur.getUTCDate();
        const dayWorkouts = workoutsByDate.get(iso) ?? [];
        const hasWorkout = activeSet.has(iso) || dayWorkouts.length > 0;
        const label =
          dayWorkouts.length > 0
            ? `${iso} · ${dayWorkouts.map((wk) => wk.name).join(', ')}`
            : hasWorkout
            ? `${iso} · Workout logged`
            : iso;
        days.push({
          date: iso,
          dayNum,
          active: hasWorkout,
          isToday: iso === todayStr,
          isFuture: iso > todayStr,
          label,
        });
      }
      rows.push({
        weekOffset: numWeeks - 1 - w,
        days,
      });
    }
    return rows;
  }, [activeSet, workoutsByDate, todayStr, numWeeks]);

  // Start on the current week (rightmost page) whenever numWeeks changes
  React.useEffect(() => {
    const targetIdx = Math.max(0, numWeeks - 1);
    setActivePage(targetIdx);
    const el = scrollerRef.current;
    if (el) {
      el.scrollTo({ left: targetIdx * el.clientWidth, behavior: 'auto' });
    }
  }, [numWeeks]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const clamped = Math.max(0, Math.min(weeks.length - 1, idx));
    if (clamped !== activePage) {
      setActivePage(clamped);
    }
  };

  const jumpToWeek = (idx: number) => {
    const el = scrollerRef.current;
    setActivePage(idx);
    if (el) {
      el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
    }
  };

  const currentOffset = weeks[activePage]?.weekOffset ?? 0;
  const weekLabel =
    currentOffset === 0
      ? 'This week'
      : currentOffset === 1
      ? 'Previous week'
      : `${currentOffset} weeks ago`;

  return (
    <div
      className="volc-heatmap-wrap"
      aria-label={`${numWeeks}-week swipeable workout consistency calendar`}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div className="volc-cal-meta">
        <span className="volc-cal-week-label">{weekLabel}</span>
        {weeks.length > 1 && (
          <div className="volc-cal-dots" role="tablist" aria-label="Select week">
            {weeks.map((wk, idx) => (
              <button
                key={wk.weekOffset}
                type="button"
                role="tab"
                aria-selected={idx === activePage}
                aria-label={
                  wk.weekOffset === 0
                    ? 'This week'
                    : wk.weekOffset === 1
                    ? 'Previous week'
                    : `${wk.weekOffset} weeks ago`
                }
                className={`volc-cal-dot${idx === activePage ? ' active' : ''}`}
                onClick={() => jumpToWeek(idx)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="volc-heatmap-weekdays" aria-hidden="true">
        {WEEKDAY_HEADERS.map((lbl, idx) => (
          <span key={idx} className="volc-heatmap-weekday">
            {lbl}
          </span>
        ))}
      </div>

      <div
        ref={scrollerRef}
        className="volc-cal-scroller"
        onScroll={handleScroll}
      >
        {weeks.map((wk) => (
          <div key={wk.weekOffset} className="volc-cal-page">
            <div className="volc-heatmap-row">
              {wk.days.map((cell) =>
                cell.active ? (
                  <button
                    key={cell.date}
                    type="button"
                    title={cell.label}
                    aria-label={`Open workout from ${cell.label}`}
                    className={`volc-heatmap-cell tabular active interactive${cell.isToday ? ' today' : ''}`}
                    onClick={() => onSelectDate(cell.date)}
                  >
                    {cell.dayNum}
                  </button>
                ) : (
                  <div
                    key={cell.date}
                    title={cell.label}
                    className={`volc-heatmap-cell tabular${cell.isToday ? ' today' : ''}${cell.isFuture ? ' future' : ''}`}
                  >
                    {cell.dayNum}
                  </div>
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StrengthTrendsChart({
  trends,
  onSelectExerciseInfo,
}: {
  trends: StrengthTrendItem[];
  onSelectExerciseInfo?: (name: string) => void;
}) {
  const [selectedExercise, setSelectedExercise] = useState<string | null>(null);
  const [hoveredExercise, setHoveredExercise] = useState<string | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<{
    name: string;
    date: string;
    e1rm: number;
    weight?: number | null;
    reps?: number | null;
    color: string;
  } | null>(null);

  if (!trends.length) {
    return (
      <div className="volc-chart-sub" style={{ padding: '12px 0' }}>
        Log at least two sessions of an exercise to see strength trends.
      </div>
    );
  }

  const activeExercise =
    selectedExercise && trends.some((t) => t.name === selectedExercise) ? selectedExercise : null;

  const visibleTrends = activeExercise
    ? trends
        .map((t, idx) => ({ t, color: TREND_COLORS[idx % TREND_COLORS.length] }))
        .filter((item) => item.t.name === activeExercise)
    : trends.map((t, idx) => ({ t, color: TREND_COLORS[idx % TREND_COLORS.length] }));

  const allDates = Array.from(
    new Set(visibleTrends.flatMap(({ t }) => t.points.map((p) => p.date)))
  ).sort();
  const minMs = allDates.length ? Date.parse(allDates[0]) : 0;
  const maxMs = allDates.length > 1 ? Date.parse(allDates[allDates.length - 1]) : minMs + 86_400_000;
  const spanMs = Math.max(86_400_000, maxMs - minMs);

  const allE1rms = visibleTrends.flatMap(({ t }) => t.points.map((p) => p.e1rm));
  const rawMin = Math.min(...allE1rms);
  const rawMax = Math.max(...allE1rms);
  const spanKg = Math.max(5, rawMax - rawMin);
  const minKg = Math.max(0, Math.floor(rawMin - spanKg * 0.1));
  const maxKg = Math.ceil(rawMax + spanKg * 0.1);
  const rangeKg = Math.max(1, maxKg - minKg);

  const W = 340;
  const H = 104;
  const padL = 34;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xForDate = (date: string) => padL + ((Date.parse(date) - minMs) / spanMs) * plotW;
  const yForKg = (kg: number) => padT + plotH - ((kg - minKg) / rangeKg) * plotH;

  const handleToggleExercise = (name: string) => {
    setSelectedExercise((prev) => (prev === name ? null : name));
    setSelectedPoint((prev) => (prev && prev.name !== name ? null : prev));
  };

  return (
    <div className="volc-trends-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="volc-trends-svg" role="img" aria-label="Strength trends">
        {[0, 0.5, 1].map((frac) => {
          const val = Math.round(minKg + rangeKg * frac);
          const y = yForKg(minKg + rangeKg * frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#202020"
                strokeDasharray={frac === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text x={padL - 6} y={y + 3} fill="#666666" fontSize="13" textAnchor="end">
                {val} kg
              </text>
            </g>
          );
        })}

        {allDates.length > 0 && (
          <>
            <text x={padL} y={H - 5} fill="#666666" fontSize="13" textAnchor="start">
              {allDates[0].slice(5)}
            </text>
            {allDates.length > 1 && (
              <text x={W - padR} y={H - 5} fill="#666666" fontSize="13" textAnchor="end">
                {allDates[allDates.length - 1].slice(5)}
              </text>
            )}
          </>
        )}

        {visibleTrends.map(({ t, color }) => {
          const isHighlighted = activeExercise === t.name || hoveredExercise === t.name;
          const isDimmed = hoveredExercise !== null && hoveredExercise !== t.name && !activeExercise;
          const pts = t.points.map((p) => ({
            x: xForDate(p.date),
            y: yForKg(p.e1rm),
            date: p.date,
            e1rm: p.e1rm,
            weight: p.weight ?? null,
            reps: p.reps ?? null,
          }));
          const pathD = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
          return (
            <g key={t.name} style={{ opacity: isDimmed ? 0.25 : 1, transition: 'opacity 0.15s ease' }}>
              <path
                d={pathD}
                fill="none"
                stroke={color}
                strokeWidth={isHighlighted ? 2.4 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pts.map((pt) => {
                const isPointSelected =
                  selectedPoint?.name === t.name && selectedPoint?.date === pt.date;
                const dotRadius = isPointSelected ? 7.5 : isHighlighted ? 6 : 4.5;
                return (
                  <g
                    key={`${t.name}-${pt.date}`}
                    className="volc-trend-point"
                    onClick={() =>
                      setSelectedPoint((prev) =>
                        prev && prev.name === t.name && prev.date === pt.date
                          ? null
                          : {
                              name: t.name,
                              date: pt.date,
                              e1rm: pt.e1rm,
                              weight: pt.weight,
                              reps: pt.reps,
                              color,
                            }
                      )
                    }
                  >
                    <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
                    {isPointSelected && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="11"
                        fill="none"
                        stroke={color}
                        strokeOpacity="0.4"
                        strokeWidth="1.5"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={dotRadius}
                      fill={color}
                      style={{ transition: 'r 0.14s ease' }}
                    >
                      <title>{`${t.name} · ${pt.date}: ${pt.e1rm} kg e1RM`}</title>
                    </circle>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>

      {selectedPoint && (
        <div className="volc-trend-readout volc-fade-in">
          <span className="volc-trend-dot" style={{ background: selectedPoint.color }} aria-hidden="true" />
          <button
            type="button"
            className="volc-exercise-name-btn"
            onClick={() => onSelectExerciseInfo?.(selectedPoint.name)}
          >
            {selectedPoint.name}
          </button>
          <span className="volc-trend-val tabular">{selectedPoint.date}</span>
          {selectedPoint.weight != null && selectedPoint.reps != null ? (
            <span className="volc-trend-readout-val tabular">
              {selectedPoint.weight > 0 ? `${selectedPoint.weight} kg` : 'BW'} × {selectedPoint.reps}{' '}
              <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>
                ({selectedPoint.e1rm} kg e1RM)
              </span>
            </span>
          ) : (
            <span className="volc-trend-readout-val tabular">{selectedPoint.e1rm} kg e1RM</span>
          )}
          <button
            type="button"
            className="volc-trend-readout-close"
            aria-label="Clear selected data point"
            onClick={() => setSelectedPoint(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="volc-trends-legend">
        {trends.map((t, idx) => {
          const color = TREND_COLORS[idx % TREND_COLORS.length];
          const isSelected = activeExercise === t.name;
          const isMuted = activeExercise !== null && !isSelected;
          return (
            <button
              key={t.name}
              type="button"
              className={`volc-trend-chip interactive${isSelected ? ' active' : ''}${isMuted ? ' muted' : ''}`}
              aria-pressed={isSelected}
              onClick={() => handleToggleExercise(t.name)}
              onMouseEnter={() => setHoveredExercise(t.name)}
              onMouseLeave={() => setHoveredExercise((prev) => (prev === t.name ? null : prev))}
            >
              <span className="volc-trend-dot" style={{ background: color }} aria-hidden="true" />
              <span className="volc-trend-name">{t.name}</span>
              <span className="volc-trend-val tabular">{t.current_e1rm} kg</span>
              <span className="volc-trend-delta tabular">+{t.delta_pct}%</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VolcMcpApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('upcoming');
  const [slideDir, setSlideDir] = useState<'left' | 'right' | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const swipeStartRef = React.useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);
  const [timeframe, setTimeframe] = useState<TimeframeKey>('1month');
  const [upcoming, setUpcoming] = useState<UpcomingWorkout | null>(null);
  const [session, setSession] = useState<ActiveWorkoutSession | null>(null);
  const [dashboard, setDashboard] = useState<AllTimeframeData | null>(null);
  const [dataSource, setDataSource] = useState<'backend' | 'unavailable'>('unavailable');
  const [backendError, setBackendError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutDetail[]>([]);
  const [strengthTrends, setStrengthTrends] = useState<StrengthTrendItem[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedWorkoutIdx, setSelectedWorkoutIdx] = useState(0);
  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isFinishRevealed, setIsFinishRevealed] = useState(false);
  const [keepLavaCanvasMounted, setKeepLavaCanvasMounted] = useState(false);
  const [finishRevealTick, setFinishRevealTick] = useState(0);
  const lastFinishOpenedAtRef = React.useRef<number>(0);
  const delayedFinishOpenRef = React.useRef<number | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    kind: 'success' | 'error';
    durationMs: number;
  } | null>(null);
  const [toastRemainingSec, setToastRemainingSec] = useState<number>(3);
  const [burstKeys, setBurstKeys] = useState<Record<string, number>>({});
  const [flashingExIds, setFlashingExIds] = useState<Record<string, number>>({});
  const [expandedExIds, setExpandedExIds] = useState<Record<string, boolean>>({});
  const [selectedExerciseInfo, setSelectedExerciseInfo] = useState<ExerciseInfoModalData | null>(null);

  const toggleExerciseDesc = useCallback((exId: string) => {
    setExpandedExIds((prev) => ({ ...prev, [exId]: !prev[exId] }));
  }, []);

  const triggerHaptic = useCallback((ms = 14) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore if host sandbox blocks vibration
    }
  }, []);

  const showToast = useCallback(
    (message: string, kind: 'success' | 'error' = 'success', durationMs = 3000) => {
      setToastRemainingSec(Math.ceil(durationMs / 1000));
      setToast({ id: Date.now(), message, kind, durationMs });
    },
    []
  );

  React.useEffect(() => {
    if (!toast) return;
    const started = Date.now();
    const tickId = window.setInterval(() => {
      const leftMs = Math.max(0, toast.durationMs - (Date.now() - started));
      setToastRemainingSec(Math.max(1, Math.ceil(leftMs / 1000)));
    }, 200);
    const hideId = window.setTimeout(() => setToast(null), toast.durationMs);
    return () => {
      window.clearInterval(tickId);
      window.clearTimeout(hideId);
    };
  }, [toast]);

  const applyPayload = useCallback((payload: VolcPayload | undefined) => {
    if (!payload) return;
    if (payload.active_tab) setActiveTab(payload.active_tab);
    if (payload.timeframe) setTimeframe(payload.timeframe);
    if ('upcoming_workout' in payload) setUpcoming(payload.upcoming_workout ?? null);
    if ('active_session' in payload) setSession(payload.active_session ?? null);
    if ('dashboard' in payload) setDashboard(payload.dashboard ?? null);
    if (payload.data_source) setDataSource(payload.data_source);
    if ('backend_error' in payload) setBackendError(payload.backend_error ?? null);
    if ('user_name' in payload) setUserName(payload.user_name ?? null);
    if ('recent_workouts' in payload && Array.isArray(payload.recent_workouts)) {
      setRecentWorkouts(payload.recent_workouts);
    }
    if ('strength_trends' in payload && Array.isArray(payload.strength_trends)) {
      setStrengthTrends(payload.strength_trends);
    }
  }, []);

  const { app, isConnected, error } = useApp({
    appInfo: { name: 'volc', version: '1.0.0' },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        applyPayload(result.structuredContent as VolcPayload | undefined);
      };
    },
  });

  useHostStyles(app);
  useAutoResize(app);

  // Mobile hosts report safe-area insets (notch / home indicator) via host context. Expose them as
  // CSS variables so .volc-shell can pad its content; falls back to env() for plain browsers.
  useEffect(() => {
    if (!app) return;
    const root = document.documentElement;
    const apply = (insets?: { top: number; right: number; bottom: number; left: number }) => {
      if (!insets) return;
      root.style.setProperty('--safe-top', `${insets.top}px`);
      root.style.setProperty('--safe-right', `${insets.right}px`);
      root.style.setProperty('--safe-bottom', `${insets.bottom}px`);
      root.style.setProperty('--safe-left', `${insets.left}px`);
    };
    apply(app.getHostContext()?.safeAreaInsets);
    const onChange = (ctx: { safeAreaInsets?: { top: number; right: number; bottom: number; left: number } }) =>
      apply(ctx.safeAreaInsets);
    app.addEventListener('hostcontextchanged', onChange);
    return () => app.removeEventListener('hostcontextchanged', onChange);
  }, [app]);

  const callToolAndSync = useCallback(
    async (
      name: string,
      args: Record<string, unknown>,
      contextSummary?: string,
      options?: { preserveTab?: TabKey; preserveTimeframe?: TimeframeKey }
    ) => {
      if (!app) return;
      setBusyAction(name);
      setActionError(null);
      try {
        const res = await app.callServerTool({ name, arguments: args });
        if (res.isError) {
          const textBlock = Array.isArray(res.content)
            ? res.content.find((c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
            : undefined;
          throw new Error(textBlock?.text || `Tool ${name} failed`);
        }
        const payload = res.structuredContent as VolcPayload | undefined;
        applyPayload(
          payload
            ? {
                ...payload,
                ...(options?.preserveTab ? { active_tab: options.preserveTab } : {}),
                ...(options?.preserveTimeframe ? { timeframe: options.preserveTimeframe } : {}),
              }
            : undefined
        );
        if (contextSummary && app.getHostCapabilities()?.updateModelContext) {
          await app.updateModelContext({
            content: [{ type: 'text', text: contextSummary }],
          });
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Request failed');
        throw err;
      } finally {
        setBusyAction(null);
      }
    },
    [app, applyPayload]
  );

  const handleSelectTab = (tab: TabKey) => {
    if (tab !== activeTab) {
      setSlideDir(tab === 'progress' ? 'right' : 'left');
    }
    setActiveTab(tab);
    if (tab === 'progress' && !dashboard && app) {
      void callToolAndSync('get_progress', { timeframe }, undefined, { preserveTab: 'progress' });
    }
  };

  const handleSwipeTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      locked: null,
    };
  };

  const handleSwipeTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
        start.locked = 'y';
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        start.locked = 'x';
      } else {
        return;
      }
    }

    if (start.locked === 'x') {
      const canSwipeLeft = activeTab === 'upcoming' && dx < 0;
      const canSwipeRight = activeTab === 'progress' && dx > 0;
      const factor = canSwipeLeft || canSwipeRight ? 0.24 : 0.08;
      setDragOffsetX(Math.max(-44, Math.min(44, dx * factor)));
    }
  };

  const handleSwipeTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (start && start.locked === 'x' && e.changedTouches.length > 0) {
      const dx = e.changedTouches[0].clientX - start.x;
      if (dx < -48 && activeTab === 'upcoming') {
        handleSelectTab('progress');
      } else if (dx > 48 && activeTab === 'progress') {
        handleSelectTab('upcoming');
      }
    }
    setDragOffsetX(0);
  };

  const handleSelectTimeframe = (tf: TimeframeKey) => {
    setTimeframe(tf);
    if (!dashboard && app) {
      void callToolAndSync('get_progress', { timeframe: tf }, undefined, {
        preserveTab: 'progress',
        preserveTimeframe: tf,
      });
    }
  };

  const handleRefresh = () => {
    void callToolAndSync('get_progress', { timeframe }, undefined, {
      preserveTab: activeTab,
      preserveTimeframe: timeframe,
    });
  };

  const handleStartWorkout = async () => {
    if (!upcoming) return;
    const prevSession = session;
    const optimisticSession: ActiveWorkoutSession = {
      sessionId: `optimistic-${Date.now()}`,
      workoutId: upcoming.id,
      title: upcoming.title,
      startedAt: new Date().toISOString(),
      completedAt: null,
      status: 'in_progress',
      logs: upcoming.exercises.flatMap((ex) =>
        Array.from({ length: Math.max(1, ex.sets) }, (_, i) => ({
          exerciseId: ex.id,
          setIndex: i + 1,
          reps: parseInt(ex.repRange, 10) || 10,
          weight: ex.targetWeight,
          completed: false,
        }))
      ),
    };
    setSession(optimisticSession);
    try {
      await callToolAndSync(
        'start_workout',
        { workout_id: upcoming.id },
        `User started Volc workout: ${upcoming.title}`,
        { preserveTab: 'upcoming' }
      );
    } catch {
      setSession(prevSession);
    }
  };

  const handleToggleSet = (exerciseId: string, setIndex: number) => {
    const existing = session?.logs.find(
      (l) => l.exerciseId === exerciseId && l.setIndex === setIndex
    );
    const willComplete = existing ? !existing.completed : true;
    if (willComplete) {
      triggerHaptic(14);
      const key = `${exerciseId}:${setIndex}`;
      const ts = Date.now();
      setBurstKeys((prev) => ({ ...prev, [key]: ts }));
      window.setTimeout(() => {
        setBurstKeys((prev) => {
          if (prev[key] !== ts) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }, 450);

      // If this completes all sets for the exercise, flash the parent row at cell brightness
      const exLogs = session?.logs.filter((l) => l.exerciseId === exerciseId) ?? [];
      const willAllBeDone =
        exLogs.length > 0 &&
        exLogs.every((l) => (l.setIndex === setIndex ? true : l.completed));
      if (willAllBeDone) {
        setFlashingExIds((prev) => ({ ...prev, [exerciseId]: ts }));
        window.setTimeout(() => {
          setFlashingExIds((prev) => {
            if (prev[exerciseId] !== ts) return prev;
            const next = { ...prev };
            delete next[exerciseId];
            return next;
          });
        }, 480);
      }
    }

    setSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        logs: prev.logs.map((l) =>
          l.exerciseId === exerciseId && l.setIndex === setIndex
            ? { ...l, completed: !l.completed }
            : l
        ),
      };
    });
  };

  const handleCompleteWorkout = async () => {
    const prevSession = session;
    const prevTab = activeTab;
    const completedSetsPayload =
      session?.logs.map((l) => ({
        exercise_id: l.exerciseId,
        set_index: l.setIndex,
        completed: l.completed,
      })) ?? [];
    if (session) {
      setSession({
        ...session,
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
    }
    setActiveTab('progress');
    const doneCount = completedSetsPayload.filter((s) => s.completed).length;
    try {
      await callToolAndSync(
        'complete_workout',
        { completed_sets: completedSetsPayload },
        `User finished Volc workout "${session?.title ?? upcoming?.title ?? 'Workout'}" (${doneCount}/${completedSetsPayload.length} sets completed). Ask how it went and offer to log any notes or weight fluctuations.`,
        { preserveTab: 'progress', preserveTimeframe: timeframe }
      );
      showToast(`Workout uploaded (${doneCount} sets)`, 'success');
    } catch (err) {
      setSession(prevSession);
      setActiveTab(prevTab);
      showToast(err instanceof Error ? err.message : 'Failed to upload workout', 'error');
    }
  };

  const totalPlannedSets = useMemo(
    () => (upcoming ? upcoming.exercises.reduce((acc, ex) => acc + ex.sets, 0) : 0),
    [upcoming]
  );

  const activeLogsByExercise = useMemo(() => {
    const map = new Map<string, ActiveSetLog[]>();
    if (!session) return map;
    for (const log of session.logs) {
      const list = map.get(log.exerciseId) ?? [];
      list.push(log);
      map.set(log.exerciseId, list);
    }
    return map;
  }, [session]);

  const completedSetsCount = useMemo(
    () => (session ? session.logs.filter((l) => l.completed).length : 0),
    [session]
  );

  const currentTfData = dashboard?.[timeframe];

  const workoutsByDate = useMemo(() => {
    const map = new Map<string, WorkoutDetail[]>();
    for (const w of recentWorkouts) {
      const d = (w.date || '').slice(0, 10);
      if (!d) continue;
      const arr = map.get(d) ?? [];
      arr.push(w);
      map.set(d, arr);
    }
    return map;
  }, [recentWorkouts]);

  const selectedDayWorkouts = useMemo(
    () => (selectedDate ? workoutsByDate.get(selectedDate) ?? [] : []),
    [selectedDate, workoutsByDate]
  );

  const exerciseInfoByName = useMemo(() => {
    const map = new Map<string, ExerciseInfoModalData>();
    if (upcoming) {
      for (const ex of upcoming.exercises) {
        map.set(ex.name.trim().toLowerCase(), {
          name: ex.name,
          description: ex.description,
          equipment: ex.equipment,
          primaryMuscles: ex.primaryMuscles,
        });
      }
    }
    for (const wk of recentWorkouts) {
      for (const ex of wk.exercises) {
        const key = ex.name.trim().toLowerCase();
        const prev = map.get(key);
        map.set(key, {
          name: ex.name,
          description: ex.description || prev?.description,
          equipment: ex.equipment || prev?.equipment,
          primaryMuscles: ex.primaryMuscles || prev?.primaryMuscles,
        });
      }
    }
    return map;
  }, [upcoming, recentWorkouts]);

  const openExerciseInfoByName = useCallback(
    (name: string) => {
      const found = exerciseInfoByName.get(name.trim().toLowerCase());
      setSelectedExerciseInfo(found ?? { name });
    },
    [exerciseInfoByName]
  );

  React.useEffect(() => {
    if (!selectedDate && !selectedExerciseInfo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedExerciseInfo) setSelectedExerciseInfo(null);
        else setSelectedDate(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedDate, selectedExerciseInfo]);

  const handleOpenDate = (date: string) => {
    setSelectedWorkoutIdx(0);
    setSelectedDate(date);
  };

  const isSessionActive = session?.status === 'in_progress';

  React.useEffect(() => {
    if (!isSessionActive) {
      setIsTimerPaused(false);
      setElapsedSeconds(0);
      setIsFinishRevealed(false);
      setKeepLavaCanvasMounted(false);
      lastFinishOpenedAtRef.current = 0;
      if (delayedFinishOpenRef.current !== null) {
        window.clearTimeout(delayedFinishOpenRef.current);
        delayedFinishOpenRef.current = null;
      }
      return;
    }
    if (session?.startedAt) {
      const diff = Math.max(0, Math.floor((Date.now() - Date.parse(session.startedAt)) / 1000));
      setElapsedSeconds((prev) => (prev === 0 ? diff : prev));
    }
  }, [isSessionActive, session?.startedAt]);

  React.useEffect(() => {
    if (isFinishRevealed) {
      setKeepLavaCanvasMounted(true);
      return;
    }
    const id = window.setTimeout(() => setKeepLavaCanvasMounted(false), 260);
    return () => window.clearTimeout(id);
  }, [isFinishRevealed]);

  React.useEffect(() => {
    return () => {
      if (delayedFinishOpenRef.current !== null) {
        window.clearTimeout(delayedFinishOpenRef.current);
      }
    };
  }, []);

  const handleTogglePause = () => {
    triggerHaptic(10);
    if (!isTimerPaused) {
      setIsTimerPaused(true);
      if (delayedFinishOpenRef.current !== null) {
        window.clearTimeout(delayedFinishOpenRef.current);
        delayedFinishOpenRef.current = null;
      }
      const now = Date.now();
      const sinceLastOpen = now - lastFinishOpenedAtRef.current;
      // Anti-spam: if opened again in under 2s, hold off opening until the 2s threshold expires
      if (lastFinishOpenedAtRef.current === 0 || sinceLastOpen >= 2000) {
        lastFinishOpenedAtRef.current = now;
        setFinishRevealTick((n) => n + 1);
        setIsFinishRevealed(true);
      } else {
        setIsFinishRevealed(false);
        const waitMs = 2000 - sinceLastOpen;
        delayedFinishOpenRef.current = window.setTimeout(() => {
          delayedFinishOpenRef.current = null;
          lastFinishOpenedAtRef.current = Date.now();
          setFinishRevealTick((n) => n + 1);
          setIsFinishRevealed(true);
        }, waitMs);
      }
    } else {
      setIsTimerPaused(false);
      if (delayedFinishOpenRef.current !== null) {
        window.clearTimeout(delayedFinishOpenRef.current);
        delayedFinishOpenRef.current = null;
      }
      setIsFinishRevealed(false);
    }
  };

  React.useEffect(() => {
    if (!isSessionActive || isTimerPaused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSessionActive, isTimerPaused]);

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  };

  const totalSessionSets = Math.max(1, session?.logs.length ?? totalPlannedSets);
  const sessionCompletionRatio = Math.min(1, Math.max(0, completedSetsCount / totalSessionSets));
  // 0.5s – 1.2s slide-out duration scaled by sets completed out of total
  const finishSlideOutMs = Math.round(500 + sessionCompletionRatio * 700);
  const finishTransitionDuration = isFinishRevealed ? `${finishSlideOutMs}ms` : '190ms';
  const finishTransitionEasing = isFinishRevealed
    ? 'cubic-bezier(0.18, 0.88, 0.24, 1)'
    : 'cubic-bezier(0.4, 0, 0.2, 1)';

  const isSyncing = busyAction !== null;

  return (
    <div className={`volc-shell${isSyncing ? ' is-syncing' : ''}`}>
      {isSyncing && <div className="volc-sync-bar" aria-hidden="true" />}
      <header className="volc-header">
        <div className="volc-brand">
          <svg width="24" height="20" viewBox="10 16 80 68" fill="none" aria-hidden="true">
            <polygon points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84" fill="#f84f3e" />
          </svg>
          <span className="volc-title">Volc</span>
        </div>

        <div className="volc-header-tabs">
          <nav className="volc-tabs volc-tabs-segmented" aria-label="Volc views">
            <span
              className={`volc-tab-slider${activeTab === 'progress' ? ' right' : ''}`}
              aria-hidden="true"
            />
            <button
              type="button"
              className={`volc-tab${activeTab === 'upcoming' ? ' active' : ''}`}
              onClick={() => handleSelectTab('upcoming')}
            >
              Workout
            </button>
            <button
              type="button"
              className={`volc-tab${activeTab === 'progress' ? ' active' : ''}`}
              onClick={() => handleSelectTab('progress')}
            >
              Progress
            </button>
          </nav>
        </div>
      </header>

      {(error || actionError) && (
        <div className="volc-card volc-fade-in" style={{ borderColor: 'rgba(255, 69, 58, 0.4)' }}>
          <div style={{ color: 'var(--red)', fontSize: 13 }}>
            Connection error: {error?.message || actionError}
          </div>
        </div>
      )}

      {backendError && (
        <div className="volc-card" style={{ borderColor: 'rgba(255, 69, 58, 0.4)' }}>
          <div className="volc-card-header">
            <div>
              <div className="volc-eyebrow" style={{ color: 'var(--red)' }}>
                Server Unavailable
              </div>
              <div style={{ color: 'var(--text)', fontSize: 13 }}>{backendError}</div>
            </div>
            <button
              type="button"
              className="volc-btn-secondary"
              disabled={busyAction === 'open_volc'}
              onClick={() => callToolAndSync('open_volc', { tab: activeTab, timeframe })}
            >
              {busyAction === 'open_volc' ? 'Retrying…' : '↻ Retry'}
            </button>
          </div>
        </div>
      )}

      {!backendError && !upcoming && !dashboard && (
        <div className="volc-card">
          <div style={{ color: 'var(--text-muted)' }}>
            {isConnected ? 'Loading Volc…' : 'Connecting to Volc…'}
          </div>
        </div>
      )}

      <div
        className="volc-swipe-stage"
        onTouchStart={handleSwipeTouchStart}
        onTouchMove={handleSwipeTouchMove}
        onTouchEnd={handleSwipeTouchEnd}
        onTouchCancel={() => {
          swipeStartRef.current = null;
          setDragOffsetX(0);
        }}
        style={{
          transform: dragOffsetX ? `translateX(${dragOffsetX.toFixed(1)}px)` : undefined,
          transition: dragOffsetX === 0 ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        }}
      >
      {activeTab === 'upcoming' && upcoming && (
        <section
          key="upcoming"
          className={`volc-card ${
            slideDir === 'left' ? 'volc-slide-from-left' : slideDir === 'right' ? 'volc-slide-from-right' : 'volc-fade-in'
          }`}
        >
          <div className="volc-upcoming-top">
            <div className="volc-upcoming-title-col">
              <div className="volc-eyebrow" style={{ marginBottom: 4 }}>
                {isSessionActive ? 'Active Session' : upcoming.scheduledLabel}
              </div>
              <h2 className="volc-heading" title={upcoming.title}>
                {upcoming.title.length > 20
                  ? `${upcoming.title.slice(0, 19).trimEnd()}…`
                  : upcoming.title}
              </h2>
            </div>
            <div className="volc-upcoming-action-col">
              {!isSessionActive ? (
                <button
                  type="button"
                  className="volc-btn-primary volc-btn-full volc-fade-in"
                  onClick={handleStartWorkout}
                >
                  Start
                </button>
              ) : (
                <div className="volc-timer-controls volc-fade-in">
                  <div
                    className={`volc-pause-stack${isFinishRevealed ? ' expanded' : ''}`}
                    style={{
                      transitionDuration: finishTransitionDuration,
                      transitionTimingFunction: finishTransitionEasing,
                    }}
                  >
                    <button
                      type="button"
                      className={`volc-pause-btn${isTimerPaused ? ' paused' : ''}`}
                      aria-label={isTimerPaused ? 'Resume workout timer' : 'Pause workout timer'}
                      aria-expanded={isFinishRevealed}
                      onClick={handleTogglePause}
                    >
                      {isTimerPaused ? (
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                          <path d="M2.6 1.7c0-.6.65-.98 1.18-.68l6.4 3.8c.52.31.52 1.05 0 1.36l-6.4 3.8A.79.79 0 0 1 2.6 9.3V1.7Z" />
                        </svg>
                      ) : (
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                          <rect x="2.2" y="1.8" width="2.6" height="8.4" rx="0.8" />
                          <rect x="7.2" y="1.8" width="2.6" height="8.4" rx="0.8" />
                        </svg>
                      )}
                    </button>

                    <button
                      type="button"
                      className={`volc-lava-finish-btn${isFinishRevealed ? ' open' : ''}`}
                      tabIndex={isFinishRevealed ? 0 : -1}
                      aria-hidden={!isFinishRevealed}
                      disabled={busyAction === 'complete_workout'}
                      onClick={handleCompleteWorkout}
                      style={{
                        transitionDuration: finishTransitionDuration,
                        transitionTimingFunction: finishTransitionEasing,
                      }}
                    >
                      <LavaStoneCanvas
                        active={keepLavaCanvasMounted}
                        pourTrigger={finishRevealTick}
                        completionRatio={sessionCompletionRatio}
                        slideDurationMs={finishSlideOutMs}
                      />
                      <span className="volc-lava-finish-sheen" aria-hidden="true" />
                      <span className="volc-lava-finish-label">
                        {busyAction === 'complete_workout' ? '…' : 'Finish'}
                      </span>
                    </button>
                  </div>

                  <div className={`volc-timer-pill tabular${isTimerPaused ? ' paused' : ''}`}>
                    <span className="volc-timer-dot" aria-hidden="true" />
                    <span>{formatTimer(elapsedSeconds)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className={`volc-meta-collapse${isSessionActive ? ' hidden' : ''}`} aria-hidden={isSessionActive}>
            <div className="volc-meta-collapse-inner">
              <div className="volc-meta-row" style={{ marginTop: 0 }}>
                <span className="volc-pill tabular">{upcoming.exercises.length} exercises</span>
                <span className="volc-pill tabular">{totalPlannedSets} sets</span>
                <span className="volc-pill tabular">~{upcoming.estimatedMinutes} min</span>
                {upcoming.focus.map((f) => (
                  <span key={f} className="volc-pill accent">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className={`volc-exercise-stage${!isSessionActive ? ' locked' : ''}`}>
          <div className="volc-exercise-list" aria-hidden={!isSessionActive}>
            {upcoming.exercises.map((ex) => {
              const exLogs = activeLogsByExercise.get(ex.id) ?? [];
              const allDone =
                isSessionActive &&
                exLogs.length > 0 &&
                exLogs.every((l) => l.completed);
              const isFlashing = Boolean(flashingExIds[ex.id]);
              const boxes =
                ex.setDetails && ex.setDetails.length > 0
                  ? ex.setDetails
                  : Array.from({ length: Math.max(1, ex.sets) }, (_, i) => ({
                      setNumber: i + 1,
                      repsLabel: ex.repRange,
                      weightLabel: ex.targetWeight,
                    }));
              return (
                <div key={ex.id} className="volc-exercise-row">
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      className="volc-exercise-name-btn"
                      onClick={() =>
                        setSelectedExerciseInfo({
                          name: ex.name,
                          description: ex.description,
                          equipment: ex.equipment,
                          primaryMuscles: ex.primaryMuscles,
                        })
                      }
                    >
                      {ex.name}
                    </button>
                    {ex.description && (
                      <button
                        type="button"
                        className={`volc-exercise-desc-btn${expandedExIds[ex.id] ? ' expanded' : ''}${boxes.length >= 3 ? ' unclamped' : ''}`}
                        aria-expanded={Boolean(expandedExIds[ex.id]) || boxes.length >= 3}
                        onClick={() => toggleExerciseDesc(ex.id)}
                      >
                        <span className="volc-exercise-desc-text">{ex.description}</span>
                      </button>
                    )}
                  </div>
                  <div
                    className={`volc-set-boxes${allDone ? ' all-done' : ''}${allDone && isFlashing ? ' flash' : ''}`}
                    aria-label={`Sets for ${ex.name}`}
                  >
                    <div className="volc-set-headers" aria-hidden="true">
                      <span className="volc-set-col-label">Reps</span>
                      <span className="volc-set-col-label">Weight</span>
                    </div>
                    {boxes.map((b) => {
                      const log = exLogs.find((l) => l.setIndex === b.setNumber);
                      const isDone = Boolean(log?.completed);
                      const isBursting = Boolean(burstKeys[`${ex.id}:${b.setNumber}`]);
                      const content = (
                        <>
                          <span className={`volc-set-box tabular${isDone ? ' done' : ''}${isBursting ? ' burst' : ''}`}>
                            <span className="volc-set-box-reps">{b.repsLabel}</span>
                          </span>
                          <span className={`volc-set-box tabular${isDone ? ' done' : ''}${isBursting ? ' burst' : ''}`}>
                            <span className="volc-set-box-reps">{b.weightLabel}</span>
                          </span>
                        </>
                      );
                      if (isSessionActive) {
                        return (
                          <button
                            key={b.setNumber}
                            type="button"
                            className="volc-set-pair interactive"
                            aria-label={`Set ${b.setNumber}: ${b.repsLabel} at ${b.weightLabel}`}
                            aria-pressed={isDone}
                            onClick={() => handleToggleSet(ex.id, b.setNumber)}
                          >
                            {content}
                          </button>
                        );
                      }
                      return (
                        <div key={b.setNumber} className="volc-set-pair">
                          {content}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div
            className={`volc-progressive-blur${isSessionActive ? ' unlocked' : ''}`}
            aria-hidden="true"
          >
            <div className="volc-blur-band volc-blur-1" />
            <div className="volc-blur-band volc-blur-2" />
            <div className="volc-blur-band volc-blur-3" />
            <div className="volc-blur-band volc-blur-4" />
            <div className="volc-blur-tint" />
          </div>
          </div>
        </section>
      )}

      {activeTab === 'progress' && currentTfData && (
        <div
          key="progress"
          className={`volc-progress-view ${
            slideDir === 'right' ? 'volc-slide-from-right' : slideDir === 'left' ? 'volc-slide-from-left' : 'volc-fade-in'
          }`}
        >
          <div className="volc-timeframe-bar">
            <div className="volc-tabs" aria-label="Timeframe">
              {TIMEFRAME_LABELS.map((tf) => (
                <button
                  key={tf.key}
                  type="button"
                  className={`volc-tab${timeframe === tf.key ? ' active' : ''}`}
                  onClick={() => handleSelectTimeframe(tf.key)}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="volc-kpi-grid">
            <div className="volc-kpi-card">
              <div className="volc-kpi-label">Workouts</div>
              <div className="volc-kpi-value tabular">{currentTfData.actualMetrics.workouts}</div>
            </div>
            <div className="volc-kpi-card">
              <div className="volc-kpi-label">Exercises</div>
              <div className="volc-kpi-value tabular">{currentTfData.actualMetrics.exercises}</div>
            </div>
            <div className="volc-kpi-card">
              <div className="volc-kpi-label">Total Sets</div>
              <div className="volc-kpi-value tabular">{currentTfData.actualMetrics.sets}</div>
            </div>
          </div>

          <div className="volc-charts-grid">
            <div className="volc-card">
              <div>
                <div className="volc-chart-title">Muscle Balance</div>
                <div className="volc-chart-sub">Working sets by muscle group</div>
              </div>
              <MuscleSpiderChart items={currentTfData.muscleBalance} />
            </div>

            <div className="volc-card">
              <div>
                <div className="volc-chart-title">Consistency</div>
                <div className="volc-chart-sub">
                  Last {TIMEFRAME_WEEKS[timeframe]} {TIMEFRAME_WEEKS[timeframe] === 1 ? 'week' : 'weeks'} ·{' '}
                  <span className="tabular">{currentTfData.consistency.totalWorkouts}</span> sessions
                </div>
              </div>
              <ConsistencyHeatmap
                workoutDates={currentTfData.consistency.workoutDates}
                workoutsByDate={workoutsByDate}
                numWeeks={TIMEFRAME_WEEKS[timeframe]}
                onSelectDate={handleOpenDate}
              />
            </div>
          </div>

          <div className="volc-card">
            <div>
              <div className="volc-chart-title volc-chart-title-lg">Strength Trends</div>
              <div className="volc-chart-sub">Estimated 1RM</div>
            </div>
            <StrengthTrendsChart trends={strengthTrends} onSelectExerciseInfo={openExerciseInfoByName} />
          </div>
        </div>
      )}
      </div>

      {selectedDate && (
        <div
          className="volc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Workout details"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDate(null);
          }}
        >
          <div className="volc-modal-card volc-fade-in">
            <div className="volc-modal-header">
              <div>
                <div className="volc-eyebrow">{selectedDate}</div>
                <div className="volc-heading">
                  {selectedDayWorkouts[selectedWorkoutIdx]?.name ?? 'Logged Workout'}
                </div>
              </div>
              <button
                type="button"
                className="volc-btn-secondary"
                aria-label="Close workout details"
                onClick={() => setSelectedDate(null)}
              >
                ✕
              </button>
            </div>

            {selectedDayWorkouts.length > 1 && (
              <div className="volc-tabs">
                {selectedDayWorkouts.map((wk, idx) => (
                  <button
                    key={wk.id}
                    type="button"
                    className={`volc-tab${selectedWorkoutIdx === idx ? ' active' : ''}`}
                    onClick={() => setSelectedWorkoutIdx(idx)}
                  >
                    {wk.name}
                  </button>
                ))}
              </div>
            )}

            {selectedDayWorkouts[selectedWorkoutIdx] ? (
              <>
                {selectedDayWorkouts[selectedWorkoutIdx].notes && (
                  <div className="volc-chart-sub">{selectedDayWorkouts[selectedWorkoutIdx].notes}</div>
                )}
                <div className="volc-exercise-list">
                  {selectedDayWorkouts[selectedWorkoutIdx].exercises.map((ex, i) => (
                    <div key={`${ex.name}-${i}`} className="volc-modal-ex-row">
                      <button
                        type="button"
                        className="volc-exercise-name-btn"
                        onClick={() =>
                          setSelectedExerciseInfo({
                            name: ex.name,
                            description: ex.description,
                            equipment: ex.equipment,
                            primaryMuscles: ex.primaryMuscles,
                            notes: ex.notes,
                          })
                        }
                      >
                        {ex.name}
                      </button>
                      <div className="volc-modal-sets tabular">
                        {ex.sets
                          .map((s) => {
                            const w = s.weight != null && s.weight > 0 ? `${s.weight}kg` : 'BW';
                            return s.reps != null ? `${w} × ${s.reps}` : w;
                          })
                          .join(' · ') || 'No sets'}
                      </div>
                      {ex.notes && <div className="volc-exercise-muscle">{ex.notes}</div>}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="volc-chart-sub">
                Workout logged on {selectedDate}. Tap Refresh to sync full exercise details.
              </div>
            )}
          </div>
        </div>
      )}

      {selectedExerciseInfo && (
        <div
          className="volc-modal-backdrop volc-modal-backdrop-top"
          role="dialog"
          aria-modal="true"
          aria-label="Exercise details"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedExerciseInfo(null);
          }}
        >
          <div className="volc-modal-card volc-fade-in">
            <div className="volc-modal-header">
              <div>
                <div className="volc-eyebrow">Exercise Info</div>
                <div className="volc-heading">{selectedExerciseInfo.name}</div>
              </div>
              <button
                type="button"
                className="volc-btn-secondary"
                aria-label="Close exercise details"
                onClick={() => setSelectedExerciseInfo(null)}
              >
                ✕
              </button>
            </div>

            {(selectedExerciseInfo.equipment || selectedExerciseInfo.primaryMuscles?.length) && (
              <div className="volc-meta-row" style={{ marginTop: 0 }}>
                {selectedExerciseInfo.equipment && (
                  <span className="volc-pill" style={{ textTransform: 'capitalize' }}>
                    {selectedExerciseInfo.equipment}
                  </span>
                )}
                {selectedExerciseInfo.primaryMuscles?.map((m) => (
                  <span key={m} className="volc-pill accent" style={{ textTransform: 'capitalize' }}>
                    {m}
                  </span>
                ))}
              </div>
            )}

            <div className="volc-exercise-info-body">
              {selectedExerciseInfo.description || 'No description available for this exercise yet.'}
            </div>

            {selectedExerciseInfo.notes && (
              <div className="volc-chart-sub">Session note: {selectedExerciseInfo.notes}</div>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div
          key={toast.id}
          className={`volc-toast ${toast.kind}`}
          role="status"
          aria-live="polite"
          onClick={() => setToast(null)}
        >
          <span className="volc-toast-dot" aria-hidden="true" />
          <span className="volc-toast-msg">{toast.message}</span>
          <span className="volc-toast-timer tabular" aria-label={`Dismisses in ${toastRemainingSec} seconds`}>
            {toastRemainingSec}s
          </span>
          <span
            className="volc-toast-bar"
            style={{ animationDuration: `${toast.durationMs}ms` }}
            aria-hidden="true"
          />
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<VolcMcpApp />);
