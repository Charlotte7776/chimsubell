// 11-24 AI 재난문자 침수 관련 판단 검증. 키는 서버 컨테이너 안에만 있으므로 판독 스크립트를 만들어 서버에서 돌린다.
//  prepare <out.mjs> <flood_alerts.json> <overview.json> : 과거 침수 문자 표본 20건 + 오늘 전국 문자 전부
//  score <items.json> <results.json>                     : 규칙 vs AI 비교표
import { readFileSync, writeFileSync } from 'node:fs';
import { ALERT_PLACE_SYSTEM_FOR_EVAL, ALERT_PLACE_SCHEMA_FOR_EVAL, cleanAiFlood } from '../src/server/alertPlaces';
import { alertFloodTag } from '../src/domain/officialAlertFeed';
const [mode, a1, a2, a3] = process.argv.slice(2);
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
if (mode === 'prepare') {
  const past = read(a2) as Array<{ id: string; text: string }>;
  const step = Math.floor(past.length / 20);
  const sample = past.filter((_, i) => i % step === 0).slice(0, 20).map(a => ({ id: 'past-' + a.id, text: a.text, kind: '' }));
  const today = (read(a3).alerts.items as Array<{ id: string; text: string; kind: string }>).map(a => ({ id: a.id, text: a.text, kind: a.kind ?? '' }));
  const items = [...sample, ...today];
  writeFileSync(a1.replace(/\.mjs$/, '.items.json'), JSON.stringify(items));
  writeFileSync(a1, `import Anthropic from '@anthropic-ai/sdk';
const SYSTEM=${JSON.stringify(ALERT_PLACE_SYSTEM_FOR_EVAL())};const SCHEMA=${JSON.stringify(ALERT_PLACE_SCHEMA_FOR_EVAL())};
const items=${JSON.stringify(items.map(i => ({ id: i.id, text: i.text })))};
const client=new Anthropic({timeout:30000,maxRetries:1});const out=[];let inTok=0,outTok=0;const t0=Date.now();
for(const it of items){const s=Date.now();try{const r=await client.messages.create({model:'claude-haiku-5-5',max_tokens:4000,output_config:{effort:'medium',format:{type:'json_schema',schema:SCHEMA}},system:SYSTEM,messages:[{role:'user',content:'<sms>\\n'+it.text+'\\n</sms>'}]});
inTok+=r.usage.input_tokens;outTok+=r.usage.output_tokens;const body=r.content.map(b=>b.type==='text'?b.text:'').join('');out.push({id:it.id,raw:JSON.parse(body),ms:Date.now()-s,usage:r.usage});}catch(e){out.push({id:it.id,error:String(e).slice(0,200)});}}
console.log(JSON.stringify({results:out,inTok,outTok,totalMs:Date.now()-t0}));
`);
  console.log('items', items.length);
} else if (mode === 'score') {
  const items = read(a1) as Array<{ id: string; text: string; kind: string }>;
  const res = read(a2);
  const by = new Map((res.results as any[]).map(r => [r.id, r]));
  const rows = items.map(i => { const r = by.get(i.id) as any; const ai = r?.raw ? cleanAiFlood(r.raw) : null; return { id: i.id, past: i.id.startsWith('past-'), rule: alertFloodTag(i), ai: ai ? (ai.related ? 'flood' : 'other') : 'error', reason: ai?.reason ?? r?.error ?? '', ms: r?.ms, text: i.text.slice(0, 70) }; });
  const n = rows.length, past = rows.filter(r => r.past), today = rows.filter(r => !r.past);
  console.log(`n=${n} tokens in=${res.inTok} out=${res.outTok} avg in=${Math.round(res.inTok / n)} out=${Math.round(res.outTok / n)} avg ms=${Math.round(rows.reduce((s, r) => s + (r.ms ?? 0), 0) / n)}`);
  console.log(`past flood sample: AI flood ${past.filter(r => r.ai === 'flood').length}/${past.length}, rule flood ${past.filter(r => r.rule !== 'other').length}/${past.length}`);
  console.log(`today: AI flood ${today.filter(r => r.ai === 'flood').length}/${today.length}, rule flood ${today.filter(r => r.rule !== 'other').length}/${today.length}`);
  for (const r of rows) if (r.past ? r.ai !== 'flood' : r.ai !== (r.rule === 'other' ? 'other' : 'flood')) console.log('DIFF', r.id, 'rule=' + r.rule, 'ai=' + r.ai, '|', r.reason, '|', r.text);
  writeFileSync(a2.replace(/\.json$/, '.table.json'), JSON.stringify(rows, null, 1));
}
