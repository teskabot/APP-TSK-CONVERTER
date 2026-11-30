import { version } from "../../src-tauri/tauri.conf.json";

/** Placa: nombre y registro. El LED ámbar dice "beta" y el texto lo repite. */
export function Plate() {
  return (
    <header className="plate">
      <p className="plate-n">
        Conversor
        <span className="jp" lang="ja" title="henkan: conversión">変換</span>
      </p>
      <p className="lbl flex items-center gap-2">
        <span>APP // 02 · <span className="normal-case">v{version}</span></span>
        <span className="text-amber-ink">Beta</span>
        <i className="led" aria-hidden />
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
