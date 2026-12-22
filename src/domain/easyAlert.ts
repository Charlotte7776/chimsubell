// 11-23 어르신용 재난문자 쉬운 말(+영어 한 문장). AI가 쓴 문장은 아래 검사를 모두 통과할 때만 쓴다.
// 뜻이 바뀌면 버리고 기존 규칙 문장·원문만 보여 준다. 원문은 화면에 항상 함께 둔다.
export type EasyAct = '대피' | '통제' | '주의' | '해제' | '안내';
export type EasyAlert = { ko: string; en: string; act: EasyAct };
export const EASY_ALERT_LIMITS = { ko: 80, en: 220 } as const;
export const EASY_ACTS: readonly EasyAct[] = ['대피', '통제', '주의', '해제', '안내'];

/** 원문에서 행동 종류를 키워드로(AI 판단과 대조용). */
export function originalActs(text: string) {
  return {
    evac: /대피|피하시기|이동하시기|이동하여|대피소|(안전한|높은) ?(곳|장소)으로 ?이동|고지대로/.test(text),
    block: /통제|금지|통행|출입|진입|차단/.test(text),
    // "침수 해제 시 운행 재개"처럼 조건부 해제는 지금 해제가 아니다(11-23 50건 재채점).
    lift: /해제|재개|정상화/.test(text.replace(/[^\s,.()]*\s*(해제|재개|정상화)\s*(시|되면|될 ?때|할 ?때|예정|까지|가능)[^.)]*/g, '')),
  };
}
// 숫자는 낱자리 묶음으로 비교한다("2026.8.17." ↔ "8월 17일", "15:30" ↔ "15시 30분").
const NUMBER = /\d+/g;
// 고유 장소로 볼 낱말: 이름(2자 이상) + 장소 꼬리말. "있으면·곳으로·길로" 같은 말끝은 장소가 아니다(11-23 50건 시험에서 오탐).
const PLACE_WORD = /[가-힣A-Za-z0-9]{2,10}(?:교차로|사거리|삼거리|오거리|지하차도|지하도|터널|저수지|IC|나들목|대교|교량|천|강|댐|센터|학교|공원|시장|마을|아파트|주차장)(?=[\s,.·은는이가을를에의로과와도]|$)/g;
const squash = (s: string) => s.replace(/[\s~·,.()\[\]]/g, '');
const EASY_WORDS = new Set(['강변', '강가', '물가', '다리', '큰길', '골목길', '다른길', '찻길', '차도', '인도', '아랫길', '도로', '하천', '개천', '냇가', '근처하천', '주변하천', '지하주차장', '높은곳', '마을회관']);

