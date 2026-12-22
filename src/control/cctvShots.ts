// 12-07 CCTV 판독 상향: 판독에 보낼 화면을 담는다(대피소 CCTV·자동 순찰 공용).
//  - 지금 화면 1장(640px) + 약 1.5초 간격 2장(480px, 물결·흐름 확인용)
//  - 도로 부분 확대 1장: 화면 아래 60%를 원본 해상도로 잘라(최대 960px) 노면·연석·차선이 뭉개지지 않게. 밤 흑백·어두운 화면은 밝기를 편다.
import { isGrayFrame } from './frameColor';

export const SHOT_POLICY = { gapMs: 1500, extraFrames: 2, extraWidth: 480, cropTop: 0.4, cropMaxWidth: 960, darkMean: 90, maxBytes: 70_000 } as const;

/** 도로 부분: 화면 아래 60%(국도 CCTV는 위쪽이 하늘·먼 산, 아래쪽이 도로). */
export function cropRect(w: number, h: number) {
  const y = Math.round(h * SHOT_POLICY.cropTop);
  return { x: 0, y, w, h: h - y };
}
/** 밝기 펴기 기준: 어두운 2%·밝은 2%를 뺀 범위. 이미 넓게 퍼져 있으면(차이 200 이상) 손대지 않는다. */
export function levelRange(lum: ArrayLike<number>): { lo: number; hi: number } | null {
  const hist = new Array(256).fill(0); let n = 0;
  for (let i = 0; i < lum.length; i++) { hist[Math.max(0, Math.min(255, Math.round(lum[i])))]++; n++; }
  if (!n) return null;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.02) { hi = v; break; } }
  return hi - lo >= 200 || hi <= lo ? null : { lo, hi };
}
/** RGBA를 제자리에서 밝기 펴기. 바꿨으면 true. */
export function stretchLevels(data: Uint8ClampedArray): boolean {
  const lum = new Float32Array(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) lum[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const r = levelRange(lum); if (!r) return false;
  const k = 255 / (r.hi - r.lo);
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - r.lo) * k;
  return true;
}
export const meanLum = (data: ArrayLike<number>) => { let s = 0, n = 0; for (let i = 0; i + 2 < data.length; i += 16) { s += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; n++; } return n ? s / n : 0; };

function toJpeg(c: HTMLCanvasElement, maxBytes: number = SHOT_POLICY.maxBytes): string | null {
  for (const q of [0.7, 0.55, 0.4, 0.3, 0.2]) { const d = c.toDataURL('image/jpeg', q); if (d.length * 0.75 <= maxBytes) return d; }
  return null;
}
function draw(video: CanvasImageSource & { videoWidth?: number; videoHeight?: number }, width: number, sx = 0, sy = 0, sw?: number, sh?: number) {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 360;
  const w0 = sw ?? vw, h0 = sh ?? vh, w = Math.min(width, w0), h = Math.round(w * (h0 / w0));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  g.drawImage(video, sx, sy, w0, h0, 0, 0, w, h);
  return { c, g };
}
/** 도로 부분 확대 한 장(밤·어두우면 밝기 보정). */
export function captureCrop(video: HTMLVideoElement, gray: boolean): string | null {
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw || !vh) return null;
  const r = cropRect(vw, vh), d = draw(video, SHOT_POLICY.cropMaxWidth, r.x, r.y, r.w, r.h); if (!d) return null;
  try {
    const px = d.g.getImageData(0, 0, d.c.width, d.c.height);
    if ((gray || meanLum(px.data) < SHOT_POLICY.darkMean) && stretchLevels(px.data)) d.g.putImageData(px, 0, 0);
  } catch { /* 픽셀을 못 읽으면 보정 없이 */ }
  return toJpeg(d.c);
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const seek = (video: HTMLVideoElement, t: number) => new Promise<void>(ok => { const done = () => { clearTimeout(timer); video.removeEventListener('seeked', done); ok(); }; const timer = setTimeout(done, 4000); video.addEventListener('seeked', done); video.currentTime = t; });
/** 자동 순찰용: 받아 둔 짧은 영상에서 t, t+1.5초, t+3초 화면을 찾아 담는다(재생하지 않고 시점 이동). */
export async function captureClipShots(video: HTMLVideoElement, main: (v: HTMLVideoElement) => string | null): Promise<{ image: string; frames: string[]; crop: string | null; gray: boolean } | null> {
  const dur = Number.isFinite(video.duration) ? video.duration : 0;
  const gap = SHOT_POLICY.gapMs / 1000, span = gap * SHOT_POLICY.extraFrames;
  if (dur > 2) await seek(video, Math.max(0, Math.min(dur * 0.6, dur - span - 0.3)));
  const image = main(video); if (!image) return null;
  const gray = isGrayFrame(video), crop = captureCrop(video, gray), frames: string[] = [];
  const start = video.currentTime;
  for (let i = 1; i <= SHOT_POLICY.extraFrames && start + gap * i < dur - 0.1; i++) {
    await seek(video, start + gap * i);
    const d = draw(video, SHOT_POLICY.extraWidth); const f = d && toJpeg(d.c, 45_000); if (f) frames.push(f);
  }
  return { image, frames, crop, gray };
}
/** 판독용 화면 묶음. video는 재생 중이어야 연속 화면이 서로 다르다(정지면 같은 화면이 가고, AI는 한 장처럼 본다). */
export async function captureShots(video: HTMLVideoElement, main: (v: HTMLVideoElement) => string | null): Promise<{ image: string; frames: string[]; crop: string | null; gray: boolean } | null> {
  const image = main(video); if (!image) return null;
  const gray = isGrayFrame(video), crop = captureCrop(video, gray), frames: string[] = [];
  for (let i = 0; i < SHOT_POLICY.extraFrames; i++) {
    await wait(SHOT_POLICY.gapMs);
    if (video.ended || video.paused) break;
    const d = draw(video, SHOT_POLICY.extraWidth); const f = d && toJpeg(d.c, 45_000); if (f) frames.push(f);
  }
  return { image, frames, crop, gray };
}
