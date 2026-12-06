import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod/v4';
import {
  getTokenSession,
  handleOAuthRequest,
  isOAuthEnabled,
  sendUnauthorized,
} from './oauth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VOLC_URI = 'ui://volc/app.html';
const VOLC_BACKEND_URL = process.env.VOLC_BACKEND_URL || 'http://127.0.0.1:8102';
const VOLC_API_TOKEN = process.env.VOLC_API_TOKEN || '';

export type TimeframeKey = '1week' | '2weeks' | '1month' | '2months';

export interface MuscleBalanceItem {
  muscle: string;
  sets: number;
}

export interface WorkoutEntry {
  id: string;
  date: string;
}

export interface TimeframeData {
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

export interface AllTimeframeData {
  '1week': TimeframeData;
  '2weeks': TimeframeData;
  '1month': TimeframeData;
  '2months': TimeframeData;
  lastUpdated: string;
}

export interface ScheduledSetDetail {
  setNumber: number;
  repsLabel: string;
  weightLabel: string;
}

export interface ScheduledExercise {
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

export interface UpcomingWorkout {
  id: string;
  title: string;
  focus: string[];
  scheduledLabel: string;
  estimatedMinutes: number;
  exercises: ScheduledExercise[];
}

export interface ActiveSetLog {
  exerciseId: string;
  setIndex: number;
  reps: number;
  weight: string;
  completed: boolean;
}

export interface ActiveWorkoutSession {
  sessionId: string;
  workoutId: string;
  title: string;
  startedAt: string;
  completedAt: string | null;
  status: 'in_progress' | 'completed';
  logs: ActiveSetLog[];
}

function resolveAppHtmlPath(): string {
  if (process.env.VOLC_MCP_APP_HTML) {
    return path.resolve(process.env.VOLC_MCP_APP_HTML);
  }
  const candidates = [
    path.resolve(__dirname, '../mcp-app.html'),
    path.resolve(__dirname, '../index.html'),
    path.resolve(__dirname, '../../mcp-app.html'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function computeServerHash(): string {
  const hash = crypto.createHash('sha256');
  const candidates = [
    path.resolve(__dirname, 'server.js'),
    path.resolve(__dirname, 'oauth.js'),
    resolveAppHtmlPath(),
  ];
  let readAny = false;
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        hash.update(fs.readFileSync(file));
        readAny = true;
      }
    } catch {
      // ignore unreadable file
    }
  }
  return readAny ? hash.digest('hex').slice(0, 12) : 'dev';
}

const SERVER_HASH = computeServerHash();
const SERVER_STARTED_AT = new Date().toISOString();

interface BackendWorkoutSet {
  id?: string;
  exercise_id?: string;
  set_number: number;
  weight?: number | null;
  reps?: number | null;
  rpe?: number | null;
  estimated_1rm?: number | null;
  duration?: string | null;
  distance?: number | null;
  is_completed?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface WorkoutDetail {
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

export interface StrengthTrendItem {
  name: string;
  start_e1rm: number;
  current_e1rm: number;
  delta_kg: number;
  delta_pct: number;
  points: Array<{ date: string; e1rm: number; weight?: number | null; reps?: number | null }>;
}

interface BackendWorkoutExercise {
  id?: string;
  definition_id?: string;
  workout_id?: string;
  name: string;
  order_index: number;
  notes?: string;
  created_at?: string;
  updated_at?: string;
  workout_exercise_sets?: BackendWorkoutSet[];
}

interface BackendWorkout {
  id: string;
  user_id?: string;
  name: string;
  notes?: string;
  description?: string;
  created_at?: string;
  updated_at?: string;
  is_template?: boolean;
  scheduled_time?: string;
  image_id?: string | null;
  workout_exercises?: BackendWorkoutExercise[];
}

let cachedUpcomingWorkout: UpcomingWorkout | null = null;
let activeBackendWorkout: BackendWorkout | null = null;
let activeSession: ActiveWorkoutSession | null = null;

interface BackendExerciseDefinition {
  id: string;
  standard_name?: string;
  aliases?: string[];
  description?: string | null;
  primary_muscles?: string[] | null;
  equipment?: string | null;
}

interface ExerciseDefMeta {
  description?: string;
  equipment?: string;
  primaryMuscles?: string[];
}

interface ExerciseDefLookup {
  byId: Map<string, ExerciseDefMeta>;
  byName: Map<string, ExerciseDefMeta>;
  fetchedAt: number;
}

const EXERCISE_DEF_TTL_MS = 10 * 60_000;
let cachedExerciseDefs: ExerciseDefLookup | null = null;

function normalizeExName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function formatFullDescription(raw?: string | null, muscles?: string[] | null): string | undefined {
  const cleaned = raw ? raw.replace(/\s+/g, ' ').trim() : '';
  const muscleList = (muscles ?? [])
    .map((m) => m.replace(/_/g, ' ').trim())
    .filter(Boolean);
  if (!cleaned && muscleList.length === 0) return undefined;
  if (!cleaned) return `Targets ${muscleList.join(', ')}.`;
  if (muscleList.length > 0 && !cleaned.toLowerCase().includes('target')) {
    return `${cleaned} Targets: ${muscleList.join(', ')}.`;
  }
  return cleaned;
}

async function ensureExerciseDefinitions(token: string): Promise<ExerciseDefLookup | null> {
  if (cachedExerciseDefs && Date.now() - cachedExerciseDefs.fetchedAt < EXERCISE_DEF_TTL_MS) {
    return cachedExerciseDefs;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${VOLC_BACKEND_URL}/db/exercise-definitions`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return cachedExerciseDefs;
    const defs = (await res.json()) as BackendExerciseDefinition[];
    if (!Array.isArray(defs)) return cachedExerciseDefs;

    const byId = new Map<string, ExerciseDefMeta>();
    const byName = new Map<string, ExerciseDefMeta>();
    for (const d of defs) {
      const muscles = (d.primary_muscles ?? [])
        .map((m) => m.replace(/_/g, ' ').trim())
        .filter(Boolean);
      const description = formatFullDescription(d.description, d.primary_muscles);
      const equipment = d.equipment ? d.equipment.replace(/_/g, ' ').trim() : undefined;
      if (!description && !equipment && muscles.length === 0) continue;
      const meta: ExerciseDefMeta = {
        description,
        equipment,
        primaryMuscles: muscles.length ? muscles : undefined,
      };
      if (d.id) byId.set(d.id, meta);
      if (d.standard_name) byName.set(normalizeExName(d.standard_name), meta);
      if (Array.isArray(d.aliases)) {
        for (const alias of d.aliases) {
          if (alias) byName.set(normalizeExName(alias), meta);
        }
      }
    }
    cachedExerciseDefs = { byId, byName, fetchedAt: Date.now() };
    return cachedExerciseDefs;
  } catch {
    clearTimeout(timeout);
    return cachedExerciseDefs;
  }
}

function resolveExerciseMeta(
  ex: BackendWorkoutExercise,
  defs: ExerciseDefLookup | null
): ExerciseDefMeta {
  if (defs) {
    if (ex.definition_id && defs.byId.has(ex.definition_id)) {
      return defs.byId.get(ex.definition_id)!;
    }
    const norm = normalizeExName(ex.name);
    if (norm && defs.byName.has(norm)) {
      return defs.byName.get(norm)!;
    }
  }
  return { description: formatFullDescription(ex.notes) };
}

function mapBackendWorkoutToUpcoming(
  w: BackendWorkout,
  defs: ExerciseDefLookup | null = cachedExerciseDefs
): UpcomingWorkout {
  const exercises: ScheduledExercise[] = (w.workout_exercises ?? [])
    .slice()
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    .map((ex, idx) => {
      const setsArr = ex.workout_exercise_sets ?? [];
      const repsList = setsArr.map((s) => s.reps).filter((r): r is number => typeof r === 'number' && r > 0);
      const minR = repsList.length ? Math.min(...repsList) : 8;
      const maxR = repsList.length ? Math.max(...repsList) : 10;
      const repRange = minR === maxR ? `${minR}` : `${minR}–${maxR}`;
      const weights = setsArr.map((s) => s.weight).filter((wt): wt is number => typeof wt === 'number' && wt > 0);
      const targetWeight = weights.length ? `${weights[0]} kg` : 'BW';

      const meta = resolveExerciseMeta(ex, defs);
      const setDetails: ScheduledSetDetail[] =
        setsArr.length > 0
          ? setsArr
              .slice()
              .sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0))
              .map((s, sIdx) => ({
                setNumber: s.set_number ?? sIdx + 1,
                repsLabel: typeof s.reps === 'number' && s.reps > 0 ? `${s.reps}` : repRange,
                weightLabel: typeof s.weight === 'number' && s.weight > 0 ? `${s.weight} kg` : 'BW',
              }))
          : Array.from({ length: Math.max(1, setsArr.length) }, (_, sIdx) => ({
              setNumber: sIdx + 1,
              repsLabel: repRange,
              weightLabel: targetWeight,
            }));
      return {
        id: ex.id || `ex_${idx}`,
        name: ex.name,
        muscleGroup: ex.notes || 'Strength',
        description: meta.description,
        equipment: meta.equipment,
        primaryMuscles: meta.primaryMuscles,
        sets: Math.max(1, setsArr.length),
        repRange,
        targetWeight,
        restSeconds: 90,
        setDetails,
      };
    });

  return {
    id: w.id,
    title: w.name || 'Scheduled Workout',
    focus: [],
    scheduledLabel: w.is_template ? 'Template · Next Up' : w.scheduled_time ? `Scheduled · ${w.scheduled_time}` : 'Next Workout',
    estimatedMinutes: Math.max(20, Math.round((exercises.length * 9) / 5) * 5),
    exercises,
  };
}

async function fetchUserWorkouts(
  token: string
): Promise<{ workouts: BackendWorkout[]; upcoming: UpcomingWorkout | null; rawUpcoming: BackendWorkout | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const [res, defs] = await Promise.all([
      fetch(`${VOLC_BACKEND_URL}/db/workouts/user`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: controller.signal,
      }),
      ensureExerciseDefinitions(token),
    ]);
    clearTimeout(timeout);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const list = (await res.json()) as BackendWorkout[];
    const workouts = Array.isArray(list) ? list : [];

    // Pick first incomplete non-template workout, else latest template, else latest workout
    const incomplete = workouts.find(
      (w) =>
        !w.is_template &&
        (w.workout_exercises ?? []).some((ex) =>
          (ex.workout_exercise_sets ?? []).some((s) => s.is_completed !== true)
        )
    );
    const template = workouts.find((w) => w.is_template && (w.workout_exercises ?? []).length > 0);
    const rawUpcoming = incomplete || template || workouts[0] || null;
    const upcoming = rawUpcoming ? mapBackendWorkoutToUpcoming(rawUpcoming, defs) : null;
    cachedUpcomingWorkout = upcoming;
    return { workouts, upcoming, rawUpcoming };
  } catch {
    clearTimeout(timeout);
    return { workouts: [], upcoming: cachedUpcomingWorkout, rawUpcoming: null };
  }
}

async function persistWorkoutToBackend(
  token: string,
  workout: BackendWorkout,
  method: 'POST' | 'PUT'
): Promise<BackendWorkout> {
  const url =
    method === 'POST' ? `${VOLC_BACKEND_URL}/db/workouts` : `${VOLC_BACKEND_URL}/db/workouts/${workout.id}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(workout),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Volc backend ${method} ${url} failed (${res.status}): ${text.slice(0, 150)}`);
  }
  const json = (await res.json()) as BackendWorkout | { data?: BackendWorkout };
  return 'data' in json && json.data ? json.data : (json as BackendWorkout);
}

async function fetchLiveDashboard(
  overrideToken?: string
): Promise<{ data: AllTimeframeData | null; source: 'backend' | 'unavailable'; error?: string }> {
  const token = overrideToken || VOLC_API_TOKEN;
  if (!token) {
    return {
      data: null,
      source: 'unavailable',
      error: 'Not authenticated — sign in with Apple to load your Volc data.',
    };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${VOLC_BACKEND_URL}/api/dashboard`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (res.ok) {
      const json = (await res.json()) as AllTimeframeData;
      return { data: json, source: 'backend' };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        data: null,
        source: 'unavailable',
        error: 'Volc session expired or unauthorized — please reconnect.',
      };
    }
    return {
      data: null,
      source: 'unavailable',
      error: `Volc backend returned HTTP ${res.status}.`,
    };
  } catch {
    return {
      data: null,
      source: 'unavailable',
      error: `Volc backend unreachable at ${VOLC_BACKEND_URL}.`,
    };
  }
}

async function fetchUserDisplayName(overrideToken?: string): Promise<string | null> {
  const token = overrideToken || VOLC_API_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`${VOLC_BACKEND_URL}/db/user-profile`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const profile = (await res.json()) as Record<string, unknown>;
    const raw =
      (typeof profile.first_name === 'string' && profile.first_name.trim()) ||
      (typeof profile.display_name === 'string' && profile.display_name.trim()) ||
      (typeof profile.full_name === 'string' && profile.full_name.trim()) ||
      (typeof profile.name === 'string' && profile.name.trim()) ||
      (typeof profile.username === 'string' && profile.username.trim()) ||
      null;
    return raw || null;
  } catch {
    return null;
  }
}

function buildRecentWorkoutDetails(
  workouts: BackendWorkout[],
  defs: ExerciseDefLookup | null = cachedExerciseDefs
): WorkoutDetail[] {
  const cutoffMs = Date.now() - 75 * 24 * 60 * 60 * 1000;
  return workouts
    .filter((w) => !w.is_template && w.created_at && Date.parse(w.created_at) >= cutoffMs)
    .slice()
    .sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''))
    .map((w) => ({
      id: w.id,
      name: w.name || 'Workout',
      date: (w.created_at || '').slice(0, 10),
      notes: w.notes || undefined,
      exercises: (w.workout_exercises ?? [])
        .slice()
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map((ex) => {
          const meta = resolveExerciseMeta(ex, defs);
          return {
            name: ex.name,
            notes: ex.notes || undefined,
            description: meta.description,
            equipment: meta.equipment,
            primaryMuscles: meta.primaryMuscles,
            sets: (ex.workout_exercise_sets ?? [])
              .slice()
              .sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0))
              .map((s) => ({
                weight: s.weight ?? null,
                reps: s.reps ?? null,
                rpe: s.rpe ?? null,
              })),
          };
        }),
    }));
}

