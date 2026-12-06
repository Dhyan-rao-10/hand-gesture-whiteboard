/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional override for the hand landmarker model URL (e.g. a self-hosted copy). */
  readonly VITE_HAND_MODEL_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
