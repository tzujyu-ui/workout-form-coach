import {
  PoseLandmarker,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision';
import {
  MEDIAPIPE_LANDMARK_COUNT,
  type NormalizedLandmark,
  type PoseFrame,
  type WorldLandmark,
} from '../types/pose.ts';

const WASM_BINARY_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm/vision_wasm_module_internal.wasm';
const POSE_MODEL_CDN_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

type EmscriptenModuleFactory = ((moduleArg?: Record<string, unknown>) => Promise<unknown>) & {
  wasmHash?: string;
};

let cachedModelBufferPromise: Promise<Uint8Array> | null = null;
let cachedWasmModulePromise: Promise<WebAssembly.Module> | null = null;
let cachedModuleFactoryPromise: Promise<EmscriptenModuleFactory> | null = null;
let cachedLandmarker: PoseLandmarker | null = null;

/**
 * Serializes all WASM loader / PoseLandmarker create & close operations so
 * React StrictMode double-mounts never race on global `self.ModuleFactory` / `self.Module`.
 */
let lifecycleQueue: Promise<unknown> = Promise.resolve();

function enqueueLifecycle<T>(task: () => Promise<T>): Promise<T> {
  const next = lifecycleQueue.then(task, task);
  lifecycleQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function tryResolveHttpUrl(relativePath: string, base: string | undefined | null): string | null {
  if (!base || !/^https?:\/\//i.test(base)) {
    return null;
  }
  try {
    return new URL(relativePath, base).href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

/**
 * Computes ordered candidate URLs for local MediaPipe assets with safe fallbacks.
 * Never throws even when `document.baseURI` or `window.location.href` is `about:srcdoc` / `about:blank`.
 */
export function getCandidateAssetUrls(
  relativePath: string,
  cdnUrl: string,
  env?: {
    baseURI?: string | null;
    locationHref?: string | null;
    locationOrigin?: string | null;
    moduleUrl?: string | null;
  },
): string[] {
  const clean = relativePath.replace(/^\/+/, '').replace(/\/$/, '');
  const candidates: string[] = [];

  const pushUnique = (u: string | null) => {
    if (u && !candidates.includes(u)) {
      candidates.push(u);
    }
  };

  const baseURI =
    env && 'baseURI' in env
      ? env.baseURI
      : typeof document !== 'undefined'
        ? document.baseURI
        : null;
  const locationHref =
    env && 'locationHref' in env
      ? env.locationHref
      : typeof window !== 'undefined'
        ? window.location?.href
        : null;
  const locationOrigin =
    env && 'locationOrigin' in env
      ? env.locationOrigin
      : typeof window !== 'undefined'
        ? window.location?.origin
        : null;
  const moduleUrl =
    env && 'moduleUrl' in env
      ? env.moduleUrl
      : typeof import.meta !== 'undefined'
        ? import.meta.url
        : null;

  pushUnique(tryResolveHttpUrl(clean, baseURI));
  pushUnique(tryResolveHttpUrl(clean, locationHref));

  if (locationOrigin && /^https?:\/\//i.test(locationOrigin)) {
    pushUnique(`${locationOrigin.replace(/\/$/, '')}/${clean}`);
  }

  // Fallback to Vite module URL (works even inside about:srcdoc preview iframes)
  pushUnique(tryResolveHttpUrl(`../../${clean}`, moduleUrl));
  pushUnique(tryResolveHttpUrl(`../${clean}`, moduleUrl));
  pushUnique(tryResolveHttpUrl(`/${clean}`, moduleUrl));

  // Relative path fallback when origin is valid
  if (locationOrigin && locationOrigin !== 'null') {
    pushUnique(`/${clean}`);
  }

  pushUnique(cdnUrl);
  return candidates;
}

export function describeUnknownError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message || err.name
      : typeof err === 'string'
        ? err
        : typeof Event !== 'undefined' && err instanceof Event
          ? (() => {
              const target = err.target as { src?: string; currentSrc?: string } | null;
              const src = target?.src || target?.currentSrc;
              return src ? `資源載入事件錯誤 (${err.type}: ${src})` : `資源載入事件錯誤 (${err.type})`;
            })()
          : (() => {
              try {
                return JSON.stringify(err);
              } catch {
                return String(err);
              }
            })();

  if (/Content Security Policy|wasm-unsafe-eval|unsafe-eval/i.test(raw)) {
    return '目前預覽框架的安全政策（CSP）禁止執行 WebAssembly，導致本機 MediaPipe 模型無法在此預覽視窗啟動。請改用「載入範例測試」，或在一般瀏覽器／本機開發環境執行真實影片分析。';
  }
  return raw;
}

async function fetchBinaryAsset(params: {
  labelZh: string;
  relativePath: string;
  cdnUrl: string;
  minBytes: number;
  verifyWasmMagic?: boolean;
}): Promise<Uint8Array<ArrayBuffer>> {
  const { labelZh, relativePath, cdnUrl, minBytes, verifyWasmMagic = false } = params;
  const candidates = getCandidateAssetUrls(relativePath, cdnUrl);
  const errors: string[] = [];

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        throw new Error('回傳為 HTML 頁面而非二進位檔案');
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < minBytes) {
        throw new Error(`檔案大小異常 (${buf.byteLength} bytes)`);
      }
      const bytes = new Uint8Array(buf);
      if (
        verifyWasmMagic &&
        (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d)
      ) {
        throw new Error('非合法 WebAssembly 二進位檔頭');
      }
      return bytes;
    } catch (err) {
      errors.push(`${url} -> ${describeUnknownError(err)}`);
    }
  }

  throw new Error(`無法下載${labelZh}（${errors.join('；')}）`);
}