function computeStrengthTrends(workouts: BackendWorkout[]): StrengthTrendItem[] {
  const computeWindow = (minDateMs: number): StrengthTrendItem[] => {
    const byExercise = new Map<
      string,
      {
        displayName: string;
        byDate: Map<string, { e1rm: number; weight: number | null; reps: number | null }>;
      }
    >();
    const sorted = workouts
      .filter((w) => !w.is_template && w.created_at && Date.parse(w.created_at) >= minDateMs)
      .slice()
      .sort((a, b) => Date.parse(a.created_at || '') - Date.parse(b.created_at || ''));

    for (const w of sorted) {
      const dateStr = (w.created_at || '').slice(0, 10);
      if (!dateStr) continue;
      for (const ex of w.workout_exercises ?? []) {
        const key = (ex.name || '').trim().toLowerCase();
        if (!key) continue;
        let bestForSession = 0;
        let bestWeight: number | null = null;
        let bestReps: number | null = null;
        for (const s of ex.workout_exercise_sets ?? []) {
          if (s.is_completed === false) continue;
          const rawE1rm =
            typeof s.estimated_1rm === 'number' && s.estimated_1rm > 0
              ? s.estimated_1rm
              : typeof s.weight === 'number' && s.weight > 0 && typeof s.reps === 'number' && s.reps > 0
              ? s.reps === 1
                ? s.weight
                : s.weight * (1 + s.reps / 30)
              : 0;
          if (rawE1rm > bestForSession) {
            bestForSession = rawE1rm;
            bestWeight = typeof s.weight === 'number' ? s.weight : null;
            bestReps = typeof s.reps === 'number' ? s.reps : null;
          }
        }
        if (bestForSession <= 0) continue;
        let entry = byExercise.get(key);
        if (!entry) {
          entry = { displayName: ex.name.trim(), byDate: new Map() };
          byExercise.set(key, entry);
        }
        const prev = entry.byDate.get(dateStr)?.e1rm ?? 0;
        if (bestForSession > prev) {
          entry.byDate.set(dateStr, {
            e1rm: Math.round(bestForSession * 10) / 10,
            weight: bestWeight,
            reps: bestReps,
          });
        }
      }
    }

    const trends: StrengthTrendItem[] = [];
    for (const entry of byExercise.values()) {
      const points = Array.from(entry.byDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, info]) => ({ date, e1rm: info.e1rm, weight: info.weight, reps: info.reps }));
      if (points.length < 2) continue;
      const start = points[0].e1rm;
      const current = points[points.length - 1].e1rm;
      const deltaKg = Math.round((current - start) * 10) / 10;
      if (deltaKg <= 0 || start <= 0) continue;
      const deltaPct = Math.round(((current - start) / start) * 1000) / 10;
      trends.push({
        name: entry.displayName,
        start_e1rm: start,
        current_e1rm: current,
        delta_kg: deltaKg,
        delta_pct: deltaPct,
        points,
      });
    }

    trends.sort((a, b) => b.delta_pct - a.delta_pct || b.delta_kg - a.delta_kg);
    return trends.slice(0, 3);
  };

  const recent = computeWindow(Date.now() - 90 * 24 * 60 * 60 * 1000);
  return recent.length >= 3 ? recent : computeWindow(0);
}

