/**
 * 基于 Web Audio API 的播放器音频增强引擎
 * - 最高 200% 软件音量增益
 * - 夜间人声增强（动态压缩器抑制爆音 + 中频人声微增）
 */
interface AudioPipeline {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  voiceFilter: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  gain: GainNode;
}

const pipelineMap = new WeakMap<HTMLVideoElement, AudioPipeline>();

export class AudioEnhancer {
  private pipeline: AudioPipeline | null = null;
  private boostPercent = 100;
  private nightVoiceMode = false;

  attach(video: HTMLVideoElement): boolean {
    try {
      const existing = pipelineMap.get(video);
      if (existing) {
        this.pipeline = existing;
        this.apply();
        return true;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(video);

      const voiceFilter = ctx.createBiquadFilter();
      voiceFilter.type = 'peaking';
      voiceFilter.frequency.value = 1800;
      voiceFilter.Q.value = 0.9;
      voiceFilter.gain.value = 0;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 18;
      compressor.ratio.value = 1;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      const gain = ctx.createGain();
      gain.gain.value = 1;

      source.connect(voiceFilter);
      voiceFilter.connect(compressor);
      compressor.connect(gain);
      gain.connect(ctx.destination);

      const created: AudioPipeline = { ctx, source, voiceFilter, compressor, gain };
      pipelineMap.set(video, created);
      this.pipeline = created;
      this.apply();
      return true;
    } catch {
      return false;
    }
  }

  resumeIfSuspended() {
    if (this.pipeline && this.pipeline.ctx.state === 'suspended') {
      void this.pipeline.ctx.resume();
    }
  }

  setVolumePercent(video: HTMLVideoElement, percent: number) {
    const clamped = Math.max(0, Math.min(200, Math.round(percent)));
    this.boostPercent = clamped;

    // 0-100% 直接控原生 volume，超过 100% 启用 Web Audio GainNode 放大至 2.0
    if (clamped <= 100) {
      video.volume = clamped / 100;
      if (this.pipeline) {
        this.pipeline.gain.gain.setTargetAtTime(1, this.pipeline.ctx.currentTime, 0.02);
      }
    } else {
      video.volume = 1;
      if (!this.pipeline) {
        this.attach(video);
      }
      this.resumeIfSuspended();
      if (this.pipeline) {
        this.pipeline.gain.gain.setTargetAtTime(
          clamped / 100,
          this.pipeline.ctx.currentTime,
          0.02
        );
      }
    }
  }

  setNightVoiceMode(video: HTMLVideoElement, enabled: boolean) {
    this.nightVoiceMode = enabled;
    if (enabled && !this.pipeline) {
      this.attach(video);
    }
    this.resumeIfSuspended();
    this.apply();
  }

  private apply() {
    if (!this.pipeline) return;
    const now = this.pipeline.ctx.currentTime;

    if (this.nightVoiceMode) {
      // 夜间人声增强：抑制爆炸/背景音峰值，适度提升 1.8kHz 对白频段
      this.pipeline.compressor.threshold.setTargetAtTime(-30, now, 0.05);
      this.pipeline.compressor.knee.setTargetAtTime(20, now, 0.05);
      this.pipeline.compressor.ratio.setTargetAtTime(10, now, 0.05);
      this.pipeline.voiceFilter.gain.setTargetAtTime(5.5, now, 0.05);
    } else {
      this.pipeline.compressor.threshold.setTargetAtTime(-6, now, 0.05);
      this.pipeline.compressor.ratio.setTargetAtTime(1, now, 0.05);
      this.pipeline.voiceFilter.gain.setTargetAtTime(0, now, 0.05);
    }

    const gainFactor = this.boostPercent > 100 ? this.boostPercent / 100 : 1;
    this.pipeline.gain.gain.setTargetAtTime(gainFactor, now, 0.02);
  }
}
