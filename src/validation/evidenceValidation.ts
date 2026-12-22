import {validateGeometry} from './geometry';
import {exactTime,type Evidence} from './schema';

/** Shared by raw-file normalization and normalized-JSON evaluation. Never repair truth silently. */
export function assertEvidence(r:Evidence){
  if(!r||!['flood','dry','closure','road','observation'].includes(r.kind))throw new Error('지원하지 않는 자료 종류');
  for(const key of ['id','eventId','areaId','region','source','license'] as const){
    const value=r[key];
    if(typeof value!=='string'||!value.trim()||value!==value.trim())throw new Error('자료 메타데이터의 문자열·공백을 확인하세요: '+key);
  }
  if(typeof r.synthetic!=='boolean'||typeof r.verified!=='boolean')throw new Error('검증/합성 표시의 참·거짓이 필요합니다.');
  validateGeometry(r.geometry);
  if(['flood','dry'].includes(r.kind)&&!['Polygon','MultiPolygon'].includes(r.geometry.type))throw new Error('침수·비침수 정답은 면 도형이어야 합니다.');
  if(r.kind==='closure'&&!['LineString','MultiLineString','Polygon','MultiPolygon'].includes(r.geometry.type))throw new Error('통제 구간은 선 또는 면 도형이어야 합니다.');
  if(!['exact','date','unknown'].includes(r.timePrecision))throw new Error('시각 정밀도 누락');
  const start=exactTime(r.startAt),end=exactTime(r.endAt),available=exactTime(r.availableAt),valid=exactTime(r.validAt);
  if(r.timePrecision==='exact'&&!start)throw new Error('정확 시각 누락');
  if(r.timePrecision!=='exact'&&(start||end))throw new Error('날짜·미확인 자료의 정확 시각을 임의 생성하지 마세요. 원래 시각은 sourceTime에 보관하세요.');
  if(start&&end&&Date.parse(end)<=Date.parse(start))throw new Error('역전된 시간 구간');
  if(r.depthM!=null&&(!Number.isFinite(r.depthM)||r.depthM<0||r.depthM>30))throw new Error('침수심 m 단위를 확인하세요.');
  if(r.kind==='observation'){
    if(!['rain1h','forecast1h','trafficCoverage'].includes(r.metric!)||(r.value!==null&&(!Number.isFinite(r.value)||r.value!<0||r.value!>1000)))throw new Error('관측값 또는 단위 정의가 잘못됐습니다.');
    if(r.geometry.type!=='Point'||(available&&start&&Date.parse(available)<Date.parse(start)))throw new Error('관측 위치 또는 수신시각 오류');
    if(r.metric==='trafficCoverage'&&r.value!==null&&r.value!==1)throw new Error('통제목록 수신 확인은 1 또는 null입니다.');
    if(r.metric==='forecast1h'&&(!valid||(start&&Date.parse(valid)<=Date.parse(start))))throw new Error('예보는 발표 이후의 validAt이 필요합니다.');
  }
  if(r.kind==='road'&&(r.geometry.type!=='LineString'||!r.from?.trim()||!r.to?.trim()||r.from!==r.from.trim()||r.to!==r.to.trim()||!['both','forward'].includes(r.direction!)))throw new Error('도로 도형·연결노드·방향 오류');
}
