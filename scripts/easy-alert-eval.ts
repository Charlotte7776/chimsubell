// 11-23 어르신용 쉬운 말 검증: 실제 침수 관련 재난문자 50건.
//  1단계: npx tsx scripts/easy-alert-eval.ts prepare <alerts.json> <out.mjs>   → 서버 컨테이너에서 실행할 판독 스크립트 생성(키는 서버 안에만)
//  2단계: npx tsx scripts/easy-alert-eval.ts score <alerts.json> <results.json> <out.json>  → 검사·통계
import { readFileSync, writeFileSync } from 'node:fs';
import { ALERT_PLACE_SYSTEM_FOR_EVAL, ALERT_PLACE_SCHEMA_FOR_EVAL } from '../src/server/alertPlaces';
import { easyProblem, originalActs } from '../src/domain/easyAlert';

type Alert = { id: string; at: string; text: string; region: string };
function pick50(all: Alert[]): Alert[] {
  const kind = (t: string) => { const o = originalActs(t); return o.lift ? 'lift' : o.evac ? 'evac' : o.block ? 'block' : 'note'; };
  const want: Record<string, number> = { block: 16, evac: 14, lift: 6, note: 14 };
  const out: Alert[] = [];
  for (const k of Object.keys(want)) { const g = all.filter(a => kind(a.text) === k); const step = Math.max(1, Math.floor(g.length / want[k])); for (let i = 0; i < g.length && out.filter(a => kind(a.text) === k).length < want[k]; i += step) out.push(g[i]); }
  for (const a of all) { if (out.length >= 50) break; if (!out.includes(a)) out.push(a); }
  return out.slice(0, 50);
}
const [mode, alertsPath, a3, a4] = process.argv.slice(2);
const allAlerts: Alert[] = JSON.parse(readFileSync(alertsPath, 'utf8').replace(/^\uFEFF/, ''));
// \uCC44\uC810\uC740 \uC800\uC7A5\uB41C \uACB0\uACFC\uC758 50\uAC74 \uADF8\uB300\uB85C(\uAC80\uC0AC \uADDC\uCE59\uC774 \uBC14\uB00C\uC5B4\uB3C4 \uD45C\uBCF8\uC774 \uBC14\uB00C\uC9C0 \uC54A\uAC8C).
const sample = mode === 'score' ? (JSON.parse(readFileSync(a3, 'utf8').replace(/^\uFEFF/, '')) as Array<{ id: string }>).map(r => allAlerts.find(a => a.id === r.id)).filter((a): a is Alert => !!a) : pick50(allAlerts);
if (mode === 'prepare') {
  const js = `import Anthropic from '@anthropic-ai/sdk';
const SYSTEM=${JSON.stringify(ALERT_PLACE_SYSTEM_FOR_EVAL())};const SCHEMA=${JSON.stringify(ALERT_PLACE_SCHEMA_FOR_EVAL())};
const items=${JSON.stringify(sample.map(a => ({ id: a.id, text: a.text })))};
const client=new Anthropic({timeout:30000,maxRetries:1});const out=[];
for(const it of items){try{const r=await client.messages.create({model:'claude-haiku-5-5',max_tokens:4000,output_config:{effort:'medium',format:{type:'json_schema',schema:SCHEMA}},system:SYSTEM,messages:[{role:'user',content:'<sms>\\n'+it.text+'\\n</sms>'}]});
 out.push({id:it.id,raw:JSON.parse(r.content.map(b=>b.type==='text'?b.text:'').join('')),in:r.usage.input_tokens,out:r.usage.output_tokens});}catch(e){out.push({id:it.id,error:String(e?.status||e?.name)});}}
console.log(JSON.stringify(out));`;
  writeFileSync(a3, js); console.log('prepared', sample.length);
} else {
  const results: Array<{ id: string; raw?: any; error?: string; in?: number; out?: number }> = JSON.parse(readFileSync(a3, 'utf8').replace(/^\uFEFF/, ''));
  const rows = sample.map(a => { const r = results.find(x => x.id === a.id); const raw = r?.raw ?? {}; const problem = r?.error ? 'AI 오류' : easyProblem(a.text, { ko: raw.easy, en: raw.english, act: raw.act });
    return { id: a.id, at: a.at, original: a.text, easy: raw.easy ?? '', english: raw.english ?? '', act: raw.act ?? '', passed: !problem, problem, origLen: a.text.length, easyLen: String(raw.easy ?? '').length }; });
  const passed = rows.filter(r => r.passed); const tin = results.reduce((s, r) => s + (r.in ?? 0), 0), tout = results.reduce((s, r) => s + (r.out ?? 0), 0);
  const avg = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
  const summary = { n: rows.length, passed: passed.length, filtered: rows.length - passed.length, problems: rows.filter(r => !r.passed).map(r => r.problem),
    avgOriginalChars: avg(rows.map(r => r.origLen)), avgEasyChars: avg(passed.map(r => r.easyLen)), tokens: { in: tin, out: tout } };
  writeFileSync(a4, JSON.stringify({ summary, rows }, null, 1)); console.log(JSON.stringify(summary, null, 1));
}
