// 12-07 본선 위원 B(시각장애인 경로): 전국 점자블록·턱 자료는 없어 다음 계획으로 두고,
// 지금은 도보 검사 결과(침수·통제 구간, 침수 예상 구역, 지하보도, 계단, 교량, 우회 안내)를 장애인 모드에서 소리로 읽어 준다.
// 화면 글자와 같은 내용만 읽는다(새 판단을 만들지 않음). 기호는 소리 내기 좋게 바꾼다.
import type { SpeechPart } from './seniorSpeech';
import type { WalkCheck, WalkFinding } from './walkRouteCheck';
import type { WalkDetour } from './detour';

export const WALK_SPEECH_LIMITS = { findings: 4, turns: 3 } as const;
/** public/audio/act_watch.mp3 녹음과 같은 문장(seniorSpeech ACTION.watch). */
export const WALK_WATCH: SpeechPart = { id: 'act_watch', text: '하천 근처와 낮은 곳은 피하시고, 상황을 계속 확인하세요.' };
const say = (s: string) => s.replace(/[()]/g, ' ').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
const distance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}킬로미터` : `${Math.round(m / 10) * 10}미터`);
const LABEL: Record<WalkFinding['level'], string> = { block: '위험', caution: '주의', info: '참고' };

type Input = Pick<WalkCheck, 'status' | 'title' | 'findings' | 'distanceM' | 'minutes'> & { stairFree?: boolean; detour?: Pick<WalkDetour, 'avoided' | 'extraM' | 'turns'> };

export function walkSpeechParts(r: Input): SpeechPart[] {
  const parts: SpeechPart[] = [{ id: null, text: `도보 경로 검사 결과. ${say(r.title)}. 걸어서 약 ${r.minutes}분, ${distance(r.distanceM)}.` }];
  if (r.detour) parts.push({ id: null, text: `${r.status === 'unverified' ? '막힌 구간을 피한 길이지만, 다른 위험은 확인하지 못했어요' : '위험 구간을 피해 돌아가는 길이에요'}. 피한 곳, ${r.detour.avoided.map(say).join(', ')}.${r.detour.extraM > 0 ? ` 약 ${distance(r.detour.extraM)} 더 걸어요.` : ''}` });
  if (r.stairFree) parts.push({ id: null, text: r.findings.some(f => f.kind === 'stairs') ? '계단 없는 길을 찾았지만 계단 구간이 남아 있어요.' : '계단 없는 길이에요.' });
  const shown = r.findings.slice(0, WALK_SPEECH_LIMITS.findings);
  if (!shown.length) parts.push({ id: null, text: '받은 통제와 제보, 침수 예상 구역, 지하보도와 겹치는 구간을 찾지 못했어요. 현장 안내를 함께 확인하세요.' });
  shown.forEach((f, i) => parts.push({ id: null, text: `${LABEL[f.level]} ${i + 1}. ${say(f.text)}.` }));
  if (r.findings.length > shown.length) parts.push({ id: null, text: `이 밖에 ${r.findings.length - shown.length}곳이 더 있어요. 화면에서 확인하세요.` });
  if (r.detour?.turns.length) parts.push({ id: null, text: `돌아가는 길 안내. ${r.detour.turns.slice(0, WALK_SPEECH_LIMITS.turns).map((t, i) => `${i + 1}. ${say(t)}`).join('. ')}.` });
  if (r.status === 'blocked') parts.push({ id: null, text: '다른 대피시설을 고르거나 높은 곳으로 먼저 이동하세요.' });
  // 12-07 Codex 점검: 모든 문장이 녹음 없는 문장이라 한국어 음성 엔진이 없는 폰은 아무 소리도 못 들었다
  // → 위험·주의·확인 못 함이면 마지막에 녹음 있는 행동 문장 하나(엔진이 있으면 같은 목소리로 읽힘).
  if (r.status !== 'checked') parts.push(WALK_WATCH);
  return parts;
}
