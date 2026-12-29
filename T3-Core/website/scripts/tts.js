// 前端语音接口：把文本交给本地 Piper Worker 合成，返回 Blob 或直接播放
// 用法：T3TTS.speak('Dispatch to all units') / T3TTS.synthesize(text).then(blob => ...)
(function () {
    if (window.T3TTS) { return; }

    let worker = null;
    let seq = 0;
    const pending = new Map();
    let volume = 1;

    function ensureWorker() {
        if (worker) { return worker; }
        worker = new Worker('/media/piper/tts-worker.js', { type: 'module', name: 't3-piper-tts' });
        worker.onmessage = function (e) {
            const d = e.data || {};
            const slot = pending.get(d.id);
            if (!slot) { return; }
            pending.delete(d.id);
            if (d.ok) { slot.resolve(d.file); } else { slot.reject(new Error(d.error || 'tts failed')); }
        };
        worker.onerror = function () {
            pending.forEach(function (slot) { slot.reject(new Error('tts worker error')); });
            pending.clear();
        };
        return worker;
    }

    function synthesize(text, voice, speaker) {
        return new Promise(function (resolve, reject) {
            const id = ++seq;
            pending.set(id, { resolve: resolve, reject: reject });
            ensureWorker().postMessage({ id: id, text: text, voice: voice, speaker: speaker });
        });
    }

    function play(blob) {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = volume;
        audio.onended = function () { URL.revokeObjectURL(url); };
        return audio.play().then(function () { return audio; });
    }

    window.T3TTS = {
        voice: 'en_US-libritts_r-medium',
        speaker: 0,
        setVolume: function (v) { volume = Math.max(0, Math.min(1, Number(v) || 0)); },
        synthesize: function (text, opts) {
            opts = opts || {};
            return synthesize(text, opts.voice || window.T3TTS.voice, opts.speaker != null ? opts.speaker : window.T3TTS.speaker);
        },
        speak: function (text, opts) {
            return window.T3TTS.synthesize(text, opts).then(play);
        }
    };
})();