async function fetchModelBuffer(): Promise<Uint8Array> {
  if (!cachedModelBufferPromise) {
    cachedModelBufferPromise = fetchBinaryAsset({
      labelZh: '姿勢辨識模型',
      relativePath: 'mediapipe/pose_landmarker_lite.task',
      cdnUrl: POSE_MODEL_CDN_URL,
      minBytes: 100_000,
    }).catch((err) => {
      cachedModelBufferPromise = null;
      throw err;
    });
  }
  return cachedModelBufferPromise;
}

/**
 * Fetches and pre-compiles `vision_wasm_module_internal.wasm` via `fetch()` + `WebAssembly.compile()`.
 * Works reliably behind reverse proxies / preview sandboxes where `fetch()` is proxied
 * but injected `<script src="...">` tags are blocked.
 */
async function getCompiledWasmModule(): Promise<WebAssembly.Module> {
  if (!cachedWasmModulePromise) {
    cachedWasmModulePromise = (async () => {
      const wasmBytes = await fetchBinaryAsset({
        labelZh: 'MediaPipe WASM 執行檔',
        relativePath: 'mediapipe/wasm/vision_wasm_module_internal.wasm',
        cdnUrl: WASM_BINARY_CDN_URL,
        minBytes: 1_000_000,
        verifyWasmMagic: true,
      });
      return await WebAssembly.compile(wasmBytes);
    })().catch((err) => {
      cachedWasmModulePromise = null;
      throw err;
    });
  }
  return cachedWasmModulePromise;
}

/**
 * Loads MediaPipe's official ES-module Emscripten loader directly via Vite module graph
 * so MediaPipe never needs to inject an external `<script>` tag.
 */
async function getWasmModuleFactory(): Promise<EmscriptenModuleFactory> {
  if (!cachedModuleFactoryPromise) {
    cachedModuleFactoryPromise = import(
      '@mediapipe/tasks-vision/vision_wasm_module_internal.js'
    )
      .then((mod) => {
        const factory = mod.default;
        if (typeof factory !== 'function') {
          throw new Error('MediaPipe WASM 模組未匯出 ModuleFactory');
        }
        return factory;
      })
      .catch((err) => {
        cachedModuleFactoryPromise = null;
        throw err;
      });
  }
  return cachedModuleFactoryPromise;
}

