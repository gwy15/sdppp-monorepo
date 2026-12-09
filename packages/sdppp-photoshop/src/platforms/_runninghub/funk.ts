declare const SDPPP_FUNK_WAV: string;
let context: AudioContext | undefined;
let sample: Promise<AudioBuffer> | undefined;

export function prepareFunk() {
    try {
        const Context = window.AudioContext ?? (window as any).webkitAudioContext;
        if (!Context) return;
        if (!context || context.state === 'closed') {
            context = new Context() as AudioContext;
            sample = undefined;
        }
        if (context.state !== 'running') {
            void context.resume().catch(error => console.warn('[RunningHub] Audio unavailable', error));
        }
    } catch (error) {
        console.warn('[RunningHub] Audio unavailable', error);
    }
}

async function playFunk() {
    if (!context || context.state === 'closed') return;
    if (context.state !== 'running') await context.resume();
    if (!sample) {
        const bytes = Uint8Array.from(atob(SDPPP_FUNK_WAV), ch => ch.charCodeAt(0));
        sample = context.decodeAudioData(bytes.buffer).catch(error => {
            sample = undefined;
            throw error;
        });
    }
    const source = context.createBufferSource();
    source.buffer = await sample;
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start();
}

export function notifyOnImagesReceived() {
    void playFunk().catch(error => console.warn('[RunningHub] Could not play Funk', error));
}
