declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

// Stylesheets imported for their side effect (fonts), which Vite bundles.
declare module '*.css';

// Static SVG assets imported as URLs, which Vite bundles.
declare module '*.svg' {
  const url: string;
  export default url;
}

// Vite env and build constants (tsconfig has "types": [], so declare only what is used).
interface ImportMetaEnv { readonly VITE_API_URL?: string; readonly VITE_PLACES_BASE_URL?: string; readonly DEV: boolean; readonly MODE: string; readonly APP_BUILD?: string; readonly APP_UPDATES?: string; readonly APP_ADDRESSES?: string; readonly NO_ACCOUNTS?: boolean; readonly DEV_DRAFTS?: boolean; readonly DEV_FLIGHT_LOG?: boolean; readonly DEV_FRAME_RATE?: boolean; readonly DEV_VR?: boolean }
interface ImportMeta { readonly env: ImportMetaEnv }
declare const __APP_VERSION__: string;
/** The layers and zooms of the world's tiles in the game's own files: 'terrain/13' (vite.config.ts). */
declare const __OWN_TILES__: Readonly<Record<string, readonly [number, number, number, number]>>;
