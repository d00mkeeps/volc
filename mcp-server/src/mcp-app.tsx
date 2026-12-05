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

function ConsistencyHeatmap({ workoutDates }: { workoutDates: string[] }) {
  const activeSet = useMemo(() => new Set(workoutDates.map((d) => d.slice(0, 10))), [workoutDates]);
  const todayStr = new Date().toISOString().slice(0, 10);

  const weeks = useMemo(() => {
    const cols: Array<Array<{ date: string; active: boolean; isToday: boolean }>> = [];
    const today = new Date();
    const totalDays = 56; // 8 weeks
    const start = new Date(today);
    start.setUTCDate(today.getUTCDate() - (totalDays - 1));

    for (let w = 0; w < 8; w++) {
      const col: Array<{ date: string; active: boolean; isToday: boolean }> = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(start);
        cur.setUTCDate(start.getUTCDate() + w * 7 + d);
        const iso = cur.toISOString().slice(0, 10);
        col.push({
          date: iso,
          active: activeSet.has(iso),
          isToday: iso === todayStr,
        });
      }
      cols.push(col);
    }
    return cols;
  }, [activeSet, todayStr]);

  return (
    <div className="volc-heatmap-grid" aria-label="8-week workout consistency calendar">
      {weeks.map((col, wIdx) => (
        <div key={wIdx} className="volc-heatmap-col">
          {col.map((cell) => (
            <div
              key={cell.date}
              title={`${cell.date}${cell.active ? ' · Workout logged' : ''}`}
              className={`volc-heatmap-cell${cell.active ? ' active' : ''}${cell.isToday ? ' today' : ''}`}
            />
          ))}
        </div>
      ))}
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
  const maxMuscleSets = useMemo(
    () => Math.max(1, ...(currentTfData?.muscleBalance.map((m) => m.sets) ?? [1])),
    [currentTfData]
  );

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
              <ConsistencyHeatmap workoutDates={dashboard['2months'].consistency.workoutDates} />
            </div>
          </div>

          <div className="volc-card">
            <div className="volc-chart-title">Volume Breakdown</div>
            <div className="volc-bar-list">
              {currentTfData.muscleBalance.map((m) => (
                <div key={m.muscle} className="volc-bar-row">
                  <span style={{ color: 'var(--text-muted)' }}>{m.muscle}</span>
                  <div className="volc-bar-track">
                    <div
                      className="volc-bar-fill"
                      style={{ width: `${Math.round((m.sets / maxMuscleSets) * 100)}%` }}
                    />
                  </div>
                  <span className="tabular" style={{ textAlign: 'right', color: 'var(--text)' }}>
                    {m.sets}
                  </span>
                </div>
              ))}
            </div>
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
