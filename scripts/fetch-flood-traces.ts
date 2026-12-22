// 11-23 행정안전부 침수흔적도(DSSP-IF-00117) 전국 전체를 받아 JSONL로 저장. 키는 출력하지 않는다.
// 사용: npx tsx scripts/fetch-flood-traces.ts <out.jsonl> [rowsPerPage]
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
dotenv.config({ path: resolve(process.cwd(), '..', '..', '.env') });
const key = process.env.FLOODTRACE_SERVICE_KEY;
if (!key) { console.log('키 없음'); process.exit(1); }
const out = process.argv[2]; const rows = Number(process.argv[3] ?? 1000);
// SN은 연도마다 다시 매겨져 겹친다 → 여러 칸을 묶어 구분
const idOf = (it: any) => [it.SN, it.FLDN_YR, it.STDG_SGG_CD, it.FLDN_AREA, it.FLDN_BGNG_YMD, String(it.GEOM ?? '').slice(0, 60)].join('|');
const seen = new Set<string>();
if (existsSync(out)) for (const l of readFileSync(out, 'utf8').split('\n')) if (l) seen.add(idOf(JSON.parse(l)));
const w = createWriteStream(out, { flags: 'a' });
async function page(n: number) {
  const url = new URL('https://www.safetydata.go.kr/V2/api/DSSP-IF-00117');
  url.searchParams.set('serviceKey', decodeURIComponent(key!)); url.searchParams.set('pageNo', String(n));
  url.searchParams.set('numOfRows', String(rows)); url.searchParams.set('returnType', 'json');
  for (let t = 0; t < 5; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(120000) });
      const j = JSON.parse(await r.text());
      if (j.header?.resultCode !== '00') throw new Error('result ' + JSON.stringify(j.header));
      return { total: Number(j.totalCount), items: (j.body ?? []) as any[] };
    } catch (e) { console.log('재시도', n, String(e).slice(0, 120)); await new Promise(s => setTimeout(s, 3000 * (t + 1))); }
  }
  throw new Error('page fail ' + n);
}
const first = await page(1); const pages = Math.ceil(first.total / rows);
console.log('total', first.total, 'pages', pages, 'already', seen.size);
let added = 0;
for (let n = 1; n <= pages; n++) {
  const { items } = n === 1 ? first : await page(n);
  for (const it of items) { const id = idOf(it); if (!seen.has(id)) { seen.add(id); w.write(JSON.stringify(it) + '\n'); added++; } }
  if (n % 5 === 0 || n === pages) console.log('page', n, '/', pages, 'saved', seen.size);
}
w.end(); console.log('done added', added, 'total saved', seen.size);
