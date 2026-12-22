// 11-24 사용자 요청: 위험지도 카드에 UTIC 원문("[공사] 경인로 영등포고가차도 에서 … 부분통제 서울청")이 그대로 나와 글이 너무 많았다.
// 원문에서 원인(그림 기호)·통제 정도·방향만 뽑아 한 줄로. 뜻을 지어내지 않고 원문에 있는 말만 쓴다. 원문은 접어서 그대로 보여 준다.
import type { RiskZone } from '../types';
import { nonWeatherClosure } from './risk';

export type HazardCause = '침수' | '토사' | '공사' | '사고' | '화재' | '결빙' | '집회' | '행사' | '지하차도' | '대피' | '통제';
export interface HazardBrief { cause: HazardCause; flood: boolean; title: string; effect: string; where?: string }

const CAUSES: Array<[HazardCause, RegExp]> = [
  // 11-24 검토: 맨 '수위'는 '수위계 설치 공사'도 침수로 읽었다 → 침수 점수 규칙(risk.WEATHER_CLOSURE)과 같은 표현만.
  ['침수', /침수|범람|호우|폭우|집중호우|물\s?고임|월류|홍수|수위\s?(상승|증가|위험)|하천\s?(범람|수위|월류)/],
  ['토사', /토사|산사태|낙석|유실/],
  ['화재', /화재/],
  ['사고', /사고|추돌|전복|고장|낙하물/],
  // '무대설치'의 '대설'을 눈으로 읽지 않게.
  ['결빙', /결빙|빙판|살얼음|제설|(?:^|[^가-힣])대설|적설/ /* 11-26 후방탐색 제거(Safari 16.4 미만 호환) */],
  ['집회', /집회|시위|행진/],
  ['행사', /행사|축제|마라톤|무대|퍼레이드|촬영/],
  ['공사', /공사|보수|정비|철거|포장|굴착|도색|점검|유지관리/],
];

export function hazardCause(z: Pick<RiskZone, 'type' | 'name' | 'description'>): HazardCause {
  const text = `${z.description ?? ''} ${z.name ?? ''}`;
  if (z.type === '침수') return '침수';
  const tag = /^\s*\[([^\]]+)\]/.exec(text)?.[1] ?? '';
  // 침수·토사는 원문 어디에 있든 먼저(공사 말이 섞여도 침수 근거가 우선).
  for (const [c, re] of CAUSES.slice(0, 2)) if (re.test(text)) return c;
  for (const [c, re] of CAUSES.slice(2)) if (re.test(tag)) return c;
  for (const [c, re] of CAUSES.slice(2)) if (re.test(text)) return c;
  return z.type === '지하차도' ? '지하차도' : '통제';
}

function effectOf(text: string, type: RiskZone['type']): string {
  // '수락지하차도 방향'처럼 방향 이름에 든 지하차도는 통제 대상이 아니다 → 지하차도 자체가 폐쇄·통제·진입 금지일 때만.
  if (/전면\s?(통제|차단)|전체\s?차로|양방향\s?(통제|차단)|폐쇄|통행\s?금지|진입\s?(금지|통제)/.test(text)) return type === '지하차도' || /지하차도\s*(폐쇄|전면|진입|통제|통행)/.test(text) ? '지하차도 통행 금지' : '전면 통제';
  // '편도 2차로 중 1차로 통제'는 1차로 → 통제 바로 앞·'중' 뒤의 차로 수를 먼저.
  const lanes = /(\d(?:\s*[,·~]\s*\d)*)\s*차로\s*(?:부분\s*)?(?:통제|차단)/.exec(text) ?? /중\s*(\d(?:\s*[,·~]\s*\d)*)\s*차로/.exec(text) ?? /(\d(?:\s*[,·~]\s*\d)*)\s*차로/.exec(text);
  if (lanes) return `${lanes[1].replace(/\s+/g, '')}차로 통제`;
  if (/부분\s?통제|일부\s?통제/.test(text)) return '부분 통제';
  if (/침수/.test(text)) return '도로 침수';
  if (/통제|차단/.test(text)) return '통제';
  return type === '침수' ? '침수' : '주의';
}

function whereOf(text: string, name: string): string | undefined {
  const dir = /([가-힣0-9]{2,14})\s*방향/.exec(text)?.[1];
  if (dir && dir !== name) return `${dir} 방향`;
  const place = /장소\s*[:：]\s*([^/\]]{2,20}?)(?:\/|$|\s{2})/.exec(text)?.[1]?.trim();
  if (place && place !== name) return place;
  return undefined;
}

export function hazardBrief(z: Pick<RiskZone, 'type' | 'name' | 'description'>): HazardBrief {
  const text = (z.description ?? '').replace(/\s+/g, ' ');
  const cause = hazardCause(z), flood = !nonWeatherClosure(z as RiskZone) && (cause === '침수' || cause === '토사' || cause === '지하차도' || cause === '통제');
  const effect = effectOf(text, z.type);
  return { cause, flood, title: `${z.name} · ${effect}`, effect, where: whereOf(text, z.name) };
}

export const CAUSE_LABEL: Record<HazardCause, string> = { 침수: '침수', 토사: '토사·낙석', 공사: '공사', 사고: '사고', 화재: '화재', 결빙: '결빙·눈', 집회: '집회', 행사: '행사', 지하차도: '지하차도', 대피: '대피', 통제: '통제' };
