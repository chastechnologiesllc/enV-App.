const ENV_WHISPER_SAMPLE_RATE = 16_000;
const ENV_WHISPER_CHUNK_SECONDS = 10;

class EnVWhisperCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.ratio = sampleRate / ENV_WHISPER_SAMPLE_RATE;
    const requestedSeconds = Number(options?.processorOptions?.chunkSeconds);
    const chunkSeconds = Number.isInteger(requestedSeconds)
      ? Math.min(10, Math.max(8, requestedSeconds))
      : ENV_WHISPER_CHUNK_SECONDS;
    this.capacity = ENV_WHISPER_SAMPLE_RATE * chunkSeconds;
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
    this.sourceFrames = 0;
    this.nextOutputPosition = 0;
    this.previousSample = 0;
    this.hasPreviousSample = false;
    this.pendingSamples = [];
    this.paused = false;
    this.port.onmessage = ({ data }) => {
      if (data?.type === "resume") {
        // Preserve the tail of the AudioWorklet quantum that filled the previous
        // 10-second block; never drop samples at a chunk boundary.
        for (const sample of this.pendingSamples) this.buffer[this.offset++] = sample;
        this.pendingSamples.length = 0;
        this.paused = false;
      }
      if (data?.type === "flush") {
        // A 10-second boundary can pause capture midway through the final
        // AudioWorklet quantum. Preserve those remaining samples at EOF.
        for (const sample of this.pendingSamples) {
          if (this.offset < this.capacity) this.buffer[this.offset++] = sample;
        }
        this.pendingSamples.length = 0;
        if (this.offset > 0) {
          const tailLength = this.offset;
          const tail = this.buffer.slice(0, tailLength);
          this.buffer.fill(0, 0, tailLength);
          this.offset = 0;
          this.port.postMessage({ type: "audio", samples: tail }, [tail.buffer]);
        }
        this.previousSample = 0;
        this.hasPreviousSample = false;
        this.paused = true;
        this.port.postMessage({ type: "flush-done" });
      }
    };
  }

  append(sample) {
    if (this.paused) {
      this.pendingSamples.push(sample);
      return;
    }
    this.buffer[this.offset++] = sample;
    if (this.offset === this.capacity) {
      const completed = this.buffer;
      this.buffer = new Float32Array(this.capacity);
      this.offset = 0;
      this.paused = true;
      this.port.postMessage({ type: "audio", samples: completed }, [completed.buffer]);
    }
  }

  process(inputs) {
    if (this.paused) return true;
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;
    const frames = channels[0]?.length ?? 0;

    for (let i = 0; i < frames; i += 1) {
      let sample = 0;
      for (const channel of channels) sample += channel[i] ?? 0;
      sample /= channels.length;

      const frameIndex = this.sourceFrames;
      if (!this.hasPreviousSample) {
        this.append(sample);
        this.previousSample = sample;
        this.hasPreviousSample = true;
        this.nextOutputPosition = this.ratio;
        this.sourceFrames += 1;
        continue;
      }

      // Linear resampling from the browser's native AudioContext rate to the
      // 16 kHz mono stream Whisper expects (commonly 44.1 or 48 kHz).
      while (this.nextOutputPosition <= frameIndex) {
        const fraction = this.nextOutputPosition - (frameIndex - 1);
        this.append(this.previousSample + (sample - this.previousSample) * fraction);
        this.nextOutputPosition += this.ratio;
      }

      this.previousSample = sample;
      this.sourceFrames += 1;
    }
    return true;
  }
}

registerProcessor("env-whisper-capture", EnVWhisperCaptureProcessor);
