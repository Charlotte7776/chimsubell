// 11-24 밤 적외선(흑백) CCTV 판별. 브라우저가 화면을 담을 때 색 차이(채도)를 재서, 거의 색이 없으면 흑백으로 본다.
// 흑백이면 서버가 적외선 판독 안내를 붙이고, AI가 "물 안 보임"이라고 해도 "판단 어려움(담당자 확인)"으로 바꾼다.
// 근거: 밤 흑백 시험 47장(11-23) — 안내+규칙으로 실제 잠김 11장 중 물 보임 2→4장, "물 없음" 잘못 1→0장.
// maxChroma 3: 11-24 시험 화면 214장 중 밤 적외선 38장은 모두 0, 가장 흐린 컬러 화면이 7.9 → 3이면 겹치지 않는다.
export const GRAY_POLICY = { maxChroma: 3, sampleStep: 7, size: 64 } as const;
/** RGBA 픽셀의 평균 색 차이(최댓값-최솟값, 0~255). 흑백 영상은 압축 잡음 정도(0~5)만 남는다. */
export function meanChroma(data: ArrayLike<number>, step: number = GRAY_POLICY.sampleStep): number {
  let sum = 0, n = 0;
  for (let i = 0; i + 2 < data.length; i += 4 * step) { const r = data[i], g = data[i + 1], b = data[i + 2]; sum += Math.max(r, g, b) - Math.min(r, g, b); n++; }
  return n ? sum / n : 0;
}
export const isGrayChroma = (chroma: number) => chroma <= GRAY_POLICY.maxChroma;
/** 영상·그림 한 장면이 흑백인지. 판별할 수 없으면 false(기존 판독 그대로). */
export function isGrayFrame(source: CanvasImageSource): boolean {
  try {
    const c = document.createElement('canvas'); c.width = GRAY_POLICY.size; c.height = Math.round(GRAY_POLICY.size * 9 / 16);
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return false;
    g.drawImage(source, 0, 0, c.width, c.height);
    return isGrayChroma(meanChroma(g.getImageData(0, 0, c.width, c.height).data));
  } catch { return false; }
}
