import { useEffect } from "react";
import { AlertTriangle, FolderOpen, Plus, RotateCcw } from "lucide-react";
import { pickFiles, pickFolder } from "../lib/ipc";
import { useBatch } from "../store/useBatch";
import { GroupCard } from "./GroupCard";
import { Messages } from "./Messages";
import { Status } from "./Status";
import type { ConflictPolicy } from "../types";

const POLICIES: { value: ConflictPolicy; label: string }[] = [
  { value: "rename", label: "Renombrar" },
  { value: "skip", label: "Omitir" },
  { value: "overwrite", label: "Sobrescribir" },
];

export function BatchPanel() {
  const s = useBatch();
  const images = s.items.filter((i) => i.kind === "image");
  const audio = s.items.filter((i) => i.kind === "audio");

  // Aviso previo: ¿ya existen archivos con el mismo nombre en el destino?
  useEffect(() => {
    s.refreshConflicts();
  }, [s.items, s.settings, s.overrides, s.outputDir]);

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1.5">
            <Status state={s.scanning ? "scanning" : s.error ? "error" : "idle"} />
            <h1 className="title">
              {s.items.length} {s.items.length === 1 ? "archivo listo" : "archivos listos"}
            </h1>
          </div>
          <div className="flex gap-2">
            <button
              onClick={async () => s.addPaths(await pickFiles())}
              disabled={s.scanning}
              className="btn btn-line"
            >
              <Plus size={14} aria-hidden /> Agregar
            </button>
            <button
              onClick={s.reset}
              disabled={s.scanning}
              className="btn btn-text"
            >
              <RotateCcw size={14} aria-hidden /> Empezar de nuevo
            </button>
          </div>
        </div>

        <Messages
          action={
            <button
              onClick={async () => {
                const dir = await pickFolder();
                if (dir) s.setOutputDir(dir, false);
              }}
              className="btn btn-line"
            >
              Elegir otra carpeta
            </button>
          }
        />

        {images.length > 0 && <GroupCard kind="image" items={images} />}
        {audio.length > 0 && <GroupCard kind="audio" items={audio} />}
      </div>

      <footer className="space-y-3 border-t border-ink-line bg-sheet px-6 py-4">
        {s.conflicts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-ink px-3 py-2">
            <p className="flex items-center gap-2 text-amber-ink">
              <AlertTriangle size={16} className="shrink-0" aria-hidden />
              {s.conflicts.length === 1
                ? "1 archivo ya existe en el destino. Elegí qué hacer."
                : `${s.conflicts.length} archivos ya existen en el destino. Elegí qué hacer.`}
            </p>
            <div role="radiogroup" aria-label="Si el archivo ya existe" className="opts">
              {POLICIES.map((p) => (
                <button
                  key={p.value}
                  role="radio"
                  aria-checked={s.conflictPolicy === p.value}
                  onClick={() => s.setConflictPolicy(p.value)}
                  className="opt"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <button
            onClick={async () => {
              const dir = await pickFolder();
              if (dir) s.setOutputDir(dir, false);
            }}
            className="num inline-flex min-h-8 min-w-0 cursor-pointer items-center gap-2 text-[12px] text-ink-2 hover:text-ink"
            title={`Cambiar carpeta de destino: ${s.outputDir ?? ""}`}
          >
            <FolderOpen size={16} className="shrink-0" aria-hidden />
            <span className="truncate">Guardar en {s.outputDir}</span>
          </button>
          <button
            onClick={s.start}
            disabled={!s.outputDir || s.items.length === 0 || s.scanning}
            className="btn btn-ink btn-big"
          >
            Convertir {s.items.length} {s.items.length === 1 ? "archivo" : "archivos"}
          </button>
        </div>
      </footer>
    </div>
  );
}
