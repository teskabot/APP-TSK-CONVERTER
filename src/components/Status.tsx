/** Estado: LED + palabra en español + su par en japonés. Nunca solo color. */
const STATES = {
  idle: { text: "En espera", jp: "待機", led: "off", tone: "text-ink-2" },
  scanning: { text: "Buscando", jp: "検索", led: "", tone: "text-amber-ink" },
  running: { text: "Procesando", jp: "変換", led: "", tone: "text-amber-ink" },
  done: { text: "Terminado", jp: "完了", led: "on", tone: "text-green-ink" },
  warn: { text: "Aviso", jp: "警告", led: "", tone: "text-amber-ink" },
  error: { text: "Error", jp: "異常", led: "red", tone: "text-red-ink" },
} as const;

export function Status({ state }: { state: keyof typeof STATES }) {
  const s = STATES[state];
  return (
    <p role="status" className="lbl flex items-center gap-2">
      <i className={`led ${s.led}`} aria-hidden />
      <span className={s.tone}>{s.text}</span>
      <span className="jp text-[13px]" lang="ja" aria-hidden>{s.jp}</span>
    </p>
  );
}
