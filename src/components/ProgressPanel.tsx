import { useState } from "react";
import { AlertTriangle, FolderOpen, Info, RefreshCw } from "lucide-react";
import { cancelConversion, openConversionLog, openOutputDirectory } from "../lib/ipc";
import { formatBytes, formatDuration } from "../lib/formats";
import { explain } from "../lib/problems";
import { useBatch } from "../store/useBatch";
import { Status } from "./Status";
import type { Notice } from "../types";

const SEGMENTS = 40;

export function ProgressPanel() {
  const { phase, items, progress, result, retryFailed, reset } = useBatch();
  const [actionError, setActionError] = useState<string | null>(null);

  const openLocation = async (open: () => Promise<void>) => {
    setActionError(null);
    try {
      await open();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    }
  };

  if (phase === "running") {
    const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0;
    const total = progress?.total ?? items.length;
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto p-6">
        <div className="w-full max-w-2xl space-y-5">
          <Status state="running" />
          <div className="flex items-end justify-between gap-4">
            <h1 className="title">
              <span className="num">{progress?.done ?? 0}</span> de{" "}
              <span className="num">{total}</span> {total === 1 ? "archivo" : "archivos"}
            </h1>
            <span className="num text-2xl">{pct}%</span>
          </div>
          <div className="seg" role="progressbar" aria-label="Progreso" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            {Array.from({ length: SEGMENTS }, (_, i) => (
              <i key={i} className={i < Math.floor((pct / 100) * SEGMENTS) ? "f" : undefined} />
            ))}
          </div>
          <p className="num text-[12px] text-ink-2">
            {progress ? `${progress.activeThreads} en paralelo` : "Preparando"}
            {progress?.etaSeconds != null && ` · quedan ${formatDuration(progress.etaSeconds)}`}
          </p>
          <button onClick={cancelConversion} className="btn btn-line">Cancelar</button>
        </div>
      </div>
    );
  }

  if (!result) return null;
  const problems = result.failures.length;
  const pending = Math.max(0, items.length - result.succeeded - result.skipped - problems);
  const allFailed = problems > 0 && problems === items.length;
  const state = allFailed ? "error" : problems > 0 || pending > 0 ? "warn" : "done";
  const title = allFailed
    ? "No se pudo convertir"
    : pending > 0
      ? "Conversión cancelada"
      : problems > 0
        ? "Terminó con avisos"
        : "Listo";

  return (
    <div className="flex h-full overflow-y-auto p-6">
      <div className="m-auto w-full max-w-2xl space-y-5">
        <div className="space-y-2">
          <Status state={state} />
          <h1 className="title">{title}</h1>
        </div>

        <dl className="card grid grid-cols-3 divide-x divide-ink-line">
          <Stat label={result.succeeded === 1 ? "Convertido" : "Convertidos"} value={String(result.succeeded)} />
          <Stat label="Tiempo" value={formatDuration(result.elapsedMs / 1000)} />
          <Stat label={result.bytesSaved >= 0 ? "Espacio ahorrado" : "Espacio extra"} value={formatBytes(Math.abs(result.bytesSaved))} />
        </dl>

        <div className="space-y-1 text-ink-2">
          <p className="num break-all text-[12px]">Destino: {result.outputDir}</p>
          {pending > 0 && (
            <p>{pending === 1 ? "1 archivo quedó sin convertir." : `${pending} archivos quedaron sin convertir.`}</p>
          )}
          {result.skipped > 0 && (
            <p>
              {result.skipped === 1
                ? "1 archivo se omitió porque ya existía."
                : `${result.skipped} archivos se omitieron porque ya existían.`}
            </p>
          )}
          {result.passthrough > 0 && (
            <p>
              {result.passthrough === 1
                ? "1 archivo se copió sin recodificar"
                : `${result.passthrough} archivos se copiaron sin recodificar`}
              : el contenido quedó idéntico al original.
            </p>
          )}
        </div>

        {problems > 0 && (
          <section className="card err" aria-label="Archivos con problemas">
            <h2 className="flex items-center gap-2 px-4 pt-3 font-semibold text-red-ink">
              <AlertTriangle size={16} aria-hidden />
              {problems === 1 ? "1 archivo con problemas" : `${problems} archivos con problemas`}
            </h2>
            <ul className="max-h-60 divide-y divide-ink-line overflow-y-auto px-4 py-1">
              {result.failures.map((f) => {
                const { what, fix } = explain(f.reason);
                return (
                  <li key={f.itemId} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <span className="num truncate text-[12px] leading-5" title={f.name}>{f.name}</span>
                    <span className="min-w-0 break-words">
                      <span className="block leading-5 font-medium">{what}</span>
                      <span className="block text-[13px] text-ink-2">{fix}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2 border-t border-ink-line p-3">
              <button onClick={retryFailed} className="btn btn-line">
                <RefreshCw size={14} aria-hidden /> Reintentar
              </button>
              <button onClick={() => openLocation(openConversionLog)} className="btn btn-text">
                Abrir registro técnico
              </button>
            </div>
          </section>
        )}

        {result.notices.length > 0 && <NoticeList notices={result.notices} />}

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => openLocation(openOutputDirectory)} className="btn btn-ink btn-big">
            <FolderOpen size={16} aria-hidden /> Abrir carpeta de destino
          </button>
          <button onClick={reset} className="btn btn-text">Convertir más archivos</button>
        </div>
        {actionError && (
          <p role="alert" className="flex items-start gap-2 text-red-ink">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">No se pudo abrir: {actionError}. Fijate que siga en su lugar y probá de nuevo.</span>
          </p>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end p-3">
      <dt className="lbl">{label}</dt>
      <dd className="num text-xl">{value}</dd>
    </div>
  );
}

/** Agrupa por mensaje: 200 archivos con el mismo ajuste son 1 aviso, no 200. */
function groupNotices(notices: Notice[]) {
  const map = new Map<string, string[]>();
  for (const n of notices) {
    const names = map.get(n.message) ?? [];
    names.push(n.name);
    map.set(n.message, names);
  }
  return [...map]
    .map(([message, names]) => ({ message, names }))
    .sort((a, b) => b.names.length - a.names.length);
}

function NoticeList({ notices }: { notices: Notice[] }) {
  const groups = groupNotices(notices);
  return (
    <section className="card" aria-label="Avisos">
      <h2 className="flex items-center gap-2 px-4 pt-3 font-semibold">
        <Info size={16} className="text-prod" aria-hidden /> Ajustes aplicados
      </h2>
      <p className="px-4 pt-1 text-sm text-ink-2">
        Estos archivos se convirtieron bien, pero el formato de destino exigió un cambio.
      </p>
      <ul className="divide-y divide-ink-line px-4 py-2">
        {groups.map((g) => (
          <li key={g.message} className="py-2 text-sm">
            <details>
              <summary className="cursor-pointer list-none">
                <span>{g.message}</span>{" "}
                <span className="text-ink-2">
                  ({g.names.length} {g.names.length === 1 ? "archivo" : "archivos"})
                </span>
              </summary>
              <ul className="mt-2 num max-h-40 space-y-0.5 overflow-y-auto pl-3 text-[12px] text-ink-2">
                {g.names.map((n, i) => (
                  <li key={i} className="truncate">{n}</li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
