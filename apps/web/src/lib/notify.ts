/**
 * Mobile PWA Notification + Crisp Two-Tone Notification Chime (Web Audio API)
 * Works on Android, iPhone (iOS 16.4+ PWA), and Desktop — zero external audio files needed.
 */

export function playNotificationSound() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.18, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration);
    };

    // Pleasant two-note chime (C6 -> E6)
    playTone(1046.5, 0, 0.18);
    playTone(1318.5, 0.16, 0.28);
  } catch {
    // ignore autoplay restriction errors before user gesture
  }
}

export async function sendMobileNotification(title: string, body: string, url = '/announcements') {
  if (typeof window === 'undefined') return;
  try {
    playNotificationSound();
    if ('vibrate' in navigator) {
      navigator.vibrate([250, 100, 250]);
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, {
          body,
          icon: '/gfe-icon.svg',
          badge: '/gfe-icon.svg',
          tag: `gfe-notif-${Date.now()}`,
          renotify: true,
          data: { url },
        } as NotificationOptions);
      } else {
        new Notification(title, { body, icon: '/gfe-icon.svg' });
      }
    }
  } catch {
    // ignore unsupported browsers
  }
}
