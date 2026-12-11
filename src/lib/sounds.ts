/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Gentle, kid-friendly soft music-box / kalimba Web Audio synthesizer
// Uses zero external network audio files and avoids harsh percussive transients.
const SOUND_KEYS = ['click', 'pop', 'glass'] as const;
export type SoundType = (typeof SOUND_KEYS)[number];

// Soft C-major pentatonic scale (C5, D5, E5, G5, A5, C6) for gentle, soothing tones kids love
const PENTATONIC_CLICK_NOTES = [523.25, 587.33, 659.25, 783.99, 659.25, 587.33];

class SoftMusicSoundManager {
  private static instance: SoftMusicSoundManager;
  private ctx: AudioContext | null = null;
  private clickStep = 0;

  private constructor() {}

  public static getInstance(): SoftMusicSoundManager {
    if (!SoftMusicSoundManager.instance) {
      SoftMusicSoundManager.instance = new SoftMusicSoundManager();
    }
    return SoftMusicSoundManager.instance;
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playSoftTone(
    ctx: AudioContext,
    frequency: number,
    startOffsetSec: number,
    durationSec: number,
    peakGain: number
  ) {
    const startTime = ctx.currentTime + startOffsetSec;
    const attackSec = 0.018; // Smooth fade-in eliminates harsh click transient

    const oscMain = ctx.createOscillator();
    const oscWarm = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const warmGain = ctx.createGain();

    // Pure sine fundamental + ultra-soft octave sine harmonic = warm marimba / music-box timbre
    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(frequency, startTime);

    oscWarm.type = 'sine';
    oscWarm.frequency.setValueAtTime(frequency * 2, startTime);
    warmGain.gain.setValueAtTime(0.14, startTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(peakGain, 0.001), startTime + attackSec);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    oscMain.connect(gainNode);
    oscWarm.connect(warmGain);
    warmGain.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscMain.start(startTime);
    oscWarm.start(startTime);
    oscMain.stop(startTime + durationSec + 0.02);
    oscWarm.stop(startTime + durationSec + 0.02);
  }

  public play(soundName: SoundType) {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;

      if (soundName === 'click') {
        const note = PENTATONIC_CLICK_NOTES[this.clickStep % PENTATONIC_CLICK_NOTES.length];
        this.clickStep = (this.clickStep + 1) % PENTATONIC_CLICK_NOTES.length;
        this.playSoftTone(ctx, note, 0, 0.22, 0.048);
        return;
      }

      if (soundName === 'pop') {
        // Playful two-note gentle ascending xylophone chime (E5 -> G5)
        this.playSoftTone(ctx, 659.25, 0, 0.2, 0.045);
        this.playSoftTone(ctx, 783.99, 0.06, 0.26, 0.05);
        return;
      }

      // 'glass': Soothing three-note music-box lullaby chime (C5 -> E5 -> G5)
      this.playSoftTone(ctx, 523.25, 0, 0.24, 0.042);
      this.playSoftTone(ctx, 659.25, 0.055, 0.26, 0.045);
      this.playSoftTone(ctx, 783.99, 0.11, 0.32, 0.048);
    } catch {
      // Never block UI interactions if audio is blocked or unavailable
    }
  }
}

export const playSound = (sound: SoundType) => {
  SoftMusicSoundManager.getInstance().play(sound);
};
