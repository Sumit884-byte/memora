// Accessibility settings (text size, contrast, motion) and read-aloud.
// Read-aloud uses the device's built-in speech voices, which work offline.

import { speechText } from './text.js';

export const DEFAULT_SETTINGS = {
  locale: null, // null = from the browser
  textScale: 1,
  highContrast: false,
  reducedMotion: 'system',
  autoRead: false,
  speechRate: 1,
  clockOffsetDays: 0,
  theme: 'dark',
  dailyGoal: 20,
};

export function applySettings(s) {
  const root = document.documentElement;
  root.style.setProperty('--text-scale', String(s.textScale));
  root.classList.toggle('high-contrast', !!s.highContrast);
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#16231e' : '#ffffff');
  const systemReduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reduce = s.reducedMotion === 'on' || (s.reducedMotion === 'system' && systemReduce);
  root.classList.toggle('reduce-motion', reduce);
}

export const speech = {
  available: typeof speechSynthesis !== 'undefined',
  speaking: false,
  speak(text, { lang = 'en', rate = 1, onEnd } = {}) {
    if (!this.available) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speechText(text));
    u.lang = lang;
    u.rate = rate;
    const voice = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith(lang) && v.localService);
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => {
      this.speaking = false;
      onEnd?.();
    };
    this.speaking = true;
    speechSynthesis.speak(u);
  },
  stop() {
    if (this.available) speechSynthesis.cancel();
    this.speaking = false;
  },
};