function buildSnapshotPayload(
  activeTab: 'upcoming' | 'progress',
  timeframe: TimeframeKey,
  dashboard: AllTimeframeData | null,
  source: 'backend' | 'unavailable',
  error?: string,
  upcomingOverride?: UpcomingWorkout | null,
  userName?: string | null,
  recentWorkouts?: WorkoutDetail[],
  strengthTrends?: StrengthTrendItem[]
) {
  return {
    active_tab: activeTab,
    timeframe,
    data_source: source,
    backend_error: error ?? null,
    backend_url: VOLC_BACKEND_URL,
    user_name: userName ?? null,
    upcoming_workout: dashboard ? (upcomingOverride ?? cachedUpcomingWorkout) : null,
    active_session: dashboard ? activeSession : null,
    dashboard,
    ...(recentWorkouts ? { recent_workouts: recentWorkouts } : {}),
    ...(strengthTrends ? { strength_trends: strengthTrends } : {}),
  };
}

function createVolcMcpServer(getUserToken?: () => string | undefined): McpServer {
  const server = new McpServer(
    {
      name: 'volc',
      version: '1.0.0',
      icons: [
        {
          src: 'https://volc.uk/icon.png',
          mimeType: 'image/png',
        },
        {
          src: 'https://volc.uk/icon.svg',
          mimeType: 'image/svg+xml',
        },
      ],
    },
    {
      instructions:
        `[volc-mcp:${SERVER_HASH}] Only open_volc and refresh_volc render the interactive Volc app UI. All other tools (log_workout, update_workout_notes, get_progress, get_upcoming_workout, start_workout, toggle_set_complete, complete_workout) are headless and do not open a new app card. If we are discussing Volc and the app hasn't been shown recently (or after a batch of updates), use your judgment and call refresh_volc (or open_volc) if showing it would be helpful. When the user pastes raw workout notes or shorthand, format and upload them via log_workout (passing date when known). You can call check_mcp_version with expected_hash="${SERVER_HASH}" to detect if the server was updated mid-chat; if mismatched, tell the user to open a new chat.`,
    }
  );
  const effectiveToken = () => getUserToken?.() || VOLC_API_TOKEN;
  const fetchDashboard = () => fetchLiveDashboard(effectiveToken());

  registerAppResource(
  server,
  'Volc App UI',
  VOLC_URI,
  {
    description: 'Interactive Volc MCP App with Upcoming Workout & Progress tabs',
    mimeType: RESOURCE_MIME_TYPE,
  },
  async () => {
    const htmlPath = resolveAppHtmlPath();
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Volc MCP App bundle not found at ${htmlPath}. Run 'npm run build' in mcp-server/.`);
    }
    const html = fs.readFileSync(htmlPath, 'utf-8');
      return {
        contents: [
          {
            uri: VOLC_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: {
              ui: {
                csp: {
                  connectDomains: [],
                  resourceDomains: [],
                  frameDomains: [],
                },
              },
            },
          },
        ],
      };
  }
);

const renderVolcAppView = async (
  tab: 'upcoming' | 'progress',
  timeframe: TimeframeKey,
  verb: string
) => {
  const token = effectiveToken();
  const [{ data, source, error }, userName, workoutData] = await Promise.all([
    fetchDashboard(),
    fetchUserDisplayName(token),
    token ? fetchUserWorkouts(token) : Promise.resolve({ workouts: [], upcoming: null, rawUpcoming: null }),
  ]);

  if (!data) {
    return {
      content: [{ type: 'text' as const, text: `Volc unavailable: ${error || 'Backend unreachable.'}` }],
      structuredContent: buildSnapshotPayload(tab, timeframe, null, source, error, undefined, userName),
    };
  }

  const upcoming = workoutData.upcoming;
  const recentWorkouts = buildRecentWorkoutDetails(workoutData.workouts);
  const strengthTrends = computeStrengthTrends(workoutData.workouts);
  const payload = buildSnapshotPayload(
    tab,
    timeframe,
    data,
    source,
    undefined,
    upcoming,
    userName,
    recentWorkouts,
    strengthTrends
  );

  const workoutLine = upcoming
    ? `Next workout: ${upcoming.title} (${upcoming.exercises.length} exercises, ${upcoming.exercises.reduce((acc, ex) => acc + ex.sets, 0)} sets).`
    : 'No upcoming workout found.';

  return {
    content: [
      {
        type: 'text' as const,
        text: `Volc ${verb} on "${tab}" tab. ${workoutLine} Progress (${timeframe}): ${data[timeframe].actualMetrics.workouts} workouts, ${data[timeframe].actualMetrics.sets} sets.`,
      },
    ],
    structuredContent: payload,
  };
};

registerAppTool(
  server,
  'open_volc',
  {
    title: 'Open Volc',
    description:
      'Opens the inline Volc MCP App showing the Upcoming Workout (with Start button & exercise summary) and Progress (muscle balance spider chart, consistency heatmap, and metrics).',
    inputSchema: z.object({
      tab: z.enum(['upcoming', 'progress']).optional().describe('Initial tab to display (defaults to upcoming)'),
      timeframe: z
        .enum(['1week', '2weeks', '1month', '2months'])
        .optional()
        .describe('Initial timeframe for Progress tab (defaults to 1month)'),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
    },
    _meta: {
      ui: {
        resourceUri: VOLC_URI,
      },
    },
  },
  async (args) => renderVolcAppView(args.tab ?? 'upcoming', args.timeframe ?? '1month', 'opened')
);

registerAppTool(
  server,
  'refresh_volc',
  {
    title: 'Refresh Volc',
    description:
      'Renders a fresh inline Volc MCP App with the latest workouts and progress. Call this when discussing Volc after ~8+ messages since the app was last shown, or after completing a batch of workout uploads.',
    inputSchema: z.object({
      tab: z.enum(['upcoming', 'progress']).optional().describe('Initial tab to display (defaults to progress)'),
      timeframe: z
        .enum(['1week', '2weeks', '1month', '2months'])
        .optional()
        .describe('Initial timeframe for Progress tab (defaults to 1month)'),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
    },
    _meta: {
      ui: {
        resourceUri: VOLC_URI,
      },
    },
  },
  async (args) => renderVolcAppView(args.tab ?? 'progress', args.timeframe ?? '1month', 'refreshed')
);

server.registerTool(
  'get_progress',
  {
    title: 'Get Volc Progress',
    description: 'Fetches Volc dashboard progress metrics, muscle balance, and consistency calendar data (headless, does not open UI).',
    inputSchema: z.object({
      timeframe: z
        .enum(['1week', '2weeks', '1month', '2months'])
        .optional()
        .describe('Timeframe for progress metrics and consistency data (defaults to 1month)'),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
    },
  },
  async (args) => {
    const timeframe = args.timeframe ?? '1month';
    const token = effectiveToken();
    const [{ data, source, error }, workoutData] = await Promise.all([
      fetchDashboard(),
      token ? fetchUserWorkouts(token) : Promise.resolve({ workouts: [], upcoming: null, rawUpcoming: null }),
    ]);
    if (!data) {
      return {
        content: [{ type: 'text', text: `Volc unavailable: ${error || 'Backend unreachable.'}` }],
        structuredContent: buildSnapshotPayload('progress', timeframe, null, source, error),
      };
    }
    const tf = data[timeframe];
    const recentWorkouts = buildRecentWorkoutDetails(workoutData.workouts);
    const strengthTrends = computeStrengthTrends(workoutData.workouts);
    return {
      content: [
        {
          type: 'text',
          text: `Progress (${timeframe}): ${tf.actualMetrics.workouts} workouts, ${tf.actualMetrics.exercises} exercises, ${tf.actualMetrics.sets} sets.`,
        },
      ],
      structuredContent: buildSnapshotPayload(
        'progress',
        timeframe,
        data,
        source,
        undefined,
        workoutData.upcoming,
        undefined,
        recentWorkouts,
        strengthTrends
      ),
    };
  }
);

server.registerTool(
  'get_upcoming_workout',
  {
    title: 'Get Upcoming Workout',
    description: 'Returns the next scheduled Volc workout summary with exercise names, sets, and rep ranges (headless, does not open UI).',
    inputSchema: z.object({}),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
    },
  },
  async () => {
    const token = effectiveToken();
    const { data, source, error } = await fetchDashboard();
    if (!data || !token) {
      return {
        content: [{ type: 'text', text: `Volc unavailable: ${error || 'Backend unreachable.'}` }],
        structuredContent: buildSnapshotPayload('upcoming', '1month', null, source, error),
      };
    }
    const { upcoming } = await fetchUserWorkouts(token);
    if (!upcoming) {
      return {
        content: [{ type: 'text', text: 'No upcoming or template workout found in your Volc account.' }],
        structuredContent: buildSnapshotPayload('upcoming', '1month', data, source, undefined, null),
      };
    }
    const lines = upcoming.exercises.map(
      (ex) => `- ${ex.name}: ${ex.sets} × ${ex.repRange} (${ex.targetWeight})`
    );
    return {
      content: [
        {
          type: 'text',
          text: `Upcoming: ${upcoming.title}\n${lines.join('\n')}`,
        },
      ],
      structuredContent: buildSnapshotPayload('upcoming', '1month', data, source, undefined, upcoming),
    };
  }
);

server.registerTool(
  'start_workout',
  {
    title: 'Start Workout',
    description: 'Starts the next scheduled Volc workout in the backend and initializes set tracking (headless, does not open UI).',
    inputSchema: z.object({
      workout_id: z
        .string()
        .optional()
        .describe('Optional workout UUID to start; defaults to the next scheduled or template workout'),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  async (args) => {
    const token = effectiveToken();
    if (!token) {
      return {
        content: [{ type: 'text', text: 'Volc unavailable: Not authenticated — sign in with Apple first.' }],
        structuredContent: buildSnapshotPayload('upcoming', '1month', null, 'unavailable', 'Not authenticated.'),
      };
    }

    const { workouts, rawUpcoming } = await fetchUserWorkouts(token);
    const baseWorkout = (args.workout_id ? workouts.find((w) => w.id === args.workout_id) : null) || rawUpcoming;
    if (!baseWorkout) {
      throw new Error('No workout found to start.');
    }

    // Reuse baseWorkout only if it was created today and still has incomplete sets;
    // otherwise start a fresh workout dated today so historical workouts aren't overwritten.
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const isFromToday = typeof baseWorkout.created_at === 'string' && baseWorkout.created_at.startsWith(todayPrefix);
    const hasIncomplete =
      isFromToday &&
      !baseWorkout.is_template &&
      (baseWorkout.workout_exercises ?? []).some((ex) =>
        (ex.workout_exercise_sets ?? []).some((s) => s.is_completed !== true)
      );

    let targetWorkout: BackendWorkout;
    if (hasIncomplete) {
      targetWorkout = baseWorkout;
    } else {
      const newPayload: BackendWorkout = {
        id: crypto.randomUUID(),
        name: baseWorkout.name,
        notes: baseWorkout.notes || '',
        is_template: false,
        workout_exercises: (baseWorkout.workout_exercises ?? []).map((ex, idx) => ({
          id: crypto.randomUUID(),
          definition_id: ex.definition_id,
          name: ex.name,
          order_index: ex.order_index ?? idx,
          notes: ex.notes,
          workout_exercise_sets: (ex.workout_exercise_sets ?? []).map((s, sIdx) => ({
            id: crypto.randomUUID(),
            set_number: s.set_number ?? sIdx + 1,
            weight: s.weight ?? null,
            reps: s.reps ?? null,
            rpe: s.rpe ?? null,
            is_completed: false,
          })),
        })),
      };
      targetWorkout = await persistWorkoutToBackend(token, newPayload, 'POST');
    }

    activeBackendWorkout = targetWorkout;
    const mapped = mapBackendWorkoutToUpcoming(targetWorkout);
    cachedUpcomingWorkout = mapped;

    const logs: ActiveSetLog[] = [];
    for (const ex of targetWorkout.workout_exercises ?? []) {
      const exId = ex.id || ex.name;
      for (const s of ex.workout_exercise_sets ?? []) {
        logs.push({
          exerciseId: exId,
          setIndex: s.set_number,
          reps: s.reps ?? 8,
          weight: s.weight ? `${s.weight} kg` : 'BW',
          completed: Boolean(s.is_completed),
        });
      }
    }

    activeSession = {
      sessionId: targetWorkout.id,
      workoutId: targetWorkout.id,
      title: mapped.title,
      startedAt: new Date().toISOString(),
      completedAt: null,
      status: 'in_progress',
      logs,
    };

    const { data, source, error } = await fetchDashboard();
    return {
      content: [
        {
          type: 'text',
          text: `Started workout "${mapped.title}" (${logs.length} total sets) in Volc backend.`,
        },
      ],
      structuredContent: buildSnapshotPayload('upcoming', '1month', data, source, error, mapped),
    };
  }
);

server.registerTool(
  'toggle_set_complete',
  {
    title: 'Toggle Set Complete',
    description: 'Marks a set in the active Volc workout session as completed or incomplete and saves to the backend (headless).',
    inputSchema: z.object({
      exercise_id: z.string().describe('Exercise ID or name from the active workout session'),
      set_index: z.number().int().positive().describe('1-based set number to toggle'),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  async (args) => {
    const token = effectiveToken();
    if (!activeSession || !activeBackendWorkout || !token) {
      throw new Error('No active workout session. Call start_workout first.');
    }

    const target = activeSession.logs.find(
      (l) => l.exerciseId === args.exercise_id && l.setIndex === args.set_index
    );
    if (target) {
      target.completed = !target.completed;
    }

    // Mirror completion state into activeBackendWorkout and persist via PUT /workouts/{id}
    for (const ex of activeBackendWorkout.workout_exercises ?? []) {
      if ((ex.id || ex.name) === args.exercise_id) {
        for (const s of ex.workout_exercise_sets ?? []) {
          if (s.set_number === args.set_index && target) {
            s.is_completed = target.completed;
          }
        }
      }
    }
    activeBackendWorkout = await persistWorkoutToBackend(token, activeBackendWorkout, 'PUT');

    const completedCount = activeSession.logs.filter((l) => l.completed).length;
    return {
      content: [
        {
          type: 'text',
          text: `Saved set ${args.set_index} for ${args.exercise_id} (${completedCount}/${activeSession.logs.length} sets complete).`,
        },
      ],
      structuredContent: buildSnapshotPayload('upcoming', '1month', null, 'backend'),
    };
  }
);

server.registerTool(
  'complete_workout',
  {
    title: 'Complete Workout',
    description: 'Finishes the active workout session, persists all completed sets and optional notes to the Volc backend, and refreshes Progress (headless).',
    inputSchema: z.object({
      completed_sets: z
        .array(
          z.object({
            exercise_id: z.string().describe('Exercise ID or name from the active workout session'),
            set_index: z.number().int().positive().describe('1-based set number'),
            completed: z.boolean().describe('Whether the set was completed'),
          })
        )
        .optional()
        .describe('Optional list of final set completion states; if omitted, marks all sets complete when none are checked yet'),
      notes: z.string().optional().describe('Optional session notes to save on completion'),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  async (args) => {
    const token = effectiveToken();
    if (!activeSession || !activeBackendWorkout || !token) {
      throw new Error('No active workout session to complete.');
    }

    if (Array.isArray(args.completed_sets) && args.completed_sets.length > 0) {
      for (const item of args.completed_sets) {
        const log = activeSession.logs.find(
          (l) => l.exerciseId === item.exercise_id && l.setIndex === item.set_index
        );
        if (log) log.completed = item.completed;
      }
    } else if (!activeSession.logs.some((l) => l.completed)) {
      for (const l of activeSession.logs) l.completed = true;
    }

    if (typeof args.notes === 'string' && args.notes.trim()) {
      activeBackendWorkout.notes = args.notes.trim();
    }

    for (const ex of activeBackendWorkout.workout_exercises ?? []) {
      for (const s of ex.workout_exercise_sets ?? []) {
        const log = activeSession.logs.find(
          (l) => l.exerciseId === (ex.id || ex.name) && l.setIndex === s.set_number
        );
        if (log) s.is_completed = log.completed;
      }
    }
    await persistWorkoutToBackend(token, activeBackendWorkout, 'PUT');

    activeSession.status = 'completed';
    activeSession.completedAt = new Date().toISOString();
    const completedSets = activeSession.logs.filter((l) => l.completed).length;

    const { data, source, error } = await fetchDashboard();
    return {
      content: [
        {
          type: 'text',
          text: `Completed "${activeSession.title}" (${completedSets} sets saved to Volc). Ask the user how the workout went and log any notes or weight fluctuations with update_workout_notes.`,
        },
      ],
      structuredContent: buildSnapshotPayload('progress', '1week', data, source, error),
    };
  }
);

server.registerTool(
  'update_workout_notes',
  {
    title: 'Update Workout Notes',
    description: 'Saves notes or weight/rep fluctuations from the user back to the latest or active Volc workout (headless, does not open UI).',
    inputSchema: z.object({
      notes: z.string().min(1).describe('Notes or weight/rep adjustments to append to the workout'),
      workout_id: z
        .string()
        .optional()
        .describe('Optional workout UUID; defaults to the active or upcoming workout'),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  async (args) => {
    const token = effectiveToken();
    if (!token) {
      throw new Error('Not authenticated — sign in with Apple first.');
    }
    const target =
      (activeBackendWorkout && (!args.workout_id || activeBackendWorkout.id === args.workout_id)
        ? activeBackendWorkout
        : null) || (await fetchUserWorkouts(token)).rawUpcoming;

    if (!target) {
      throw new Error('No workout found to update.');
    }
    target.notes = target.notes ? `${target.notes}\n${args.notes.trim()}` : args.notes.trim();
    await persistWorkoutToBackend(token, target, 'PUT');
    return {
      content: [
        {
          type: 'text',
          text: `Saved notes to "${target.name}" in Volc.`,
        },
      ],
    };
  }
);

server.registerTool(
  'check_mcp_version',
  {
    title: 'Check MCP Server Version',
    description:
      'Returns the running Volc MCP server build hash and checks if it matches the hash seen when this chat started. If mismatched, tell the user to open a new chat to load the updated MCP tools.',
    inputSchema: z.object({
      expected_hash: z
        .string()
        .optional()
        .describe('Optional build hash remembered from the start of the conversation.'),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
    },
  },
  async (args) => {
    const matches = args.expected_hash ? args.expected_hash.trim() === SERVER_HASH : true;
    const message = matches
      ? `Volc MCP server is up to date (hash: ${SERVER_HASH}, started: ${SERVER_STARTED_AT}).`
      : `Volc MCP server was updated (chat expected "${args.expected_hash}", running server is "${SERVER_HASH}"). Ask the user to open a new chat (or refresh the Volc connector) to pick up the latest MCP tools and UI.`;
    return {
      content: [{ type: 'text', text: message }],
      structuredContent: {
        server_hash: SERVER_HASH,
        expected_hash: args.expected_hash ?? null,
        matches,
        started_at: SERVER_STARTED_AT,
        action_required: matches ? null : 'open_new_chat',
      },
    };
  }
);

server.registerTool(
  'log_workout',
  {
    title: 'Log Workout',
    description:
      'Formats and uploads a completed (or planned) workout with date, exercises, sets, reps, weights, RPE, duration, distance, and notes directly to Volc (headless, does not open UI). Always include every movement in `exercises` — including cardio (runs, rides, rows, swims, walks, hikes) with `distance` (km) and/or `duration` (seconds) on the set, never as an empty note-only workout. Use natural exercise names; Volc automatically routes them to canonical exercise definition IDs for analytics. Call refresh_volc after finishing a batch if the user should see the updated app.',
    inputSchema: z.object({
      name: z.string().describe('Workout title, e.g. "Push & Arms" or "Evening 9k Run"'),
      date: z
        .string()
        .optional()
        .describe('Workout date as YYYY-MM-DD or ISO-8601 timestamp (defaults to now; cannot be in the future).'),
      notes: z.string().optional().describe('Overall workout notes'),
      unit: z.enum(['kg', 'lbs']).optional().describe('Default weight unit for sets if not specified per set (defaults to kg).'),
      is_completed: z.boolean().optional().describe('Defaults to true'),
      exercises: z
        .array(
          z.object({
            name: z.string().describe('Natural or canonical exercise name (e.g. "Bench Press", "Running (Outdoor)", "RDL")'),
            definition_id: z.string().optional().describe('Optional canonical exercise definition UUID (auto-resolved by Volc if omitted)'),
            notes: z.string().optional().describe('Optional exercise-specific notes'),
            unit: z.enum(['kg', 'lbs']).optional().describe('Weight unit override for this exercise'),
            sets: z.array(
              z.object({
                weight: z.number().nullable().optional().describe('Weight value (null for bodyweight/cardio)'),
                unit: z.enum(['kg', 'lbs']).optional().describe('Weight unit override for this set'),
                reps: z.number().int().nonnegative().nullable().optional().describe('Repetitions completed'),
                rpe: z.number().min(1).max(10).nullable().optional().describe('Rate of perceived exertion (1-10)'),
                duration: z.union([z.string(), z.number()]).nullable().optional().describe('Duration in seconds (or string)'),
                distance: z.number().nullable().optional().describe('Distance in km (for cardio)'),
                is_completed: z.boolean().optional().describe('Whether the set is completed (defaults to workout is_completed)'),
              })
            ).describe('Ordered list of sets for this exercise'),
          })
        )
        .min(1, 'Include at least one exercise (including cardio activities like Running, Cycling, Rowing, etc.).'),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  async (args) => {
    const token = effectiveToken();
    if (!token) {
      throw new Error('Not authenticated — sign in with Apple first.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    let workoutDate = now;
    if (args.date && args.date.trim()) {
      const raw = args.date.trim();
      const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00.000Z` : raw;
      const parsed = new Date(normalized);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid workout date "${args.date}". Use YYYY-MM-DD or ISO-8601.`);
      }
      if (parsed.getTime() > now.getTime() + 5 * 60_000) {
        throw new Error('You cannot log a workout in the future.');
      }
      workoutDate = parsed;
    }
    const createdIso = workoutDate.toISOString();
    const completed = args.is_completed ?? true;
    const workoutId = crypto.randomUUID();

    const toKg = (weight: number | null | undefined, unit: 'kg' | 'lbs'): number | null => {
      if (weight == null || Number.isNaN(weight)) return null;
      const kg = unit === 'lbs' ? weight * 0.45359237 : weight;
      return Math.round(kg * 100) / 100;
    };

    const payload: BackendWorkout = {
      id: workoutId,
      name: args.name.trim() || 'Workout',
      notes: args.notes?.trim() || '',
      is_template: false,
      created_at: createdIso,
      updated_at: nowIso,
      workout_exercises: args.exercises.map((ex, exIdx) => {
        const exerciseId = crypto.randomUUID();
        const exUnit = ex.unit ?? args.unit ?? 'kg';
        return {
          id: exerciseId,
          definition_id: ex.definition_id || undefined,
          workout_id: workoutId,
          name: ex.name,
          notes: ex.notes || undefined,
          order_index: exIdx,
          created_at: createdIso,
          updated_at: nowIso,
          workout_exercise_sets: ex.sets.map((s, sIdx) => ({
            id: crypto.randomUUID(),
            exercise_id: exerciseId,
            set_number: sIdx + 1,
            weight: toKg(s.weight, s.unit ?? exUnit),
            reps: s.reps ?? null,
            rpe: s.rpe ?? null,
            duration: s.duration != null ? String(s.duration) : null,
            distance: s.distance ?? null,
            is_completed: s.is_completed ?? completed,
            created_at: createdIso,
            updated_at: nowIso,
          })),
        };
      }),
    };

    const saved = await persistWorkoutToBackend(token, payload, 'POST');
    const totalSets = args.exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
    const routedSummary = (saved.workout_exercises ?? [])
      .map((ex) => `${ex.name}${ex.definition_id ? ' [canonical]' : ' [unmapped]'}`)
      .join(', ');
    const { data, source, error } = await fetchDashboard();

    return {
      content: [
        {
          type: 'text',
          text: `Uploaded "${saved.name || args.name}" (${createdIso.slice(0, 10)}, ${args.exercises.length} exercises, ${totalSets} sets) to Volc.${routedSummary ? ` Routed: ${routedSummary}.` : ''}`,
        },
      ],
      structuredContent: buildSnapshotPayload('progress', '1week', data, source, error),
    };
  }
);

  return server;
}

function setCorsHeaders(res: http.ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, mcp-session-id, mcp-protocol-version'
  );
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
}

async function readNodeBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

async function nodeToWebRequest(req: http.IncomingMessage): Promise<Request> {
  const host = req.headers.host || '127.0.0.1';
  const url = `http://${host}${req.url || '/'}`;
  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) {
      for (const v of val) headers.append(key, v);
    } else if (val !== undefined) {
      headers.set(key, val);
    }
  }
  const method = req.method || 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody ? await readNodeBody(req) : undefined;
  return new Request(url, {
    method,
    headers,
    body: body && body.length > 0 ? new Uint8Array(body) : undefined,
  });
}

