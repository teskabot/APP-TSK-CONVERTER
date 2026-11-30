import { version } from "../../src-tauri/tauri.conf.json";

/** Beta hasta la 1.0. El LED y el texto dicen lo mismo. */
const beta = version.startsWith("0.");

/** Placa: nombre y registro. */
export function Plate() {
  return (
    <header className="plate">
      <p className="plate-n">
        Conversor
        <span className="jp" lang="ja" title="henkan: conversión">変換</span>
      </p>
      <p className="lbl flex items-center gap-2">
        <span>APP // 02 · <span className="normal-case">v{version}</span></span>
        <span className={beta ? "text-amber-ink" : "text-green-ink"}>{beta ? "Beta" : "Activo"}</span>
        <i className={`led ${beta ? "" : "on"}`} aria-hidden />
      </p>
    </header>
  );
}

export function Foot() {
  return (
    <footer className="foot lbl">
      <span>TESKADEV // Valentín Alsina</span>
      <span className="jp" lang="ja" title="Teska">テスカ</span>
    </footer>
  );
}
