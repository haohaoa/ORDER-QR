let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Mở khóa AudioContext sau lần chạm/bấm đầu tiên của người dùng (yêu cầu của Chrome/Safari).
 */
export function unlockOrderBell(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return true;
}

function playBellNote(ctx: AudioContext, freq: number, start: number, duration: number, volume: number): void {
  // Âm chính trong trẻo như chuông bếp
  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, start);
  gain1.gain.setValueAtTime(0.0001, start);
  gain1.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain1.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc1.connect(gain1);
  gain1.connect(ctx.destination);
  osc1.start(start);
  osc1.stop(start + duration + 0.03);

  // Họa âm cao nhẹ giúp tiếng chuông vang rõ trong môi trường quán ồn
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(freq * 2, start);
  gain2.gain.setValueAtTime(0.0001, start);
  gain2.gain.exponentialRampToValueAtTime(volume * 0.28, start + 0.01);
  gain2.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.65);
  osc2.connect(gain2);
  gain2.connect(ctx.destination);
  osc2.start(start);
  osc2.stop(start + duration * 0.7);
}

/**
 * Phát nhạc chuông gọi món rõ ràng & kéo dài (~4.8 giây với đơn mới / sự cố).
 */
export function playOrderChime(isUrgent = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  if (isUrgent) {
    // 3 hồi chuông bếp "Sol - Si - Rê - Sol↑" kéo dài ~4.8s để nhân viên kịp chú ý dù không cầm máy
    const phrase = [783.99, 987.77, 1174.66, 1567.98]; // G5 - B5 - D6 - G6
    const rounds = 3;
    for (let r = 0; r < rounds; r++) {
      const roundStart = now + r * 1.55;
      phrase.forEach((freq, i) => {
        playBellNote(ctx, freq, roundStart + i * 0.16, 0.72, 0.34);
      });
    }
  } else {
    // Cập nhật thường: 2 hồi "Đô - Mi - Sol" dễ nghe (~1.8s)
    const phrase = [523.25, 659.25, 783.99]; // C5 - E5 - G5
    for (let r = 0; r < 2; r++) {
      const roundStart = now + r * 0.85;
      phrase.forEach((freq, i) => {
        playBellNote(ctx, freq, roundStart + i * 0.14, 0.55, 0.26);
      });
    }
  }
}