/** 검사 결과: 통과면 null, 아니면 이유. */
export function easyProblem(original: string, e: { ko?: unknown; en?: unknown; act?: unknown }): string | null {
  const ko = typeof e.ko === 'string' ? e.ko.trim() : '', en = typeof e.en === 'string' ? e.en.trim() : '';
  if (ko.length < 6 || ko.length > EASY_ALERT_LIMITS.ko) return '쉬운 말 길이';
  if (en.length > EASY_ALERT_LIMITS.en) return '영어 길이';
  if (!EASY_ACTS.includes(e.act as EasyAct)) return '행동 종류';
  // 한자·중국어 글자가 섞이면 버린다(11-23 시험: "아주 强한 비").
  if (/[㐀-鿿豈-﫿]/.test(ko) || /[㐀-鿿]/.test(en)) return '한자 섞임';
  // 1) 원문에 없는 숫자(시각·수위·번호)를 만들면 버린다.
  const nums = new Set((original.match(NUMBER) ?? []).map(n => n.replace(/^0+(?=\d)/, '')));
  for (const n of [...(ko.match(NUMBER) ?? []), ...(en.match(NUMBER) ?? [])]) if (!nums.has(n.replace(/^0+(?=\d)/, ''))) return `원문에 없는 숫자 ${n}`;
  // 2) 원문에 없는 장소 이름을 만들면 버린다(쉬운 일반어 "강변·다리" 등은 허용).
  const hay = squash(original);
  for (const w of ko.match(PLACE_WORD) ?? []) { const core = squash(w); if (EASY_WORDS.has(core) || core.length < 2) continue; if (!hay.includes(core) && !hay.includes(core.slice(0, -1))) return `원문에 없는 장소 ${w}`; }
  // 3) 행동이 원문과 같아야 한다: 대피를 빼거나 보태지 않고, 통제를 빼지 않는다.
  const o = originalActs(original);
  const koEvac = /대피|피하|피해|옮기|옮겨|이동하|대피소|높은 ?곳으로/.test(ko), koBlock = /못 ?가|못 ?지나|못 ?들어|가지 ?마|들어가지|지나가지|다니지|통제|막혀|막았|금지|다니지 않|운행.*중단|안 ?다녀|(지나|갈|다닐|들어갈|지나갈) ?수 ?없|가지 ?않|가지 ?말/.test(ko);
  // "다시 다닐 때까지 기다리세요"처럼 조건부는 해제로 보지 않는다.
  const koLift = /해제|풀렸|다시 ?(다닐|다니|갈|가도|지나|쓸|이용|운행)|재개/.test(ko.replace(/(다시 ?\S+|해제|재개)\s*(때까지|면|될 ?때|예정)\S*/g, ''));
  if (o.evac && !koEvac) return '대피가 빠짐';
  if (!o.evac && koEvac && !o.block && !o.lift) return '원문에 없는 대피';
  if (o.block && !o.evac && !o.lift && !koBlock) return '통제가 빠짐';
  // 11-23 Codex 지적: '통제 해제'를 '들어가지 마세요'로 뒤집어도 통과했다 → 해제 원문은 해제 표현이 꼭 있어야 한다.
  if (o.lift && !koLift) return '해제가 빠짐';
  if (!o.lift && koLift) return '원문에 없는 해제';
  if (en && o.block && !o.lift && /\b(you may|can now|free to)\b.*\b(drive|go|pass|use|enter)\b|\breopen|\bopen again|\blifted\b/i.test(en)) return '영어에 원문에 없는 해제';
  if (en && o.lift && !/lift|reopen|open again|resum|back to normal|no longer|ended|can (now )?(use|pass|drive|go)/i.test(en)) return '영어에 해제가 빠짐';
  // 4) 안심시키는 말은 쓰지 않는다.
  if (/안전합니다|안전해요|안전하니|괜찮습니다|괜찮아요|걱정 ?마|걱정하지/.test(ko) || /\b(safe now|no danger|don't worry)\b/i.test(en)) return '안심 표현';
  if (en && o.evac && !/evacuat|move|leave|shelter|safe place|safer place|get away|higher ground/i.test(en)) return '영어에 대피가 빠짐';
  // 11-23 Codex 지적: "Do not evacuate. Stay where you are."가 'evacuat' 글자만으로 통과했다 → 부정·제자리 지시는 버린다.
  if (en && o.evac && /\b(do not|don't|no need to|not necessary to|never)\s+(evacuate|leave)\b|\bstay (where you are|put|home|inside)\b/i.test(en)) return '영어에 대피를 뒤집음';
  if (o.evac && /대피하지 ?마|대피할 ?필요 ?없|그대로 계세요|움직이지 ?마/.test(ko)) return '대피를 뒤집음';
  if (en && !o.evac && /evacuat/i.test(en)) return '영어에 원문에 없는 대피';
  return null;
}
export function cleanEasy(original: string, raw: unknown): EasyAlert | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const e = { ko: String(o.easy ?? o.ko ?? '').replace(/\s+/g, ' ').trim(), en: String(o.english ?? o.en ?? '').replace(/\s+/g, ' ').trim(), act: o.act };
  return easyProblem(original, e) ? null : { ko: e.ko, en: e.en, act: e.act as EasyAct };
}
