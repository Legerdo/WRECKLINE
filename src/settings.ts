// 연출·음량 설정. 게임 저장과 분리해 따로 보관한다.
export interface Settings {
  shake: number;
  flash: number;
  particles: number;
  reducedMotion: boolean;
  master: number;
  sfx: number;
  music: number;
  speed: number;
  safeGuide: boolean;
  labels: boolean;
}

const KEY = 'wreckline.settings.v1';

export function defaultSettings(): Settings {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    shake: reduce ? 0 : 0.8,
    flash: reduce ? 0.2 : 0.7,
    particles: 1,
    reducedMotion: !!reduce,
    master: 0.8,
    sfx: 0.9,
    music: 0.45,
    speed: 1,
    safeGuide: false,
    labels: true,
  };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    return { ...d, ...s };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 저장 공간 부족 등은 무시 */
  }
}
