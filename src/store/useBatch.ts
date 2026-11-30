import { create } from "zustand";
import * as ipc from "../lib/ipc";
import { DEFAULT_FORMAT } from "../lib/formats";
import type {
  Conflict, ConflictPolicy, Failure, GroupSettings, JobSpec, MediaItem,
  MediaKind, Notice, Rejected, ThreadProfile,
} from "../types";

type Phase = "idle" | "ready" | "running" | "done";

interface Progress { done: number; total: number; activeThreads: number; etaSeconds: number | null }
interface Result {
  succeeded: number; skipped: number; failures: Failure[];
  notices: Notice[]; passthrough: number;
  elapsedMs: number; bytesSaved: number; outputDir: string; logPath: string;
}

interface BatchState {
  phase: Phase;
  items: MediaItem[];
  settings: Record<MediaKind, GroupSettings>;
  overrides: Record<string, Partial<GroupSettings>>;
  outputDir: string | null;
  conflicts: Conflict[];
  conflictPolicy: ConflictPolicy;
  threadProfile: ThreadProfile;
  progress: Progress | null;
  result: Result | null;
  /** Se están reconociendo archivos. */
  scanning: boolean;
  /** Lo que se soltó y no se puede convertir, con el motivo. */
  rejected: Rejected[];
  /** Por qué no se pudo empezar (carpeta de destino, escaneo...). */
  error: string | null;

  init: () => Promise<void>;
  addPaths: (paths: string[]) => Promise<void>;
  removeItem: (id: string) => void;
  setGroup: (kind: MediaKind, patch: Partial<GroupSettings>) => void;
  setOverride: (id: string, patch: Partial<GroupSettings> | null) => void;
  setOutputDir: (dir: string, remember: boolean) => void;
  setConflictPolicy: (p: ConflictPolicy) => void;
  refreshConflicts: () => Promise<void>;
  jobs: () => JobSpec[];
  start: () => Promise<void>;
  retryFailed: () => Promise<void>;
  dismissRejected: () => void;
  reset: () => void;
}

const DIR_KEY = "conversor.outputDir";
let conflictCheckId = 0;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useBatch = create<BatchState>((set, get) => ({
  phase: "idle",
  items: [],
  settings: {
    image: { format: DEFAULT_FORMAT.image, preset: "lossless" },
    audio: { format: DEFAULT_FORMAT.audio, preset: "lossless" },
  },
  overrides: {},
  outputDir: null,
  conflicts: [],
  conflictPolicy: "rename",
  threadProfile: "balanced",
  progress: null,
  result: null,
  scanning: false,
  rejected: [],
  error: null,

  init: async () => {
    const info = await ipc.getSystemInfo();
    const saved = localStorage.getItem(DIR_KEY);
    set({ outputDir: saved ?? info.defaultOutputDir });
  },

  addPaths: async (paths) => {
    if (get().phase === "running" || get().scanning || paths.length === 0) return;
    set({ scanning: true, rejected: [], error: null });
    try {
      const { items: found, rejected } = await ipc.scanPaths(paths);
      const known = new Set(get().items.map((i) => i.path));
      const fresh = found.filter((i) => !known.has(i.path));
      set((s) => ({
        scanning: false,
        rejected,
        error: found.length + rejected.length === 0 ? "La carpeta está vacía. Probá con otra." : null,
        items: [...s.items, ...fresh],
        phase: found.length > 0 ? "ready" : s.phase,
      }));
    } catch (e) {
      set({ scanning: false, error: `No se pudieron leer los archivos: ${message(e)}. Probá de nuevo.` });
    }
  },

  removeItem: (id) =>
    set((s) => {
      const items = s.items.filter((i) => i.id !== id);
      return { items, phase: items.length ? s.phase : "idle" };
    }),

  setGroup: (kind, patch) =>
    set((s) => ({ settings: { ...s.settings, [kind]: { ...s.settings[kind], ...patch } } })),

  setOverride: (id, patch) =>
    set((s) => {
      const next = { ...s.overrides };
      if (patch === null) delete next[id];
      else next[id] = { ...next[id], ...patch };
      return { overrides: next };
    }),

  setOutputDir: (dir, remember) => {
    if (remember) localStorage.setItem(DIR_KEY, dir);
    set({ outputDir: dir, error: null });
  },

  setConflictPolicy: (conflictPolicy) => set({ conflictPolicy }),

  jobs: () => {
    const { items, settings, overrides } = get();
    return items.map((item) => {
      const base = settings[item.kind];
      const o = overrides[item.id] ?? {};
      return {
        item,
        targetFormat: o.format ?? base.format,
        preset: o.preset ?? base.preset,
      };
    });
  },

  refreshConflicts: async () => {
    const { outputDir } = get();
    if (!outputDir) return;
    const jobs = get().jobs();
    const signature = JSON.stringify(jobs.map(({ item, targetFormat }) => [item.id, item.path, targetFormat]));
    const requestId = ++conflictCheckId;
    const conflicts = await ipc.checkConflicts(jobs, outputDir);
    const current = get();
    const currentSignature = JSON.stringify(
      current.jobs().map(({ item, targetFormat }) => [item.id, item.path, targetFormat])
    );
    if (
      requestId === conflictCheckId &&
      current.outputDir === outputDir &&
      currentSignature === signature
    ) {
      set({ conflicts });
    }
  },

  start: async () => {
    const { outputDir, conflictPolicy, threadProfile } = get();
    if (!outputDir || get().scanning) return;
    set({ phase: "running", progress: null, result: null, rejected: [], error: null });
    try {
      await ipc.startConversion(
        { jobs: get().jobs(), outputDir, conflictPolicy, threadProfile },
        (e) => {
          if (e.event === "progress") set({ progress: e.data });
          if (e.event === "finished") set({ phase: "done", result: e.data });
        }
      );
    } catch (e) {
      // No empezó (o se cortó): se vuelve al lote, con los archivos intactos y el motivo a la vista.
      set({ phase: "ready", progress: null, error: message(e) });
    }
  },

  retryFailed: async () => {
    if (get().scanning) return;
    const failed = new Set(get().result?.failures.map((f) => f.itemId));
    set((s) => ({ items: s.items.filter((i) => failed.has(i.id)) }));
    await get().start();
  },

  dismissRejected: () => set({ rejected: [] }),

  reset: () =>
    set({
      phase: "idle", items: [], overrides: {}, conflicts: [], progress: null, result: null,
      rejected: [], error: null,
    }),
}));
