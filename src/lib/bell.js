import { useEffect, useRef, useState } from 'react';

const SOUND_KEY = 'tsg-bell-sound';

export const bellSoundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } };
export const setBellSound = on => { try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

/** A short, soft two-note chime made in the browser (no sound file). */
export function playChime() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const audio = new Context();
    const start = audio.currentTime;
    [[880, 0], [1318.5, 0.12]].forEach(([frequency, delay]) => {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, start + delay);
      volume.gain.exponentialRampToValueAtTime(0.12, start + delay + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + delay + 0.9);
      tone.connect(volume).connect(audio.destination);
      tone.start(start + delay);
      tone.stop(start + delay + 0.95);
    });
    window.setTimeout(() => audio.close().catch(() => {}), 1400);
  } catch { /* sound is optional */ }
}

/**
 * True for a moment when the bell should ring: once after sign-in when there
 * are unread notifications, and every time a new one arrives (with the chime,
 * unless it is switched off in My profile).
 */
export function useBellRing(unread) {
  const previous = useRef(null);
  const startedAt = useRef(0);
  const [ringing, setRinging] = useState(false);
  useEffect(() => { startedAt.current = Date.now(); }, []);
  useEffect(() => {
    const before = previous.current;
    previous.current = unread;
    if (!(unread > 0) || (before !== null && unread <= before)) return undefined;
    // The count starts at 0 while loading: only a rise after the first
    // seconds is a new notification worth a sound.
    if (before !== null && Date.now() - startedAt.current > 5000 && bellSoundOn()) playChime();
    setRinging(false);
    const restart = requestAnimationFrame(() => setRinging(true));
    const stop = window.setTimeout(() => setRinging(false), 1600);
    return () => { cancelAnimationFrame(restart); window.clearTimeout(stop); };
  }, [unread]);
  return ringing;
}
