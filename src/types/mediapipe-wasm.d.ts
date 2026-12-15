declare module '@mediapipe/tasks-vision/vision_wasm_module_internal.js' {
  type EmscriptenModuleFactory = ((moduleArg?: Record<string, unknown>) => Promise<unknown>) & {
    wasmHash?: string;
  };
  const ModuleFactory: EmscriptenModuleFactory;
  export default ModuleFactory;
}
