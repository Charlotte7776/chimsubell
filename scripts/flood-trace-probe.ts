// 11-23 행정안전부 침수흔적도(재난안전데이터 공유플랫폼 DSSP-IF-00117) 호출 가능 여부만 확인. 키는 출력하지 않는다.
import dotenv from 'dotenv';
import { resolve } from 'node:path';
dotenv.config({ path: resolve(process.cwd(), '..', '..', '.env') });
const key = process.env.FLOODTRACE_SERVICE_KEY || process.env.SAFETYDATA_SERVICE_KEY;
if (!key) { console.log('키 없음'); process.exit(0); }
const url = new URL('https://www.safetydata.go.kr/V2/api/DSSP-IF-00117');
url.searchParams.set('serviceKey', decodeURIComponent(key)); url.searchParams.set('pageNo', '1'); url.searchParams.set('numOfRows', String(process.argv[2] ?? 2)); url.searchParams.set('returnType', 'json');
const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
const text = await r.text();
console.log('HTTP', r.status, '길이', text.length);
try {
  const j = JSON.parse(text); const h = j.header ?? j.response?.header; console.log('header', JSON.stringify(h));
  const body = j.body ?? j.response?.body; const items = Array.isArray(body) ? body : body?.items?.item ?? body?.items ?? [];
  console.log('totalCount', j.totalCount ?? body?.totalCount, '첫 항목 키', items[0] ? Object.keys(items[0]).join(',') : '없음');
  if (items[0]) console.log('예시', JSON.stringify({ ...items[0], GEOM: String(items[0].GEOM ?? '').slice(0, 120) }).slice(0, 600));
} catch { console.log('JSON 아님:', text.replace(/serviceKey=[^&"\s]+/g, 'serviceKey=***').slice(0, 300)); }
