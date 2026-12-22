// 어르신 모드 「소리로 듣기」 문장. 화면과 같은 판단 단계에서만 만든다.
// id가 있는 문장은 public/audio/<id>.mp3 녹음(타입캐스트)을 쓰고, 없으면 기기 음성으로 읽는다.
export type SpeechPart = { id: string | null; text: string };

const LEVEL: Record<string, SpeechPart> = {
  위험: { id: 'level_danger', text: '지금 우리 동네는 위험합니다.' },
  경계: { id: 'level_warning', text: '지금 우리 동네는 경계 단계입니다.' },
  주의: { id: 'level_caution', text: '지금 우리 동네는 주의가 필요합니다.' },
  낮음: { id: 'level_low', text: '지금 우리 동네는 위험이 낮습니다.' },
};
const PENDING: SpeechPart = { id: 'level_pending', text: '지금은 자료가 부족해서 판단할 수 없습니다. 재난문자를 꼭 확인하세요.' };
const ACTION: Record<string, SpeechPart> = {
  // 11-24 Codex 점검: 대피 명령이 없는데 '대피소로 이동하세요'는 화면보다 강한 지시였다 → 화면 행동과 같은 수준으로. 대피는 공식 안내에 따르게.
  move: { id: null, text: '하천과 지하차도, 낮은 곳에 가까이 가지 마세요. 대피하라는 안내가 오면 바로 대피소로 이동하세요.' },
  watch: { id: 'act_watch', text: '하천 근처와 낮은 곳은 피하시고, 상황을 계속 확인하세요.' },
  official: { id: 'act_official', text: '시청과 재난문자 안내를 먼저 따르세요.' },
};

// 11-21 장애인 모드: 11/19 이후 새 카드도 읽는다. 녹음이 없는 문장(장소 이름 등)은 기기 음성으로 읽는다.
//  alert: 2단계 판단(내 지역 재난문자)이 걸렸을 때 화면의 행동 문장
//  shelter: 대피소 추천 1순위 이름과 거리(km)
//  confirmed: 관제 담당자가 확인한 위험 구간이 주변에 있음
//  flood: 11-23 홍수위험지도 침수 예상 구역(화면 한 줄과 같은 내용). raised면 그 때문에 단계를 올렸음.
export type SpeechExtras = { synthetic?: boolean; offline?: boolean; alert?: string | null; shelter?: { name: string; km: number | null } | null; confirmed?: boolean; flood?: { raised: boolean } | null };
const kmText = (km: number) => km < 1 ? `${Math.max(100, Math.round(km * 10) * 100)}미터` : `${km.toFixed(1)}킬로미터`;
export function floodSpeech(flood: SpeechExtras['flood']): SpeechPart | null {
  if (!flood) return null;
  return { id: null, text: flood.raised ? '이곳은 큰비 때 잠길 수 있는 곳이라 한 단계 높여 알려 드립니다.' : '이곳은 큰비 때 잠길 수 있는 곳입니다.' };
}

export function seniorSpeechScript(level: string | undefined, locationLabel: string, { synthetic = false, offline = false, alert = null, shelter = null, confirmed = false, flood = null }: SpeechExtras = {}): SpeechPart[] {
  const elevated = level === '위험' || level === '경계';
  const parts: SpeechPart[] = [];
  if (synthetic) parts.push({ id: 'demo_notice', text: '이것은 연습 화면입니다. 실제 경보가 아닙니다.' });
  if (offline) parts.push({ id: 'offline_notice', text: '통신이 끊겨서 최신 정보가 아닐 수 있습니다.' });
  if (locationLabel.trim()) parts.push({ id: null, text: `${locationLabel.trim()} 기준입니다.` });
  parts.push((level && LEVEL[level]) || PENDING);
  // 단계 바로 뒤: 왜 그 단계인지 먼저 듣도록. 연습 화면에서는 읽지 않는다(실제 위치 판정이 아님).
  const floodPart = synthetic ? null : floodSpeech(flood);
  if (floodPart) parts.push(floodPart);
  if (!synthetic && alert?.trim()) parts.push({ id: null, text: `내 지역 재난문자를 확인했습니다. ${alert.trim().replace(/[.。]?$/, '.')}` });
  parts.push(elevated ? ACTION.move : level === '주의' ? ACTION.watch : ACTION.official);
  if (!synthetic && confirmed) parts.push({ id: null, text: '주변에 관제 담당자가 확인한 위험 구간이 있습니다. 위험지도에서 확인하세요.' });
  if (!synthetic && shelter?.name.trim()) parts.push({ id: null, text: `추천 대피소 첫 번째는 ${shelter.name.trim()}${shelter.km !== null && Number.isFinite(shelter.km) ? `, ${kmText(shelter.km)}` : ''}입니다. 개방 여부는 현장 안내를 따르세요.` });
  parts.push({ id: 'shelter_hint', text: '대피소는 화면 아래 대피시설 확인하기 버튼을 누르면 볼 수 있습니다.' });
  if (elevated) parts.push({ id: 'act_call', text: '위급하면 119에 전화하세요.' });
  return parts;
}
