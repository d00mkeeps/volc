import React, { useCallback, useMemo, useState } from 'react';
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

interface ScheduledExercise {
  id: string;
  name: string;
  muscleGroup: string;
  sets: number;
  repRange: string;
  targetWeight: string;
  restSeconds: number;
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
    sets: Array<{ weight: number | null; reps: number | null; rpe?: number | null }>;
  }>;
}

interface StrengthTrendItem {
  name: string;
  start_e1rm: number;
  current_e1rm: number;
  delta_kg: number;
  delta_pct: number;
  points: Array<{ date: string; e1rm: number }>;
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

function MuscleSpiderChart({ items }: { items: MuscleBalanceItem[] }) {
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 72;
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
    <svg width="100%" viewBox={`0 0 ${size} ${size}`} style={{ maxWidth: 230, margin: '0 auto', display: 'block' }}>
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
        const labelPos = pointAt(idx, 1.23);
        return (
          <g key={item.muscle}>
            <circle cx={p.x} cy={p.y} r="3" fill="#f84f3e" />
            <text
              x={labelPos.x}
              y={labelPos.y}
              fill="#888888"
              fontSize="9.5"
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
  );
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const TREND_COLORS = ['#f84f3e', '#30d158', '#ff8c00'];

function ConsistencyHeatmap({
  workoutDates,
  workoutsByDate,
  onSelectDate,
}: {
  workoutDates: string[];
  workoutsByDate: Map<string, WorkoutDetail[]>;
  onSelectDate: (date: string) => void;
}) {
  const activeSet = useMemo(() => new Set(workoutDates.map((d) => d.slice(0, 10))), [workoutDates]);
  const todayStr = new Date().toISOString().slice(0, 10);

  const weeks = useMemo(() => {
    const rows: Array<Array<{ date: string; active: boolean; isToday: boolean; isFuture: boolean; label: string }>> = [];
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    // Monday-based day index (0 = Mon .. 6 = Sun)
    const dow = (todayUtc.getUTCDay() + 6) % 7;
    const currentWeekMonday = new Date(todayUtc);
    currentWeekMonday.setUTCDate(todayUtc.getUTCDate() - dow);

    const firstWeekMonday = new Date(currentWeekMonday);
    firstWeekMonday.setUTCDate(currentWeekMonday.getUTCDate() - 7 * 7);

    for (let w = 0; w < 8; w++) {
      const row: Array<{ date: string; active: boolean; isToday: boolean; isFuture: boolean; label: string }> = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(firstWeekMonday);
        cur.setUTCDate(firstWeekMonday.getUTCDate() + w * 7 + d);
        const iso = cur.toISOString().slice(0, 10);
        const dayWorkouts = workoutsByDate.get(iso) ?? [];
        const hasWorkout = activeSet.has(iso) || dayWorkouts.length > 0;
        const label =
          dayWorkouts.length > 0
            ? `${iso} · ${dayWorkouts.map((wk) => wk.name).join(', ')}`
            : hasWorkout
            ? `${iso} · Workout logged`
            : iso;
        row.push({
          date: iso,
          active: hasWorkout,
          isToday: iso === todayStr,
          isFuture: iso > todayStr,
          label,
        });
      }
      rows.push(row);
    }
    return rows;
  }, [activeSet, workoutsByDate, todayStr]);

  return (
    <div className="volc-heatmap-wrap" aria-label="8-week workout consistency calendar">
      <div className="volc-heatmap-weekdays" aria-hidden="true">
        {WEEKDAY_HEADERS.map((lbl, idx) => (
          <span key={idx} className="volc-heatmap-weekday">
            {lbl}
          </span>
        ))}
      </div>
      <div className="volc-heatmap-rows">
        {weeks.map((row, wIdx) => (
          <div key={wIdx} className="volc-heatmap-row">
            {row.map((cell) =>
              cell.active ? (
                <button
                  key={cell.date}
                  type="button"
                  title={cell.label}
                  aria-label={`Open workout from ${cell.label}`}
                  className={`volc-heatmap-cell active interactive${cell.isToday ? ' today' : ''}`}
                  onClick={() => onSelectDate(cell.date)}
                />
              ) : (
                <div
                  key={cell.date}
                  title={cell.label}
                  className={`volc-heatmap-cell${cell.isToday ? ' today' : ''}${cell.isFuture ? ' future' : ''}`}
                />
              )
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StrengthTrendsChart({ trends }: { trends: StrengthTrendItem[] }) {
  if (!trends.length) {
    return (
      <div className="volc-chart-sub" style={{ padding: '12px 0' }}>
        Log at least two sessions of an exercise to see strength trends.
      </div>
    );
  }

  const allDates = Array.from(new Set(trends.flatMap((t) => t.points.map((p) => p.date)))).sort();
  const minMs = allDates.length ? Date.parse(allDates[0]) : 0;
  const maxMs = allDates.length > 1 ? Date.parse(allDates[allDates.length - 1]) : minMs + 86_400_000;
  const spanMs = Math.max(86_400_000, maxMs - minMs);

  const allE1rms = trends.flatMap((t) => t.points.map((p) => p.e1rm));
  const rawMin = Math.min(...allE1rms);
  const rawMax = Math.max(...allE1rms);
  const spanKg = Math.max(5, rawMax - rawMin);
  const minKg = Math.max(0, Math.floor(rawMin - spanKg * 0.1));
  const maxKg = Math.ceil(rawMax + spanKg * 0.1);
  const rangeKg = Math.max(1, maxKg - minKg);

  const W = 520;
  const H = 136;
  const padL = 42;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xForDate = (date: string) => padL + ((Date.parse(date) - minMs) / spanMs) * plotW;
  const yForKg = (kg: number) => padT + plotH - ((kg - minKg) / rangeKg) * plotH;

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
              <text x={padL - 6} y={y + 3} fill="#666666" fontSize="9.5" textAnchor="end">
                {val} kg
              </text>
            </g>
          );
        })}

        {allDates.length > 0 && (
          <>
            <text x={padL} y={H - 5} fill="#666666" fontSize="9.5" textAnchor="start">
              {allDates[0].slice(5)}
            </text>
            {allDates.length > 1 && (
              <text x={W - padR} y={H - 5} fill="#666666" fontSize="9.5" textAnchor="end">
                {allDates[allDates.length - 1].slice(5)}
              </text>
            )}
          </>
        )}

        {trends.map((t, idx) => {
          const color = TREND_COLORS[idx % TREND_COLORS.length];
          const pts = t.points.map((p) => ({
            x: xForDate(p.date),
            y: yForKg(p.e1rm),
            date: p.date,
            e1rm: p.e1rm,
          }));
          const pathD = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
          return (
            <g key={t.name}>
              <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              {pts.map((pt) => (
                <circle key={`${t.name}-${pt.date}`} cx={pt.x} cy={pt.y} r="3" fill={color}>
                  <title>{`${t.name} · ${pt.date}: ${pt.e1rm} kg e1RM`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>

      <div className="volc-trends-legend">
        {trends.map((t, idx) => {
          const color = TREND_COLORS[idx % TREND_COLORS.length];
          return (
            <div key={t.name} className="volc-trend-chip">
              <span className="volc-trend-dot" style={{ background: color }} aria-hidden="true" />
              <span className="volc-trend-name">{t.name}</span>
              <span className="volc-trend-val tabular">{t.current_e1rm} kg</span>
              <span className="volc-trend-delta tabular">+{t.delta_pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VolcMcpApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('upcoming');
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
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
  }, []);

  React.useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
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
    setActiveTab(tab);
    if (tab === 'progress' && !dashboard && app) {
      void callToolAndSync('get_progress', { timeframe }, undefined, { preserveTab: 'progress' });
    }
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
    showToast(`Workout uploaded (${doneCount} sets)`, 'success');
    try {
      await callToolAndSync(
        'complete_workout',
        { completed_sets: completedSetsPayload },
        `User finished Volc workout "${session?.title ?? upcoming?.title ?? 'Workout'}" (${doneCount}/${completedSetsPayload.length} sets completed). Ask how it went and offer to log any notes or weight fluctuations.`,
        { preserveTab: 'progress', preserveTimeframe: timeframe }
      );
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

  React.useEffect(() => {
    if (!selectedDate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedDate(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedDate]);

  const handleOpenDate = (date: string) => {
    setSelectedWorkoutIdx(0);
    setSelectedDate(date);
  };

  const isSessionActive = session?.status === 'in_progress';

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
          {userName && (
            <>
              <span className="volc-brand-sep" aria-hidden="true" />
              <span className="volc-user-name" title={userName}>
                {userName}
              </span>
            </>
          )}
        </div>

        <div className="volc-header-status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              aria-hidden="true"
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: dataSource === 'backend' ? 'var(--green)' : 'var(--red)',
                display: 'inline-block',
              }}
            />
            <span style={{ color: 'var(--text-muted)' }}>
              {dataSource === 'backend' ? 'Connected' : 'Disconnected'}
            </span>
          </span>
          {dashboard?.lastUpdated && (
            <span className="tabular">
              · Updated {new Date(dashboard.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>

        <div className="volc-header-tabs">
          <nav className="volc-tabs" aria-label="Volc views">
            <button
              type="button"
              className={`volc-tab${activeTab === 'upcoming' ? ' active' : ''}`}
              onClick={() => handleSelectTab('upcoming')}
            >
              Upcoming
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
          <div style={{ color: 'var(--red)', fontSize: 12 }}>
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

      {activeTab === 'upcoming' && upcoming && (
        <section key="upcoming" className="volc-card volc-fade-in">
          <div className="volc-card-header">
            <div>
              <div className="volc-eyebrow">
                {isSessionActive ? 'Active Session' : upcoming.scheduledLabel}
              </div>
              <h2 className="volc-heading">{upcoming.title}</h2>
              <div className="volc-meta-row">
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

            {!isSessionActive ? (
              <button
                type="button"
                className="volc-btn-primary"
                onClick={handleStartWorkout}
              >
                Start Workout
              </button>
            ) : (
              <button
                type="button"
                className="volc-btn-primary"
                onClick={handleCompleteWorkout}
              >
                {busyAction === 'complete_workout'
                  ? 'Saving…'
                  : `Finish (${completedSetsCount}/${session.logs.length})`}
              </button>
            )}
          </div>

          <div className="volc-exercise-list">
            {upcoming.exercises.map((ex) => {
              const exLogs = activeLogsByExercise.get(ex.id) ?? [];
              return (
                <div key={ex.id} className="volc-exercise-row">
                  <div>
                    <div className="volc-exercise-name">{ex.name}</div>
                    <div className={`volc-set-chips-wrap${isSessionActive && exLogs.length > 0 ? ' open' : ''}`}>
                      <div className="volc-set-chips-inner">
                        <div className="volc-set-chips">
                          {exLogs.map((log) => (
                            <button
                              key={log.setIndex}
                              type="button"
                              className={`volc-set-chip tabular${log.completed ? ' done' : ''}`}
                              onClick={() => handleToggleSet(ex.id, log.setIndex)}
                            >
                              {log.setIndex}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="volc-exercise-prescription tabular">
                    {ex.sets} × {ex.repRange}
                  </div>
                  <div className="volc-exercise-load tabular">{ex.targetWeight}</div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'progress' && currentTfData && (
        <div key="progress" className="volc-progress-view volc-fade-in">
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
            <button
              type="button"
              className="volc-btn-secondary"
              disabled={busyAction === 'get_progress'}
              onClick={handleRefresh}
            >
              <span className={`volc-refresh-icon${busyAction === 'get_progress' ? ' spinning' : ''}`} aria-hidden="true">
                ↻
              </span>{' '}
              {busyAction === 'get_progress' ? 'Syncing…' : 'Refresh'}
            </button>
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
                  Last 8 weeks · <span className="tabular">{currentTfData.consistency.totalWorkouts}</span> sessions
                </div>
              </div>
              <ConsistencyHeatmap
                workoutDates={dashboard['2months'].consistency.workoutDates}
                workoutsByDate={workoutsByDate}
                onSelectDate={handleOpenDate}
              />
            </div>
          </div>

          <div className="volc-card">
            <div>
              <div className="volc-chart-title">Strength Trends</div>
              <div className="volc-chart-sub">Estimated 1RM</div>
            </div>
            <StrengthTrendsChart trends={strengthTrends} />
          </div>
        </div>
      )}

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
                      <div className="volc-exercise-name">{ex.name}</div>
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

      {toast && (
        <div
          className={`volc-toast ${toast.kind}`}
          role="status"
          aria-live="polite"
        >
          <span className="volc-toast-dot" aria-hidden="true" />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<VolcMcpApp />);
