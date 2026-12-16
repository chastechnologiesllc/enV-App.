const WHISPER_CAPTURE_WORKLET = `
class EnVWhisperCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = sampleRate * 30;
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
    this.paused = false;
    this.port.onmessage = ({ data }) => {
      if (data?.type === "resume") this.paused = false;
      if (data?.type === "flush") {
        if (this.offset > 0) {
          const tail = this.buffer.slice(0, this.offset);
          this.offset = 0;
          this.port.postMessage({ type: "audio", samples: tail }, [tail.buffer]);
        }
        this.port.postMessage({ type: "flush-done" });
      }
    };
  }
  process(inputs) {
    if (this.paused) return true;
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;
    const frames = channels[0]?.length ?? 0;
    for (let i = 0; i < frames; i += 1) {
      let sample = 0;
      for (const channel of channels) sample += channel[i] ?? 0;
      this.buffer[this.offset++] = sample / channels.length;
      if (this.offset === this.capacity) {
        const completed = this.buffer;
        this.buffer = new Float32Array(this.capacity);
        this.offset = 0;
        this.paused = true;
        this.port.postMessage({ type: "audio", samples: completed }, [completed.buffer]);
        break;
      }
    }
    return true;
  }
}
registerProcessor("env-whisper-capture", EnVWhisperCaptureProcessor);
`;

export { WHISPER_CAPTURE_WORKLET };
