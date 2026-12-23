export type DesktopAlertStatus =
  | 'granted'
  | 'default'
  | 'denied'
  | 'unsupported'
  | 'insecure';

let audioCtx: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    webkitAudioContext?: typeof AudioContext;
  };
  return window.AudioContext || win.webkitAudioContext || null;
}

function ensureAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctor = getAudioContextConstructor();
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

export function getDesktopAlertStatus(): DesktopAlertStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (!window.isSecureContext) {
    return 'insecure';
  }
  return window.Notification.permission;
}

export async function requestDesktopAlertPermission(): Promise<DesktopAlertStatus> {
  const current = getDesktopAlertStatus();
  if (current === 'unsupported' || current === 'insecure') {
    return current;
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return getDesktopAlertStatus();
  }
}

export function unlockNotificationAudio(): void {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export function playNotificationChime(severity?: string): boolean {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      // Attempt scheduling immediately if resume completes synchronously; otherwise bail if still suspended
      // Note: Web Audio often allows scheduling right as resume() resolves on user-activated origins
      if ((ctx.state as string) === 'closed') return false;
    }

    const now = ctx.currentTime;
    const isUrgent = severity === 'urgent' || severity === 'warning';
    const notes = isUrgent
      ? [
          { freq: 880, offset: 0, duration: 0.18, gain: 0.2 },
          { freq: 1108.73, offset: 0.13, duration: 0.18, gain: 0.2 },
          { freq: 880, offset: 0.27, duration: 0.2, gain: 0.2 },
        ]
      : [
          { freq: 659.25, offset: 0, duration: 0.2, gain: 0.15 },
          { freq: 880, offset: 0.12, duration: 0.22, gain: 0.15 },
        ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.offset);

      gain.gain.setValueAtTime(0.0001, now + n.offset);
      gain.gain.linearRampToValueAtTime(n.gain, now + n.offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + n.offset);
      osc.stop(now + n.offset + n.duration + 0.02);
    }

    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export function showDesktopNotification(opts: {
  title: string;
  body: string;
  tag?: string;
  urgent?: boolean;
  silent?: boolean;
  onClick?: () => void;
}): boolean {
  if (getDesktopAlertStatus() !== 'granted') return false;
  try {
    const notif = new window.Notification(opts.title, {
      body: opts.body,
      icon: '/wingrow-icon.svg',
      badge: '/wingrow-icon.svg',
      tag: opts.tag,
      requireInteraction: Boolean(opts.urgent),
      silent: Boolean(opts.silent),
    });

    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restriction
      }
      try {
        notif.close();
      } catch {
        // ignore close error
      }
      opts.onClick?.();
    };

    if (!opts.urgent) {
      setTimeout(() => {
        try {
          notif.close();
        } catch {
          // ignore
        }
      }, 10000);
    }

    return true;
  } catch {
    return false;
  }
}

export function updateFaviconBadge(unreadCount: number, hasUrgent: boolean): void {
  if (typeof document === 'undefined') return;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Rounded navy badge background
    const r = 14;
    const x = 2;
    const y = 2;
    const w = 60;
    const h = 60;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#6366f1';
    ctx.stroke();

    // Crisp "W" monogram
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 34px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('W', 30, 36);

    // Top-right circular unread badge
    if (unreadCount > 0) {
      const label = unreadCount > 9 ? '9+' : String(unreadCount);
      const bx = 46;
      const by = 18;
      const br = 16;

      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = hasUrgent ? '#ef4444' : '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = label.length > 1
        ? '800 16px Inter, system-ui, sans-serif'
        : '800 18px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by + 1);
    }

    const dataUrl = canvas.toDataURL('image/png');
    let link = document.querySelector<HTMLLinkElement>('link[data-wingrow-favicon="1"]');
    if (!link) {
      // Remove or reuse existing icon links cleanly so browser uses updated favicon immediately
      const existing = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
      if (existing.length > 0) {
        link = existing[0];
        for (let i = 1; i < existing.length; i++) {
          existing[i].remove();
        }
        link.setAttribute('data-wingrow-favicon', '1');
      } else {
        link = document.createElement('link');
        link.rel = 'icon';
        link.setAttribute('data-wingrow-favicon', '1');
        document.head.appendChild(link);
      }
    }
    link.type = 'image/png';
    link.href = dataUrl;
  } catch {
    // Ignore canvas/DOM errors
  }
}