async function sendWebResponse(res: http.ServerResponse, webRes: Response) {
  setCorsHeaders(res);
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'transfer-encoding') {
      res.setHeader(key, value);
    }
  });
  if (!webRes.body) {
    res.end();
    return;
  }
  const reader = webRes.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } finally {
    res.end();
  }
}

async function startHttpServer(port: number) {
  const bearerToken = process.env.MCP_BEARER_TOKEN || '';
  const oauthEnabled = isOAuthEnabled();

  const httpServer = http.createServer(async (req, res) => {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const rawPath = (req.url || '/').split('?')[0];
    const reqPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
    if (reqPath === '/health' || reqPath === '/mcp/health' || reqPath === '/volc/mcp/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'volc-mcp',
          oauth: oauthEnabled,
          stateless: true,
          hash: SERVER_HASH,
          started_at: SERVER_STARTED_AT,
        })
      );
      return;
    }

    if (await handleOAuthRequest(req, res, readNodeBody)) {
      return;
    }

    if (reqPath !== '/mcp' && reqPath !== '/volc/mcp' && reqPath !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    let userSupabaseToken: string | undefined;
    if (oauthEnabled) {
      const tokenSession = await getTokenSession(req.headers.authorization);
      if (!tokenSession) {
        sendUnauthorized(res, req);
        return;
      }
      userSupabaseToken = tokenSession.supabaseAccessToken;
    } else if (bearerToken) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${bearerToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
    }

    try {
      const webReq = await nodeToWebRequest(req);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      const mcpServer = createVolcMcpServer(() => userSupabaseToken);
      await mcpServer.connect(transport);
      const webRes = await transport.handleRequest(webReq);
      await sendWebResponse(res, webRes);
    } catch (err) {
      console.error('HTTP MCP request error:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
      } else {
        res.end();
      }
    }
  });

  httpServer.listen(port, '127.0.0.1', () => {
    console.error(`Volc MCP Streamable HTTP server listening on http://127.0.0.1:${port}/mcp`);
  });
}

async function main() {
  const useHttp = process.argv.includes('--http') || process.env.MCP_TRANSPORT === 'http';
  if (useHttp) {
    const port = Number.parseInt(process.env.PORT || '8016', 10) || 8016;
    await startHttpServer(port);
    return;
  }

  const server = createVolcMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Failed to start Volc MCP server:', err);
  process.exit(1);
});
