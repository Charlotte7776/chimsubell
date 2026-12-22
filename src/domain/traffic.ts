import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { RiskZone } from '../types';
import { observationTime } from './risk';

export function parseTrafficXml(xml: string, now=Date.now()) {
  if(/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml)!==true) throw new Error('UTIC XML 형식 확인 실패');
  const parsed=new XMLParser({parseTagValue:false,trimValues:true}).parse(xml);
  if(!Object.hasOwn(parsed,'result')) throw new Error('UTIC 응답을 확인할 수 없습니다. 인증키·등록 IP를 확인하세요.');
  const raw=parsed.result?.record;
  if(raw===undefined && parsed.result && typeof parsed.result==='object' && Object.keys(parsed.result).length) throw new Error('UTIC 데이터 응답에 돌발정보 목록이 없습니다.');
  const rows: Record<string,string>[] = raw ? (Array.isArray(raw)?raw:[raw]) : [];
  if(!rows.length && typeof parsed.result==='string' && parsed.result.trim()) throw new Error('UTIC 데이터 응답 확인 실패');
  let omittedCount=0;
  const items: RiskZone[]=[];
  for(const row of rows) {
    const lat=Number(row.locationDataY),lng=Number(row.locationDataX);
    const title=String(row.incidentTitle??'').replace(/<[^>]*>/g,'').slice(0,600);
    if(!/침수|범람|통제|차단|산사태|토사|낙석|붕괴|지하차도/.test(title)) continue;
    const start=observationTime(row.startDate),end=observationTime(row.endDate);
    if(Number.isFinite(start)&&start>now) continue;
    if(Number.isFinite(end)&&end<=now) continue;
    if(/통제\s*해제|정상\s*(소통|통행)|복구\s*완료/.test(title) && !/부분\s*해제/.test(title)) continue;
    if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<32||lat>39||lng<124||lng>132){omittedCount++;continue;}
    const flood=/침수|범람/.test(title),underpass=/지하차도|지하도로/.test(title);
    items.push({id:String(row.incidentId||`utic-${lat}-${lng}`),name:String(row.roadName||title).slice(0,120),
      description:title,type:flood?'침수':underpass?'지하차도':'통제',
      lat,lng,radius:flood?150:100,severity:/통제|차단|침수|범람|붕괴|산사태/.test(title)?'blocked':'warning',
      observedAt:row.updateDate||row.startDate,expiresAt:Number.isFinite(end)?new Date(end).toISOString():undefined,
      source:'경찰청 도시교통정보센터 UTIC',geometryKind:'point',approximate:true});
  }
  return {items,totalCount:rows.length,omittedCount};
}
