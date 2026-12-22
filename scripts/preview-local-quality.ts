// Loopback-only synthetic harness. Never load server.ts, dotenv or provider clients.
import express from 'express';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {Script} from 'node:vm';
import {scenarioData} from '../src/domain/demo';
import {OperationsStore} from '../src/server/operationsStore';
import {createOperationsRouter} from '../src/server/operationsRouter';

const app=express(),counts:Record<string,number>={};
let mode='normal',operatorDelay=0,gpsMode='denied';
const token='synthetic-local-quality-operator-not-a-real-secret';
await mkdir(resolve('.quality-fixture'),{recursive:true});
const store=new OperationsStore(resolve('.quality-fixture/synthetic-operations.json'));
const original=await store.operatorSnapshot();
if(!original.reports.length)await store.submitOnce({type:'침수',lat:34.88,lng:128.62,description:'합성 비공개 제보 원문 · 실제 피해 아님',observedAt:new Date().toISOString(),consent:true,requestId:'abcdef0123456789abcdef0123456789',receiptToken:'12'.repeat(32)});
app.use((req,res,next)=>{res.set({'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'",'Permissions-Policy':'geolocation=(), camera=(), microphone=()','Cache-Control':'no-store'});next();});
app.use(express.json({limit:'100kb'}));
app.get('/__fixture/state',async(_req,res)=>res.json({synthetic:true,productionConnected:false,upstreamCalls:0,mode,operatorDelay,gpsMode,counts,records:(await store.operatorSnapshot()).reports.length}));
app.post('/__fixture/config',(req,res)=>{if(['normal','all-missing','weather-fail','retained-radar','expired','truncated','slow-river'].includes(req.body.mode))mode=req.body.mode;if(['denied','nan','delayed'].includes(req.body.gpsMode))gpsMode=req.body.gpsMode;operatorDelay=req.body.operatorDelay===true?4000:0;res.json({ok:true,mode,operatorDelay,gpsMode});});
app.get('/__fixture/geolocation.js',(_req,res)=>{
  const callback=gpsMode==='denied'?"error({code:1});":gpsMode==='nan'?"success({coords:{latitude:NaN,longitude:128.6}});":"setTimeout(()=>success({coords:{latitude:35.1796,longitude:129.0756}}),10000);";
  const script="Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(success,error){"+callback+"}}});";
  new Script(script);res.type('js').send(script);
});
app.get('/__fixture/panel.js',(_req,res)=>res.type('js').send(`
document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',async()=>{await fetch('/__fixture/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:button.dataset.mode,operatorDelay:button.dataset.mode==='operator-slow'})});document.getElementById('frame').src=button.dataset.mode==='operator-slow'?'/operations':'/?screen=home';}));
document.querySelectorAll('[data-width]').forEach(button=>button.addEventListener('click',()=>{document.getElementById('frame').style.width=button.dataset.width+'px';}));
document.querySelector('[data-zoom]').addEventListener('click',()=>{const frame=document.getElementById('frame');frame.contentDocument.documentElement.style.zoom=frame.contentDocument.documentElement.style.zoom==='2'?'1':'2';});
document.querySelectorAll('[data-gps]').forEach(button=>button.addEventListener('click',async()=>{await fetch('/__fixture/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({gpsMode:button.dataset.gps})});document.getElementById('frame').src='/';}));
document.querySelectorAll('[data-online]').forEach(button=>button.addEventListener('click',()=>{const w=document.getElementById('frame').contentWindow,online=button.dataset.online==='true';Object.defineProperty(w.navigator,'onLine',{configurable:true,value:online});w.dispatchEvent(new w.Event(online?'online':'offline'));}));
`));
app.get('/__fixture',(_req,res)=>res.type('html').send(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>RainPath 로컬 품질 검증</title><style>body{font:16px/1.6 'Malgun Gothic',sans-serif;margin:0;background:#e5ebf1;color:#18344e}header{padding:12px;background:#fff3ce}button,a{padding:8px;margin:3px;min-height:44px;border:1px solid #9aaec2;background:white;color:#18344e;border-radius:6px;font:inherit}iframe{display:block;width:360px;height:800px;border:1px solid #9aaec2;margin:16px auto;background:white}</style><header><strong>격리 합성 시험 · 실제 GPS/기관 API/운영 서버 연결 없음</strong><div><button data-mode="normal">정상 응답</button><button data-mode="slow-river">수위만 지연</button><button data-mode="weather-fail">강수 실패</button><button data-mode="all-missing">전체 미수신</button><button data-mode="retained-radar">레이더 이전 정상자료</button><button data-mode="expired">자료 만료</button><button data-mode="truncated">수신 중단</button><button data-mode="operator-slow">운영자 지연 응답</button></div><div><button data-width="320">320px</button><button data-width="360">360px</button><button data-width="1280">1280px</button><button data-zoom>CSS 200% 확대 전환</button><button data-online="false">합성 오프라인</button><button data-online="true">합성 온라인 복구</button><a href="/dashboard">관제웹 열기</a></div><div><button data-gps="denied">합성 GPS 권한 거부 설정</button><button data-gps="nan">합성 GPS 잘못된 좌표 설정</button><button data-gps="delayed">합성 GPS 지연 설정</button></div></header><iframe id="frame" title="RainPath 격리 화면" src="/"></iframe><script src="/__fixture/panel.js"></script></html>`));
app.use('/api',(req,_res,next)=>{counts[req.path]=(counts[req.path]??0)+1;next();});
app.get('/api/status',(_req,res)=>res.json({services:{}}));
app.get('/api/config',(_req,res)=>res.status(503).json({message:'격리 시험: 외부 지도 연결 차단'}));
app.get('/api/live',(req,res)=>{
  const selectedMode=mode,at=new Date().toISOString(),old=new Date(Date.now()-3*3600000).toISOString(),data=scenarioData('평상시');
  const location={lat:Number(req.query.lat),lng:Number(req.query.lng),address:'거제시 · 합성 시험 조회 위치 (실제 GPS 아님)'};
  res.setHeader('Content-Type','text/event-stream');
  const send=(event:object)=>{if(!res.destroyed)res.write('data: '+JSON.stringify({...event,at})+'\n\n');};
  send({type:'start',location});
  const observedAt=selectedMode==='expired'?old:at;
  const feeds:Record<string,any>={location,weather:{ok:true,observedAt,forecastAt:new Date(Date.now()+3600000).toISOString(),currentRainfall:0,expectedRainfall1h:0},shelters:{ok:true,fetchedAt:at,items:data.shelters,totalCount:data.shelters.length},traffic:{ok:true,fetchedAt:observedAt,items:[],totalCount:0},radar:{ok:false,message:'합성 시험 · 레이더 미수신'},river:{ok:false,message:'합성 시험 · 관측소 유역 미확인'}};
  if(selectedMode==='all-missing')for(const source of Object.keys(feeds))if(source!=='location')feeds[source]={ok:false,message:'합성 시험 · 전체 미수신'};
  if(selectedMode==='weather-fail')feeds.weather={ok:false,message:'합성 시험 · HTTP 504'};
  if(selectedMode==='retained-radar')feeds.radar={ok:true,connected:true,dataAvailable:true,usingLastValid:true,latestAttemptOk:false,observedAt:new Date(Date.now()-20*60000).toISOString(),receivedAt:new Date(Date.now()-10*60000).toISOString(),lastAttemptAt:at,message:'합성 시험 · 최신 갱신 실패, 이전 정상 수신정보'};
  for(const source of ['location','weather','shelters','traffic','radar'])send({type:'source',source,data:feeds[source]});
  if(selectedMode==='truncated'){res.end();return;}
  const finish=()=>{send({type:'source',source:'river',data:feeds.river});send({type:'complete'});res.end();};
  if(selectedMode==='slow-river'){const timer=setTimeout(finish,5000);res.on('close',()=>clearTimeout(timer));}else finish();
});
app.use('/api/operator',(req,_res,next)=>operatorDelay&&req.method==='GET'?setTimeout(next,operatorDelay):next());
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const origin=`http://127.0.0.1:${(server.address() as any).port}`;
app.use('/api',createOperationsRouter(store,{publicOrigin:origin,operatorToken:token}));
app.use('/api',(_req,res)=>res.status(503).json({ok:false,message:'격리 시험: 이 외부 연계 동작은 제공하지 않음'}));
app.get('/sw.js',(_req,res)=>res.type('js').send(''));
app.use(express.static(resolve('dist'),{index:false}));
app.get('*',async(_req,res)=>res.type('html').send((await readFile(resolve('dist/index.html'),'utf8')).replace(/<link[^>]*https?:\/\/[^>]*>/g,'').replace('<head>','<head><script src="/__fixture/geolocation.js"></script>')));
console.log(JSON.stringify({origin,synthetic:true,productionConnected:false,upstreamCalls:0}));
