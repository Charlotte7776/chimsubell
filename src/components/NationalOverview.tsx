import React,{useEffect,useMemo,useRef,useState} from 'react';
import {warningProvince} from '../control/liveAlertRegions';
import {ArrowLeft,ArrowUpRight,CloudRain,MapPin,MessageSquareWarning,RefreshCw,Siren,TriangleAlert} from 'lucide-react';
import {loadMaps} from '../services/mapLoader';
import {alertFloodTag} from '../domain/officialAlertFeed';
import {queryRegions,regionProvinces,type NationalQueryRegion} from '../domain/nationalRegions';
import {RAIN_PIN_THRESHOLD_MM,alertsByProvince,landWarnings,observationIsCurrent,priorityRainRegions,provinceShortName,seaWarningCount,topRainDistricts,type LiveWarning,type NationalLiveOverview,type NationalObservation} from '../domain/nationalOverview';

export type NationalLiveState={data:NationalLiveOverview|null;failed:boolean;loading:boolean};
const provincePoints=regionProvinces.map(province=>queryRegions.find(r=>r.province===province&&!r.district&&!r.town)!).filter(Boolean);
// Pixel label offsets avoid collisions in the capital/central metropolitan area.
const labelOffsets:Record<string,[number,number]>={서울:[22,-42],인천:[-48,-5],경기:[32,10],세종:[-25,-35],대전:[15,16],충북:[35,-22],충남:[-35,5],대구:[-20,0],울산:[32,-3],부산:[24,21],경남:[-28,-6]};
const timeLabel=(iso?:string)=>{const t=Date.parse(iso??'');if(!Number.isFinite(t))return '시각 미확인';const d=new Date(t+9*3600_000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
// 11-01: 전국 지도를 채우는 시·군·구 강수 점. 색은 강수 단계(0·3·10·30 mm). 지점 대표값이며 지역 전체 강수가 아님.
export const rainDotBand=(mm:number|null)=>mm===null?'none':mm<=0?'dry':mm<3?'light':mm<10?'moderate':mm<30?'strong':'severe';
function NationalMap({province,rows,dots=[],synthetic,caseLabel,onProvince,onOpen,autoCaption}:{province:string;rows:NationalObservation[];dots?:NationalObservation[];synthetic:boolean;caseLabel?:string;onProvince:(p:string)=>void;onOpen:(r:NationalObservation)=>void;autoCaption?:string}){
 const host=useRef<HTMLDivElement>(null),mapRef=useRef<any>(null),mapsRef=useRef<any>(null);
 const fitRef=useRef(()=>{}),actions=useRef({onProvince,onOpen});actions.current={onProvince,onOpen};
 const [ready,setReady]=useState(false),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;let observer:ResizeObserver|undefined;setError(false);setReady(false);
  loadMaps().then(maps=>{if(!active||!host.current)return;mapsRef.current=maps;
   mapRef.current=new maps.Map(host.current,{center:new maps.LatLng(36.1,127.8),level:13});
   mapRef.current.addControl(new maps.ZoomControl(),maps.ControlPosition.RIGHT);
   observer=new ResizeObserver(()=>{mapRef.current?.relayout();fitRef.current();});observer.observe(host.current);setReady(true);
  }).catch(()=>{if(active)setError(true);});
  return()=>{active=false;observer?.disconnect();mapRef.current=null;};
 },[attempt]);
 useEffect(()=>{if(!ready||!mapRef.current)return;const maps=mapsRef.current,map=mapRef.current;
  const fit=()=>{const bounds=new maps.LatLngBounds();
   if(!province){bounds.extend(new maps.LatLng(33.15,125.4));bounds.extend(new maps.LatLng(38.55,130.7));}
   else{const points=queryRegions.filter(r=>r.province===province&&!r.town);points.forEach(p=>bounds.extend(new maps.LatLng(p.lat,p.lng)));}
   map.setBounds(bounds,15,25,15,25);
   // At the country scale Kakao's discrete bounds fit leaves a large offshore
   // margin. A tall desktop canvas can show the mainland and Jeju at level 13.
   if(!province&&host.current&&host.current.clientHeight>=660){map.setLevel(13);map.setCenter(new maps.LatLng(35.9,127.8));}
  };fitRef.current=fit;fit();
 },[ready,province]);
 useEffect(()=>{if(!ready||!mapRef.current)return;const maps=mapsRef.current,map=mapRef.current;
  const overlays:any[]=[];
  dots.filter(d=>!province||d.region.province===province).forEach(d=>{const dot=document.createElement('button');dot.type='button';dot.className=`national-rain-dot band-${rainDotBand(d.rain)}`;dot.title=`${d.region.district||d.region.name} ${d.rain} mm${d.synthetic?' · 시연':''}`;dot.setAttribute('aria-label',dot.title+' 상세 보기');dot.onclick=()=>actions.current.onOpen(d);overlays.push(new maps.CustomOverlay({map,position:new maps.LatLng(d.region.lat,d.region.lng),content:dot,yAnchor:.5,xAnchor:.5,zIndex:1}));});
  // 전국 보기에서 강수 점이 많으면 시·도 이름표는 점을 가리므로 숨긴다(시·도 선택은 지도 아래 버튼).
  provincePoints.filter(p=>province?p.province===province:(host.current?.clientHeight??0)>=450&&dots.length<=30).forEach(p=>{
   const name=provinceShortName(p.province),offset=province?undefined:labelOffsets[name],hasRain=rows.some(r=>r.region.province===p.province);
   const outer=document.createElement('div'),button=document.createElement('button');button.type='button';button.className=`national-province-pin ${hasRain?'has-rain':''}`;
   button.textContent=name;button.title=`${p.province}만 보기`;button.setAttribute('aria-label',`${p.province}만 보기`);button.setAttribute('aria-pressed',String(p.province===province));button.onclick=()=>actions.current.onProvince(p.province);
   if(offset)outer.style.transform=`translate(${offset[0]}px,${offset[1]}px)`;outer.append(button);
   const overlay=new maps.CustomOverlay({map,position:new maps.LatLng(p.lat,p.lng),content:outer,yAnchor:.5,zIndex:2});overlays.push(overlay);
  });
  // 전국 보기에서는 30 mm 이상만, 시도 보기에서는 10 mm 이상도 표식한다(겹침 방지).
  rows.filter(row=>province||(row.rain??0)>=30||row.synthetic).forEach(row=>{const severe=(row.rain??0)>=30||row.synthetic;const button=document.createElement('button');button.type='button';button.className=`national-rain-pin ${severe?'severe':'moderate'}`;button.title=`${row.region.district||provinceShortName(row.region.province)} 상세 보기${synthetic?(caseLabel?' · 실제 사례':' · 합성 시연'):''}`;
   button.textContent=`${row.region.district||provinceShortName(row.region.province)} ${row.rain} mm${synthetic?(caseLabel?' · 실제 사례':' · 시연'):''}`;button.onclick=()=>actions.current.onOpen(row);
   if(!province&&row.region.district==='거제시')button.style.transform='translateX(-50px)';
   if(!province&&row.region.district==='동래구')button.style.transform='translateX(55px)';
   overlays.push(new maps.CustomOverlay({map,position:new maps.LatLng(row.region.lat,row.region.lng),content:button,yAnchor:-.35,zIndex:severe?6:5}));
  });return()=>overlays.forEach(o=>o.setMap(null));
 },[ready,province,rows,dots,synthetic,caseLabel]);
 return <div className="national-map-wrap"><div className="national-map-canvas" ref={host} role="region" aria-label="대한민국 지도 · 시도 이름을 선택하면 해당 지역만 표시"/>{!ready&&<div className="national-map-state" role="status">{error?<><strong>지도를 불러오지 못했습니다.</strong><p>아래 시도 버튼과 지역 목록은 계속 사용할 수 있습니다.</p><button onClick={()=>setAttempt(v=>v+1)}>지도 다시 연결</button></>:<><RefreshCw className="animate-spin"/><span>전국 지도를 불러오는 중</span></>}</div>}<span className="national-map-caption">{synthetic?(caseLabel?`실제 사례 · ${caseLabel}`:'합성 시연 · 실제 강수 아님'):autoCaption??'조회한 지점만 표시'}<small>점=시·군·구 대표 지점 · 지역 전체 강수·침수 범위 아님</small></span></div>;
}
// 11-24 사용자 요청: 발효 중 특보를 시·도별로(탭 + 묶음 머리글). 호우 특보가 있는 시·도는 탭에 표시.
const PROVINCE_TAB_ORDER=['서울','인천','경기','서울·인천·경기','강원','충북','충남','대전','세종','충남·대전·세종','전북','전남·광주','경북','대구','경북·대구','경남','부산','울산','경남·부산·울산','제주','기타'];
function WarningsByProvince({land}:{land:LiveWarning[]}){
 const [pick,setPick]=useState('');
 const groups=useMemo(()=>{const m=new Map<string,LiveWarning[]>();for(const w of land){const p=warningProvince(w);m.set(p,[...(m.get(p)??[]),w]);}const at=(p:string)=>{const i=PROVINCE_TAB_ORDER.indexOf(p);return i<0?999:i;};return [...m.entries()].sort((a,b)=>at(a[0])-at(b[0])||a[0].localeCompare(b[0],'ko'));},[land]);
 const shown=pick?groups.filter(([p])=>p===pick):groups;
 return <div className="national-warning-groups">
  <div className="national-warning-tabs" role="group" aria-label="시·도별 특보 보기"><button aria-pressed={!pick} onClick={()=>setPick('')}>전체 {land.length}</button>{groups.map(([p,ws])=><button key={p} aria-pressed={pick===p} data-rain={ws.some(w=>w.kind.includes('호우'))||undefined} onClick={()=>setPick(p)}>{p} {ws.length}</button>)}</div>
  <div className="national-warning-scroll">{shown.map(([p,ws])=><section key={p}><h4>{p} <small>{ws.length}건</small></h4><ul className="national-warning-list">{ws.map((w,i)=><li key={w.regionName+w.issuedAt+w.kind+i} data-kind={w.kind.includes('호우')?'rain':'other'}><strong>{w.kind} {w.level}</strong><span>{w.regionName}</span><small>{w.command} {timeLabel(w.issuedAt)} · 발효 {timeLabel(w.effectiveAt)}{w.endNote?` · 해제예고 ${w.endNote}`:''}</small></li>)}</ul></section>)}</div>
 </div>;
}
function LivePanels({live,now,onQuery}:{live:NationalLiveState;now:number;onQuery:(region:NationalQueryRegion)=>void}){
 const data=live.data;const top=data?topRainDistricts(data.rain.districts,now):[];const land=data?landWarnings(data.warnings.items):[];const sea=data?seaWarningCount(data.warnings.items):0;
 const alerts=data?.alerts.items.slice().sort((a,b)=>Date.parse(b.issuedAt)-Date.parse(a.issuedAt))??[];const byProvince=alertsByProvince(alerts);
 const stateClass=(s?:string)=>s==='received'?'received':s==='stale'?'stale':'error';
 return <div className="national-live-grid" aria-label="전국 자동 수집 현황">
  <section className="desk-card national-live-card"><header><span className="national-kicker">RAINFALL · AWS</span><h3><CloudRain size={18}/>60분 강수 상위 지역 <small className={`national-live-state ${stateClass(data?.rain.state)}`}>{!data?(live.failed?'수신 실패':'수신 중'):data.rain.state==='received'?'정상 수신':data.rain.state==='stale'?'오래됨':'수신 실패'}</small></h3><p>{data?.rain.observedAt?`관측 ${timeLabel(data.rain.observedAt)} KST · ${data.rain.stationCount}지점 중 지역 연결 ${data.rain.matchedStations}`:data?.rain.message??'기상청 AWS 전 지점 정시 통계를 받는 중입니다.'}</p></header>
   {top.length?<ol className="national-top-rain">{top.map(d=>{const rain=d.rain60??d.rainHr1??0;const region=queryRegions.find(r=>r.code===d.code);return <li key={d.code} data-severity={rain>=30?'severe':rain>=RAIN_PIN_THRESHOLD_MM?'moderate':'light'} data-band={rain>=30?'severe':rain>=10?'strong':rain>=3?'moderate':'light'}><button onClick={()=>region&&onQuery(region)}><span>{provinceShortName(d.province)} <strong>{d.district}</strong><small>{d.stations}지점</small></span><b>{rain} <em>mm</em></b></button></li>;})}</ol>
   :<p className="national-live-empty">{data?data.rain.districts.length?'최근 정시 통계에서 강수가 기록된 시·군·구가 없습니다. 비가 없다는 뜻이 아닙니다.':data.rain.message:'...'}</p>}
   {data&&data.rain.state!=='received'&&<p className="national-live-note">{data.rain.message}</p>}
  </section>
  <section className="desk-card national-live-card"><header><span className="national-kicker">KMA WARNINGS</span><h3><Siren size={18}/>발효 중 특보 <small className={`national-live-state ${stateClass(data?.warnings.state)}`}>{!data?(live.failed?'수신 실패':'수신 중'):data.warnings.state==='received'?'정상 수신':data.warnings.state==='stale'?'오래됨':'수신 실패'}</small></h3><p>{data?.warnings.fetchedAt?`수신 ${timeLabel(data.warnings.fetchedAt)} KST · 육상 ${land.length}건 · 해상 ${sea}건`:data?.warnings.message??'기상청 특보 현황을 받는 중입니다.'}</p></header>
   {land.length?<WarningsByProvince land={land}/>
   :<p className="national-live-empty">{data?.warnings.state==='received'?`육상 특보 없음${sea?` · 해상 ${sea}건은 지도 범위 밖`:''}. 특보가 없어도 국지성 호우는 생길 수 있습니다.`:data?.warnings.message??'...'}</p>}
  </section>
  <section className="desk-card national-live-card"><header><span className="national-kicker">EMERGENCY SMS</span><h3><MessageSquareWarning size={18}/>전국 재난문자 24시간 <small className={`national-live-state ${stateClass(data?.alerts.state)}`}>{!data?(live.failed?'수신 실패':'수신 중'):data.alerts.state==='received'?'정상 수신':data.alerts.state==='partial'?'일부':data.alerts.state==='stale'?'오래됨':'수신 실패'}</small></h3><p>{data?.alerts.fetchedAt?`수신 ${timeLabel(data.alerts.fetchedAt)} KST · ${alerts.length}건${byProvince.length?' · '+byProvince.slice(0,4).map(([p,n])=>`${provinceShortName(p)} ${n}`).join(' · '):''}`:data?.alerts.message??'행정안전부 전국 재난문자를 받는 중입니다.'}</p></header>
   {alerts.length?<ul className="national-alert-list">{alerts.slice(0,6).map(a=><li key={a.id}><small>{timeLabel(a.issuedAt)} · {a.step||a.kind} · {a.regions.slice(0,2).join(', ')}{a.regions.length>2?' 외':''}</small><span>{a.text.length>120?a.text.slice(0,120)+'…':a.text}</span></li>)}</ul>
   :<p className="national-live-empty">{data?.alerts.state==='received'?'최근 24시간 전국 재난문자가 없습니다. 안전을 뜻하지 않습니다.':data?.alerts.message??'...'}</p>}
  </section>
 </div>;
}
// 11-24 개선안 3: 비가 적은 날에도 전국을 실제로 모으고 있다는 것이 보이게 지도 위에 숫자 띠. 받지 못한 자료는 0이 아니라 '미확인'.
export function nationalSummary(data:NationalLiveOverview,current:NationalObservation[]){
 const rainOk=data.rain.state==='received',warnOk=data.warnings.state==='received',alertOk=data.alerts.state==='received'||data.alerts.state==='partial';
 const rains=current.map(r=>r.rain??0),land=landWarnings(data.warnings.items);
 const kinds=[...new Set(land.map(w=>w.kind))];
 const rainWarn=land.filter(w=>/호우|태풍/.test(w.kind)).length;
 const floodSms=data.alerts.items.filter(a=>alertFloodTag({kind:a.kind??'',text:a.text??'',aiFlood:a.aiFlood})==='flood').length;
 return [
  {id:'obs',label:'유효 관측',value:rainOk?String(current.length):'미확인',unit:rainOk?'시·군·구':'',zero:false},
  {id:'rainy',label:'비 관측',value:rainOk?String(rains.filter(v=>v>0).length):'미확인',unit:rainOk?'곳':'',zero:rainOk&&!rains.some(v=>v>0)},
  {id:'heavy',label:'60분 30mm 이상',value:rainOk?String(rains.filter(v=>v>=30).length):'미확인',unit:rainOk?'곳':'',zero:rainOk&&!rains.some(v=>v>=30)},
  {id:'max',label:'최대 60분 강수',value:rainOk?String(rains.length?Math.max(...rains):0):'미확인',unit:rainOk?'mm':'',zero:rainOk&&!rains.some(v=>v>0)},
  // 11-24 점검: 강풍·건조 특보, 침수 무관 재난문자까지 큰 숫자로 셌다 → 큰 숫자는 호우·태풍 특보 / 침수 관련 문자, 전체는 작은 글씨.
  {id:'warn',label:'호우·태풍 특보(육상)',value:warnOk?String(rainWarn):'미확인',unit:warnOk?`건 · 전체 특보 ${land.length}건${kinds.length?`(${kinds.slice(0,2).join('·')}${kinds.length>2?' 외':''})`:''}`:'',zero:warnOk&&!rainWarn},
  {id:'sms',label:'침수 관련 재난문자 24시간',value:alertOk?String(floodSms):'미확인',unit:alertOk?`건 · 전체 ${data.alerts.items.length}건`:'',zero:alertOk&&!floodSms},
 ];
}
// 11-24 사용자 요청: 가상 상황도 실데이터와 같은 화면 틀. 숫자는 시연 표본만으로 세고, 단위에 '시연'을 붙인다.
export function syntheticSummary(rows:NationalObservation[],caseInfo?:CaseInfo){
 const rains=rows.map(r=>r.rain??0),adv=rows.filter(r=>r.scenarioAdvisory).length;
 // 11-29 실제 사례 재현(2026년 8월 거제)이면 '가상' 대신 '실제 사례'와 당시 특보·문자 수.
 if(caseInfo)return [
  {id:'obs',label:'사례 지역',value:String(rows.length),unit:'곳 · 실제 사례',zero:false},
  {id:'rainy',label:'비 관측',value:String(rains.filter(v=>v>0).length),unit:'곳 · ASOS',zero:!rains.some(v=>v>0)},
  {id:'heavy',label:'60분 30mm 이상',value:String(rains.filter(v=>v>=30).length),unit:'곳',zero:!rains.some(v=>v>=30)},
  {id:'max',label:'최대 1시간 강수',value:String(rains.length?Math.max(...rains):0),unit:'mm · 당시 관측',zero:!rains.some(v=>v>0)},
  {id:'warn',label:'발효 특보(육상)',value:'1',unit:`건 · ${caseInfo.warning}`,zero:false},
  {id:'sms',label:'침수 재난문자 24시간',value:String(caseInfo.sms),unit:'건 · 당시 문자',zero:!caseInfo.sms},
 ];
 return [
  {id:'obs',label:'시연 지역',value:String(rows.length),unit:'곳 · 가상',zero:false},
  {id:'rainy',label:'비 관측',value:String(rains.filter(v=>v>0).length),unit:'곳 · 가상',zero:!rains.some(v=>v>0)},
  {id:'heavy',label:'60분 30mm 이상',value:String(rains.filter(v=>v>=30).length),unit:'곳 · 가상',zero:!rains.some(v=>v>=30)},
  {id:'max',label:'최대 60분 강수',value:String(rains.length?Math.max(...rains):0),unit:'mm · 가상',zero:!rains.some(v=>v>0)},
  {id:'warn',label:'발효 특보(육상)',value:String(adv),unit:adv?'건 · 가상 호우주의보':'건 · 가상',zero:!adv},
  {id:'sms',label:'재난문자 24시간',value:'훈련',unit:'실제 발송 아님',zero:true},
 ];
}
export type CaseInfo={label:string;warning:string;sms:number};
function SyntheticSummaryBand({rows,caseInfo}:{rows:NationalObservation[];caseInfo?:CaseInfo}){
 return <section className="national-summary-band" data-synthetic="true" aria-label={caseInfo?'전국 요약 · 실제 사례':'전국 요약 · 시연'}>{syntheticSummary(rows,caseInfo).map(s=><div key={s.id} data-zero={s.zero}><span>{s.label}</span><strong>{s.value}<small>{s.unit}</small></strong></div>)}</section>;
}
function NationalSummaryBand({data,current}:{data:NationalLiveOverview;current:NationalObservation[]}){
 return <section className="national-summary-band" aria-label="전국 요약">{nationalSummary(data,current).map(s=><div key={s.id} data-zero={s.zero} data-unknown={s.value==='미확인'}><span>{s.label}</span><strong>{s.value}<small>{s.unit}</small></strong></div>)}</section>;
}
export function NationalOverview({rows,synthetic,province,onProvince,onOpen,onQuery,live,caseInfo}:{rows:NationalObservation[];synthetic:boolean;province:string;onProvince:(p:string)=>void;onOpen:(row:NationalObservation)=>void;onQuery:(region:NationalQueryRegion)=>void;live?:NationalLiveState;caseInfo?:CaseInfo}){
 const [now,setNow]=useState(Date.now),[district,setDistrict]=useState('');
 useEffect(()=>{const update=()=>setNow(Date.now()),timer=window.setInterval(update,30_000);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{clearInterval(timer);window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
 useEffect(()=>setDistrict(''),[province]);
 const offline=!navigator.onLine,priority=priorityRainRegions(rows,{province,now,synthetic,offline});
 const current=rows.filter(r=>(!province||r.region.province===province)&&observationIsCurrent(r,now,synthetic,offline));
 const pins=current.filter(r=>(r.rain??0)>=RAIN_PIN_THRESHOLD_MM||r.score!==null);
 const districts=queryRegions.filter(r=>r.province===province&&!r.town&&r.district);
 const selected=districts.find(r=>r.code===district);
 const liveRain=live?.data?.rain;const liveOk=liveRain?.state==='received';
 // 11-30 Codex UI 상의: 자료를 받기 전·못 받았을 때 '우선 확인 지역 0'은 '확인 결과 0곳'으로 읽힌다 → 수신 상태를 먼저 보여 준다.
 const livePending=!synthetic&&!!live&&!live.data&&!live.failed;
 const liveUnknown=!synthetic&&!livePending&&!liveOk&&!current.length;
 const priorityCount=livePending?'확인 중':liveUnknown?'미확인':String(priority.length);
 const statusText=synthetic?(caseInfo?caseInfo.label:`가상 ${rows.length}개 지역`):!live?'전국 일괄 수집 미연결 · 이 화면에서 조회한 지역만 집계합니다.':live.data?(liveOk?`기상청 AWS ${liveRain!.stationCount}지점 · 관측 ${timeLabel(liveRain!.observedAt)} · 10분 갱신`:`수집 ${liveRain?.state==='stale'?'오래됨':'실패'}`):live.failed?'수집 응답 없음':'수집 중…';
 return <section className="national-overview" aria-label="전국 강수 상황">
  <div className="national-status-line"><span><i className={synthetic?'demo':live?.data?(liveOk?'live':'warn'):'unknown'}/>{synthetic?(caseInfo?'실제 사례 재현':'합성 시연 화면'):live?.data?'전국 상시 수집':'조회된 지역 기준'}</span><p>{statusText}</p><strong>표시 범위 내 {synthetic?(caseInfo?'실제 사례':'시연'):'유효 관측'} {current.length}곳{!synthetic&&live?.data?` · 강수 ${current.filter(r=>(r.rain??0)>0).length}곳`:''}</strong></div>
  {!synthetic&&live?.data&&<NationalSummaryBand data={live.data} current={current}/>}
  {synthetic&&<SyntheticSummaryBand rows={current} caseInfo={caseInfo}/>}
  <div className="national-layout">
   <section className="desk-card national-map-card"><header className="national-card-heading"><div><span className="national-kicker">RAINFALL MONITOR</span><h2>{province||'대한민국'} <small>강수 지도</small></h2></div>{province?<button onClick={()=>onProvince('')} className="secondary-button"><ArrowLeft size={15}/>전국 보기</button>:<span className="national-map-hint">시도 이름을 눌러 좁혀보세요</span>}</header>
    {/* 11-24 사용자 요청: 특보·주의가 없어도 시·도 → 시·군·구를 골라 바로 그 지역 상황판을 연다. */}
    {/* 11-30 Codex UI 상의: 1366×768에서 지도 아래 줄이 잘려 안 보였다 → 지도 카드 제목 바로 아래로 올림. */}
    <div className="national-quick-pick national-quick-pick-top"><span className="national-quick-title"><MapPin size={16}/>시·군·구 상세 조회</span>
     <select aria-label="시·도 선택" value={province} onChange={e=>onProvince(e.target.value)}><option value="">시·도 선택</option>{regionProvinces.map(p=><option key={p} value={p}>{p}</option>)}</select>
     <select id="national-district" aria-label="시·군·구 선택" value={district} disabled={!province} onChange={e=>{setDistrict(e.target.value);const r=districts.find(d=>d.code===e.target.value);if(r)onQuery(r);}}><option value="">{province?'시·군·구 선택':'시·도를 먼저 고르세요'}</option>{districts.slice().sort((a,b)=>a.district.localeCompare(b.district,'ko')).map(r=><option key={r.code} value={r.code}>{r.district}</option>)}</select>
     <small>{synthetic?(caseInfo?'실제 사례가 있는 지역(거제)만 상세를 표시합니다. ':'시연 표본이 있는 지역만 상세를 표시합니다. '):''}고르면 바로 그 지역 상황판이 열립니다 · 대표 지점 기준</small></div>
    <NationalMap province={province} rows={synthetic?priority:pins} dots={current} synthetic={synthetic} caseLabel={caseInfo?.label} onProvince={onProvince} onOpen={onOpen} autoCaption={liveOk?`전국 자동 수집 · ${current.length}개 시·군·구`:undefined}/>
    <div className="national-provinces" role="group" aria-label="시도별 지도 필터"><button aria-pressed={!province} onClick={()=>onProvince('')}>전국</button>{regionProvinces.map(p=><button key={p} aria-pressed={province===p} onClick={()=>onProvince(p)}>{provinceShortName(p)}</button>)}</div>
    <div className="national-legend national-rain-scale" aria-label="60분 강수 범례"><span><i className="band-dry"/>0</span><span><i className="band-light"/>~3</span><span><i className="band-moderate"/>3~10</span><span><i className="band-strong"/>10~30</span><span><i className="band-severe"/>30 mm 이상{synthetic&&rows.some(r=>r.scenarioAdvisory)?(caseInfo?' · 호우주의보(실제)':' · 가상 호우주의보'):''}</span><small>60분 강수(지점) · 공식 특보 기준 아님</small></div>
   </section>
   <section className="national-priority" aria-label="강한 비 우선 확인 지역" data-zero={priority.length===0}><header><div><span className="national-kicker">PRIORITY REGIONS</span><h2>우선 확인 지역 <b data-unknown={livePending||liveUnknown||undefined}>{priorityCount}</b></h2><p>{province||'전국'} · 위험 단계 → 보조지수 → 강수량 순</p></div><TriangleAlert size={23}/></header>
    <div className="national-risk-list">{priority.map(row=><button className="national-risk-card" data-level={row.level} key={row.region.code} onClick={()=>onOpen(row)}><span className="national-risk-top">{provinceShortName(row.region.province)}<small>{row.synthetic?(caseInfo?(row.scenarioAdvisory?'호우주의보 · 실제 사례':'실제 사례'):row.scenarioAdvisory?'가상 호우주의보':'합성 시연'):row.score!==null?'지역 조회':'전국 수집'}</small></span><strong>{row.region.district||provinceShortName(row.region.province)} <em>{row.level==='판단 보류'||!row.level?'강수 확인 필요':row.level}</em></strong><span className="national-risk-reading"><span><CloudRain size={20}/><b>{row.rain}</b> mm</span><span>보조지수 <b>{row.score??'—'}</b>/100</span></span><span className="national-risk-action">지역 상황 자세히 보기 <ArrowUpRight size={18}/></span></button>)}</div>
    {!priority.length&&<div className="national-empty"><CloudRain size={32}/><strong>{synthetic?'이 지역에는 시연 표본이 없습니다.':livePending?'강수 자료 확인 중':liveUnknown?'최신 관측 미확인':`조회 범위에서 60분 강수 30mm 이상 0곳`}</strong><p>{offline&&!synthetic?'오프라인 · 최신 강수 미확인':livePending?'최신 관측 수신 대기 · 비가 없다는 뜻이 아님':liveOk?'60분 30 mm 이상 시·군·구 없음 · 국지성 호우는 미확인':current.length?'기준에 해당하는 관측 없음':'최신 관측 미확보 · 비가 없다는 뜻이 아님'}</p></div>}
    <details className="national-coverage"><summary><MapPin size={16}/>확인 범위 · 공식 경보 아님</summary><p>{synthetic?'시연하지 않은 지역은 미확인으로 남깁니다.':live?.data?'기상청 AWS 정시 통계(시·군·구 안 지점 최대 60분 강수)를 10분마다 받습니다. 75분 이내 자료만 표시하며 지점이 없는 시·군·구는 미확인입니다.':'관측 75분 이내 지점만 표시합니다. 미수신·오래된 자료는 우선 목록에서 제외합니다.'}</p><p>색과 점수는 조회 지점의 보조 판단입니다. 공식 경보·지역 전체 침수 판정이 아닙니다.</p></details>
   </section>
  </div>
  {!synthetic&&live&&<LivePanels live={live} now={now} onQuery={onQuery}/>}
 </section>;
}
