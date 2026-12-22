// Isolated UI fixture: never import server.ts or load .env/provider clients.
import express from 'express';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {scenarioData} from '../src/domain/demo';
const app=express(), counts:Record<string,number>={};
app.use((req,res,next)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'");
  next();
});
app.get('/__fixture/state',(_req,res)=>res.json({synthetic:true,upstreamCalls:0,counts}));
app.get('/__fixture/mobile',(_req,res)=>res.type('html').send('<html lang="ko"><meta charset="utf-8"><title>RainPath 360px 격리 화면 점검</title><style>body{margin:0;background:#dde4ec;font:16px sans-serif}h1{font-size:18px;text-align:center}iframe{display:block;width:360px;height:780px;border:0;margin:auto}</style><h1>합성 시험 · 360px · 운영 서버 연결 없음</h1><iframe title="시민 앱 360px" src="/"></iframe></html>'));
app.use('/api',(req,_res,next)=>{counts[req.path]=(counts[req.path]??0)+1;next();});
app.get('/api/status',(_req,res)=>res.json({services:{}}));
app.get('/api/config',(_req,res)=>res.status(503).json({message:'격리 시험: 지도 외부 연결 차단'}));
app.get('/api/community',(_req,res)=>res.json({revision:0,reviewEnabled:false,hazards:[],facilities:[],fetchedAt:new Date().toISOString()}));
app.get('/api/live',(req,res)=>{
  const at=new Date().toISOString(),data=scenarioData('평상시'),location={lat:Number(req.query.lat),lng:Number(req.query.lng),address:'거제시 · 합성 시험 조회 위치'};
  res.setHeader('Content-Type','text/event-stream');
  const send=(event:object)=>res.write('data: '+JSON.stringify({...event,at})+'\n\n');
  send({type:'start',location});
  const feeds={location,weather:{ok:true,observedAt:at,forecastAt:new Date(Date.now()+3600000).toISOString(),currentRainfall:0,expectedRainfall1h:0},river:{ok:false,message:'격리 시험 · 수위 미수신'},radar:{ok:false,message:'격리 시험 · 레이더 미수신'},shelters:{ok:true,fetchedAt:at,items:data.shelters,totalCount:data.shelters.length},traffic:{ok:true,fetchedAt:at,items:[],totalCount:0}};
  for(const [source,value] of Object.entries(feeds))send({type:'source',source,data:value});
  send({type:'complete'});res.end();
});
app.use('/api',(_req,res)=>res.status(503).json({message:'격리 시험에서 제공하지 않는 동작입니다.'}));
// Avoid registering a worker in this disposable fixture origin.
app.get('/sw.js',(_req,res)=>res.type('js').send(''));
const readHtml=async()=>(await readFile(resolve('dist/index.html'),'utf8')).replace(/<link[^>]*https:\/\/cdn[^>]*>/g,'').replace('<body>','<body><div style="background:#fff2cc;color:#694e0a;text-align:center;padding:8px;font-size:13px">합성 UI 시험 · 실제 관측이 아님 · 외부 API 연결 없음</div>');
app.use(express.static(resolve('dist'),{index:false}));
app.get('*',async(req,res)=>{const html=await readHtml();res.type('html').send(req.path==='/'?html.replace(/<div style="background:#fff2cc[^>]*>[^<]*<\/div>/,''):html);});
const server=app.listen(Number(process.argv[2]??0),'127.0.0.1');await once(server,'listening');
console.log(JSON.stringify({origin:`http://127.0.0.1:${(server.address() as any).port}`,synthetic:true,upstreamCalls:0}));
