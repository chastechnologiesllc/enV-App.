class EnVWhisperCaptureProcessor extends AudioWorkletProcessor {
  private buffer = new Float32Array(16_000);
  private offset = 0;

  process(inputs: Float32Array[][]): boolean {
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;
    const frames = channels[0]?.length ?? 0;
    for (let i = 0; i < frames; i += 1) {
      let sample = 0;
      for (const channel of channels) sample += channel[i] ?? 0;
      this.buffer[this.offset++] = sample / channels.length;
      if (this.offset === this.buffer.length) {
        const completed = this.buffer;
        this.buffer = new Float32Array(16_000);
        this.offset = 0;
        this.port.postMessage({ type: "audio", samples: completed }, [completed.buffer]);
      }
    }
    return true;
  }

  flush() {
    if (this.offset > 0) {
      const tail = this.buffer.slice(0, this.offset);
      this.port.postMessage({ type: "audio", samples: tail }, [tail.buffer]);
      this.offset = 0;
    }
  }
}

registerProcessor("env-whisper-capture", EnVWhisperCaptureProcessor);
