import { useEffect, useState } from "react";
import { BatchPanel } from "./components/BatchPanel";
import { DropZone } from "./components/DropZone";
import { Foot, Plate } from "./components/Plate";
import { ProgressPanel } from "./components/ProgressPanel";
import { listenFileDrop } from "./lib/ipc";
import { useBatch } from "./store/useBatch";

export default function App() {
  const phase = useBatch((s) => s.phase);
  const init = useBatch((s) => s.init);
  const addPaths = useBatch((s) => s.addPaths);
  const [hovering, setHovering] = useState(false);

  useEffect(() => {
    init();
    let unlisten: (() => void) | undefined;
    listenFileDrop(addPaths, setHovering).then((u) => (unlisten = u));
    return () => unlisten?.();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <Plate />
      <main className="min-h-0 flex-1">
        {phase === "idle" && <DropZone hovering={hovering} />}
        {phase === "ready" && <BatchPanel />}
        {(phase === "running" || phase === "done") && <ProgressPanel />}
      </main>
      <Foot />
    </div>
  );
}
