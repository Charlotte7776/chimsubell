// 11-20 B. 카메라마다 "평상시(마른 날) 화면" 한 장을 서버에 둔다. Claude가 평상시와 지금을 비교해 젖은 노면·그림자를 물로 착각하는 일을 줄인다.
// - 화면은 공개 교통 CCTV의 한 장면(JPEG, 90KB 이하)이다. 사람·번호판 판독용이 아니다.
// - 저장 위치: CCTV_BASELINE_DIR 또는 CACHE_DIR/cctv-baseline. 둘 다 없으면 저장하지 않는다(비교 없이 한 장만 판독).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function dir(): string | null {
  const d = process.env.CCTV_BASELINE_DIR || (process.env.CACHE_DIR ? join(process.env.CACHE_DIR, 'cctv-baseline') : '');
  return d || null;
}
const fileOf = (id: string) => { const d = dir(); return d && /^[0-9a-f]{16}$/.test(id) ? join(d, id + '.jpg') : null; };

export function readBaseline(id: string): { base64: string; savedAt: string } | null {
  const f = fileOf(id);
  if (!f || !existsSync(f)) return null;
  try { return { base64: readFileSync(f).toString('base64'), savedAt: statSync(f).mtime.toISOString() }; } catch { return null; }
}
export function baselineInfo(id: string): { savedAt: string } | null {
  const f = fileOf(id);
  if (!f || !existsSync(f)) return null;
  try { return { savedAt: statSync(f).mtime.toISOString() }; } catch { return null; }
}
/** overwrite=false 이면 이미 있을 때 저장하지 않는다(시연 화면에서 덮어쓰기 방지). */
export function saveBaseline(id: string, base64Jpeg: string, overwrite: boolean): 'saved' | 'exists' | 'unavailable' {
  const d = dir(), f = fileOf(id);
  if (!d || !f) return 'unavailable';
  if (!overwrite && existsSync(f)) return 'exists';
  try {
    mkdirSync(d, { recursive: true });
    const tmp = f + '.tmp';
    writeFileSync(tmp, Buffer.from(base64Jpeg, 'base64'), { mode: 0o600 });
    renameSync(tmp, f);
    return 'saved';
  } catch { return 'unavailable'; }
}
