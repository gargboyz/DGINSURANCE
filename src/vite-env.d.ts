/// <reference types="vite/client" />

declare const __APP_BUILD_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_UPDATE_MANIFEST_URL?: string;
}