async function createWithDelegate(
  delegate: 'GPU' | 'CPU',
  moduleFactory: EmscriptenModuleFactory,
  compiledWasmModule: WebAssembly.Module,
  modelBytes: Uint8Array,
): Promise<PoseLandmarker> {
  const g = globalThis as Record<string, unknown>;

  // Inject preloaded ES-module factory & precompiled WebAssembly.Module.
  // Passing empty `wasmLoaderPath` causes MediaPipe's internal loader to skip `<script>` injection
  // and instantiate directly from `globalThis.ModuleFactory` + `globalThis.Module.instantiateWasm`.
  g.ModuleFactory = moduleFactory;
  g.Module = {
    instantiateWasm(
      imports: WebAssembly.Imports,
      receiveInstance: (instance: WebAssembly.Instance) => void,
    ) {
      WebAssembly.instantiate(compiledWasmModule, imports)
        .then((instance) => {
          receiveInstance(instance);
        })
        .catch((err) => {
          console.error('[PoseLandmarker] WebAssembly.instantiate failed:', err);
        });
      return {};
    },
  };

  try {
    return await PoseLandmarker.createFromOptions(
      { wasmLoaderPath: '', wasmBinaryPath: '' },
      {
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
        baseOptions: {
          modelAssetBuffer: modelBytes.slice(),
          delegate,
        },
      },
    );
  } finally {
    if (g.ModuleFactory === moduleFactory) {
      g.ModuleFactory = undefined;
    }
    g.Module = undefined;
  }
}

async function createPoseLandmarkerInternal(): Promise<PoseLandmarker> {
  const [modelBytes, compiledWasmModule, moduleFactory] = await Promise.all([
    fetchModelBuffer(),
    getCompiledWasmModule(),
    getWasmModuleFactory(),
  ]);

  try {
    return await createWithDelegate('GPU', moduleFactory, compiledWasmModule, modelBytes);
  } catch (gpuErr) {
    console.warn('[PoseLandmarker] GPU delegate unavailable, falling back to CPU:', gpuErr);
    return await createWithDelegate('CPU', moduleFactory, compiledWasmModule, modelBytes);
  }
}

/**
 * Returns a fresh or cached browser-local MediaPipe PoseLandmarker instance in VIDEO mode.
 * Loads WASM via Vite ES module + fetch/WebAssembly.compile (zero `<script>` tag injection).
 */
export function getPoseLandmarker(options?: { fresh?: boolean }): Promise<PoseLandmarker> {
  return enqueueLifecycle(async () => {
    if (options?.fresh && cachedLandmarker) {
      try {
        cachedLandmarker.close();
      } catch {
        // Ignore cleanup errors
      }
      cachedLandmarker = null;
    }

    if (!cachedLandmarker) {
      cachedLandmarker = await createPoseLandmarkerInternal();
    }
    return cachedLandmarker;
  });
}

/**
 * Closes and clears any cached PoseLandmarker instance.
 */
export function resetPoseLandmarker(): Promise<void> {
  return enqueueLifecycle(async () => {
    if (cachedLandmarker) {
      try {
        cachedLandmarker.close();
      } catch {
        // Ignore cleanup errors
      }
      cachedLandmarker = null;
    }
  });
}

/**
 * Converts a MediaPipe PoseLandmarkerResult into our engine's 33-point PoseFrame
 * with the exact real video timestamp (ms).
 */
export function convertMediaPipeResultToPoseFrame(
  result: PoseLandmarkerResult,
  timestampMs: number,
): PoseFrame | null {
  const raw2D = result.landmarks?.[0];
  const raw3D = result.worldLandmarks?.[0];

  if (
    !raw2D ||
    !raw3D ||
    raw2D.length < MEDIAPIPE_LANDMARK_COUNT ||
    raw3D.length < MEDIAPIPE_LANDMARK_COUNT
  ) {
    return null;
  }

  const landmarks: NormalizedLandmark[] = raw2D
    .slice(0, MEDIAPIPE_LANDMARK_COUNT)
    .map((pt) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      visibility: pt.visibility ?? 0,
    }));

  const worldLandmarks: WorldLandmark[] = raw3D
    .slice(0, MEDIAPIPE_LANDMARK_COUNT)
    .map((pt, idx) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      // MediaPipe worldLandmarks occasionally omit visibility on some builds; fallback to 2D visibility.
      visibility: pt.visibility ?? landmarks[idx]?.visibility ?? 0,
    }));

  return {
    timestampMs,
    landmarks,
    worldLandmarks,
  };
}
