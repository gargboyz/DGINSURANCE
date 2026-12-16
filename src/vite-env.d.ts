/// <reference types="vite/client" />

declare const __APP_BUILD_VERSION__: string;
declare const __APP_BUILD_TIMESTAMP__: number;

interface ImportMetaEnv {
  readonly VITE_UPDATE_MANIFEST_URL?: string;
}
