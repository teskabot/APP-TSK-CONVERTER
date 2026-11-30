import { FolderOpen, FilePlus2 } from "lucide-react";
import { pickFiles, pickFolder } from "../lib/ipc";
import { SUPPORTED_SUMMARY } from "../lib/formats";
import { useBatch } from "../store/useBatch";
import { Messages } from "./Messages";
import { Status } from "./Status";

export function DropZone({ hovering }: { hovering: boolean }) {
  const addPaths = useBatch((s) => s.addPaths);
  const scanning = useBatch((s) => s.scanning);

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div
        data-hover={hovering}
        className="frame my-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-between gap-5 p-8 text-center [@media(min-height:760px)]:min-h-[600px]"
        role="region"
        aria-label="Zona para soltar archivos"
      >
        <span className="mark tl" /><span className="mark tr" />
        <span className="mark bl" /><span className="mark br" />

        <Status state={scanning ? "scanning" : "idle"} />

        <div className="flex flex-col items-center gap-6">
          <span className="size-8 bg-prod" aria-hidden />
          <div className="space-y-3">
            <h1 className="title">
              {scanning ? "Reconociendo archivos" : hovering ? "Soltalos acá" : "Soltá tus archivos o carpetas"}
            </h1>
            <p className="mx-auto max-w-md text-balance text-[15px] text-ink-2">
              Convertí imágenes y audio por lotes, sin perder calidad. Todo pasa en tu equipo.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={async () => addPaths(await pickFiles())} disabled={scanning} className="btn btn-ink">
              <FilePlus2 size={14} aria-hidden /> Elegir archivos
            </button>
            <button
              onClick={async () => {
                const dir = await pickFolder();
                if (dir) addPaths([dir]);
              }}
              disabled={scanning}
              className="btn btn-line"
            >
              <FolderOpen size={14} aria-hidden /> Elegir carpeta
            </button>
          </div>
        </div>

        <div className="w-full max-w-2xl empty:hidden"><Messages /></div>

        <dl className="num space-y-0.5 text-[11px] leading-snug text-ink-2">
          <div><dt className="inline font-bold text-ink">Imágenes: </dt><dd className="inline">{SUPPORTED_SUMMARY.image}</dd></div>
          <div><dt className="inline font-bold text-ink">Audio: </dt><dd className="inline">{SUPPORTED_SUMMARY.audio}</dd></div>
        </dl>
      </div>
    </div>
  );
}
