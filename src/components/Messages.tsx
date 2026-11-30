import type { ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";
import { useBatch } from "../store/useBatch";

/** Por qué no se pudo empezar y qué archivos quedaron afuera. */
export function Messages({ action }: { action?: ReactNode }) {
  const { error, rejected, dismissRejected } = useBatch();
  if (!error && rejected.length === 0) return null;

  return (
    <div className="w-full space-y-2 text-left">
      {error && (
        <div role="alert" className="card err flex flex-wrap items-center justify-between gap-3 px-3 py-2">
          <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 text-red-ink">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{error}</span>
          </p>
          {action}
        </div>
      )}
      {rejected.length > 0 && (
        <div role="alert" className="card warn px-3 py-2">
          <div className="flex items-start gap-2 text-amber-ink">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              {rejected.length === 1 ? (
                <>
                  <span className="num break-words text-[13px]">{rejected[0].name}</span> quedó afuera. {rejected[0].reason}.
                </>
              ) : (
                `${rejected.length} archivos quedaron afuera. Soltá imágenes, audio o video.`
              )}
            </p>
            <button onClick={dismissRejected} aria-label="Cerrar aviso" className="grid size-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-paper">
              <X size={14} aria-hidden />
            </button>
          </div>
          {rejected.length > 1 && (
            <details className="mt-1 pl-6 text-[13px]">
              <summary className="cursor-pointer text-ink-2">Ver cuáles</summary>
              <ul className="mt-1 max-h-32 divide-y divide-ink-line overflow-y-auto">
                {rejected.map((r, i) => (
                  <li key={i} className="flex justify-between gap-4 py-1">
                    <span className="num min-w-0 truncate text-[12px]" title={r.name}>{r.name}</span>
                    <span className="shrink-0 text-ink-2">{r.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
