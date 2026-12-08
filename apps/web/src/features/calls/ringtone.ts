/**
 * A soft two-tone ring made with Web Audio, so no audio file is needed. Browsers may block sound until the
 * page has had a click; then the ring is silent and the card and system notification still show.
 */
let context: AudioContext | null = null;
let timer: number | undefined;

function burst(audio: AudioContext, start: number, length: number): void {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.06, start + 0.03);
  gain.gain.setValueAtTime(0.06, start + length - 0.05);
  gain.gain.linearRampToValueAtTime(0, start + length);
  gain.connect(audio.destination);
  for (const frequency of [440, 480]) {
    const oscillator = audio.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(start);
    oscillator.stop(start + length);
  }
}

function ring(): void {
  if (!context) {
    return;
  }
  const now = context.currentTime;
  burst(context, now, 0.4);
  burst(context, now + 0.6, 0.4);
}

export function startRingtone(): void {
  if (timer !== undefined) {
    return;
  }
  try {
    context ??= new AudioContext();
    void context.resume().catch(() => undefined);
  } catch {
    return;
  }
  ring();
  timer = window.setInterval(ring, 3000);
}

export function stopRingtone(): void {
  window.clearInterval(timer);
  timer = undefined;
}
