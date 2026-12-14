/**
 * The app's read-only test handle (`window.__whiteboard`, set in src/ui/App.tsx), typed here
 * structurally so the Node-side test project doesn't have to compile the app.
 */
interface TestStatus {
  mode: 'idle' | 'starting' | 'camera' | 'replay';
  error: { kind: string; message: string } | null;
  replayFinished: boolean;
  replayKind: 'demo' | 'session' | null;
  delegate: 'GPU' | 'CPU' | null;
  inference: 'main' | 'worker' | null;
  handMissing: boolean;
  lowLight: boolean;
}

interface TestPerf {
  fps: number;
  inferenceP50: number;
  inferenceP95: number;
  latencyP50: number;
  latencyP95: number;
  pipelineP95: number;
  longTasks: number;
}

interface Window {
  __whiteboard?: {
    strokeCount(): number;
    status(): TestStatus;
    engine: {
      getPerf(): TestPerf;
      stop(): void;
      pipeline: { settings: { filter: { minCutoff: number } } };
    };
  };
}
