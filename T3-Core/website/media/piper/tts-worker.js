// Piper 语音合成 Worker：离线加载本地引擎、音素化运行时与语音模型
// 路径全部以本文件所在目录为基准，避免依赖外网
const HERE = new URL('./', self.location).href;

let enginePromise = null;

function getEngine() {
    if (enginePromise) { return enginePromise; }
    enginePromise = (async () => {
        const mod = await import(new URL('./piper-tts-web.js', self.location).href);
        const { PiperWebEngine, OnnxWebRuntime, PhonemizeWebRuntime, HuggingFaceVoiceProvider } = mod;
        const onnxRuntime = new OnnxWebRuntime({ basePath: new URL('./onnx/', self.location).href, numThreads: 1 });
        const phonemizeRuntime = new PhonemizeWebRuntime({ basePath: new URL('./piper/', self.location).href });
        // 语音提供者的 baseUrl 指向本地 voices 目录（镜像目录结构），合成时不访问外网
        const voiceProvider = new HuggingFaceVoiceProvider({ baseUrl: new URL('./voices/', self.location).href });
        return new PiperWebEngine({ onnxRuntime, phonemizeRuntime, voiceProvider });
    })().catch((err) => {
        enginePromise = null;
        throw err;
    });
    return enginePromise;
}

self.onmessage = async (e) => {
    const data = e.data || {};
    const id = data.id;
    try {
        const engine = await getEngine();
        const result = await engine.generate(String(data.text || ''), data.voice || 'en_US-libritts_r-medium', data.speaker || 0);
        self.postMessage({ id: id, ok: true, file: result.file });
    } catch (err) {
        self.postMessage({ id: id, ok: false, error: (err && err.message) || String(err) });
    }
};
