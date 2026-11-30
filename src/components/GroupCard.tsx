import { useState } from "react";
import { AudioLines, ChevronDown, Image as ImageIcon, X } from "lucide-react";
import { OUTPUT_FORMATS, PRESETS, formatBytes, isLossy } from "../lib/formats";
import { useBatch } from "../store/useBatch";
import type { MediaItem, MediaKind } from "../types";

const COPY = {
  image: { title: "Imágenes", icon: ImageIcon, hint: "Se conservan el perfil de color, los metadatos y la transparencia." },
  audio: { title: "Audio", icon: AudioLines, hint: "Se conservan la tasa de muestreo, las etiquetas y la carátula." },
} as const;

export function GroupCard({ kind, items }: { kind: MediaKind; items: MediaItem[] }) {
  const { settings, setGroup, overrides, setOverride, removeItem } = useBatch();
  const [open, setOpen] = useState(false);
  const s = settings[kind];
  const { title, icon: Icon, hint } = COPY[kind];
  const total = items.reduce((n, i) => n + i.sizeBytes, 0);
  const lossyTarget = isLossy(kind, s.format);

  return (
    <section className="card">
      <header className="flex items-center justify-between gap-4 px-4 pt-4">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Icon size={18} className="text-prod" aria-hidden /> {title}
        </h2>
        <p className="num text-[12px] text-ink-2">
          {items.length} {items.length === 1 ? "archivo" : "archivos"} · {formatBytes(total)}
        </p>
      </header>

      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,12rem)_1fr]">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="lbl">Convertir a</span>
          <select
            value={s.format}
            onChange={(e) => setGroup(kind, { format: e.target.value })}
            className="field"
          >
            {OUTPUT_FORMATS[kind].map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
        </label>

        <fieldset className="flex flex-col gap-1.5 text-sm">
          <legend className="lbl mb-1.5">Calidad</legend>
          <div className="opts w-full">
            {PRESETS.map((p) => (
              <label
                key={p.value}
                className="opt"
              >
                <input
                  type="radio"
                  name={`preset-${kind}`}
                  className="sr-only"
                  checked={s.preset === p.value}
                  onChange={() => setGroup(kind, { preset: p.value })}
                />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        <p className="text-sm text-ink-2 sm:col-span-2">
          {lossyTarget
            ? `${s.format.toUpperCase()} siempre comprime con pérdida. “Máxima” usa la mejor calidad que permite.`
            : hint}
        </p>
      </div>

      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between cursor-pointer border-t border-ink-line px-4 py-2.5 text-sm font-medium hover:bg-paper"
      >
        Ver y ajustar archivos
        <ChevronDown size={16} className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <ul className="max-h-64 divide-y divide-ink-line overflow-y-auto border-t border-ink-line">
          {items.map((it) => {
            const o = overrides[it.id];
            return (
              <li key={it.id} className="flex items-center gap-3 px-4 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate" title={it.path}>
                  {it.name}
                  {it.isVideo && <span className="ml-2 text-ink-2">(extraer audio)</span>}
                </span>
                <span className="num w-16 text-right text-[12px] text-ink-2">{formatBytes(it.sizeBytes)}</span>
                <select
                  aria-label={`Formato de ${it.name}`}
                  value={o?.format ?? s.format}
                  onChange={(e) =>
                    setOverride(it.id, e.target.value === s.format ? null : { format: e.target.value })
                  }
                  className={`field ${o?.format ? "own" : ""}`}
                >
                  {OUTPUT_FORMATS[kind].map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
                <button
                  onClick={() => removeItem(it.id)}
                  aria-label={`Quitar ${it.name}`}
                  className="grid size-8 cursor-pointer place-items-center rounded text-ink-2 hover:bg-paper hover:text-ink"
                >
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
