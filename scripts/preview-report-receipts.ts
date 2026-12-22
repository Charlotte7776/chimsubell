import express from 'express';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {OperationsStore} from '../src/server/operationsStore';
import {createOperationsRouter} from '../src/server/operationsRouter';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const built=await build({entryPoints:[resolve(root,'tests/fixtures/receipt-preview/entry.tsx')],bundle:true,write:false,outfile:'receipt-preview.js',format:'esm',
  plugins:[{name:'isolated-context',setup(builder){builder.onResolve({filter:/AppContext$/},()=>({path:resolve(root,'tests/fixtures/receipt-preview/context.ts')}));}}]});
const assets=new Map(built.outputFiles.map(file=>[basename(file.path),file.contents]));
const directory=await mkdtemp(join(tmpdir(),'rainpath-receipt-browser-'));let clockOffset=0,loseResponse=false,ambiguous503=false,submissionRequests=0;
const store=new OperationsStore(join(directory,'synthetic-operations.json'),()=>Date.now()+clockOffset),app=express();
app.use(express.json({limit:'100kb'}));
app.get('/',(_req,res)=>res.type('html').send(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RainPath 제보 격리시험</title><link rel="stylesheet" href="/receipt-preview.css"><style>*{box-sizing:border-box}body{margin:0;background:#eef2f6;color:#18344e;font:16px/1.6 'Malgun Gothic',sans-serif}#root{max-width:440px;margin:auto;background:white}.fixture-banner{background:#fff0c7;border-bottom:2px solid #c58b16;padding:14px}.fixture-banner p{margin:4px 0;font-size:13px}.fixture-banner button{font-size:12px;padding:8px}.mobile-heading{padding:18px}.mobile-heading h1{font-size:24px;margin:0}.workspace-card{padding:18px;border:1px solid #d8e1eb;border-radius:12px}.workspace-card h2{font-size:20px;margin:0 0 12px}.workspace-card p{margin:8px 0}.inline-warning{padding:12px;background:#fff5df;border-radius:8px}.inline-warning svg{vertical-align:middle}button{cursor:pointer;border:1px solid #cbd8e3;border-radius:9px;background:white;color:#18344e;font:inherit;min-height:44px;padding:10px}button:disabled{opacity:.55}.primary-button{background:#175fd0;color:white;display:flex;align-items:center;justify-content:center;gap:8px}.receipt-card small{display:block;margin-top:12px;line-height:1.7;color:#526a7f}</style><div id="root"></div><script type="module" src="/receipt-preview.js"></script></html>`));
for(const [name,bytes] of assets)app.get('/'+name,(_req,res)=>res.type(name.endsWith('.css')?'css':'js').send(Buffer.from(bytes)));
app.use('/api/reports',(req,res,next)=>{
  if(req.method==='POST'&&['/','/v1'].includes(req.path)){
    submissionRequests++;
    if(loseResponse){loseResponse=false;const original=res.json.bind(res);res.json=((body:any)=>{if(res.statusCode<300){res.socket?.destroy();return res;}return original(body);}) as any;}
    else if(ambiguous503){ambiguous503=false;const original=res.json.bind(res);res.json=((body:any)=>res.statusCode<300?original.call(res.status(503),{ok:false,code:'synthetic_response_loss',message:'격리 시험: 접수 처리 후 응답 전달에 실패했습니다. 접수 상태를 조회해 주세요.'}):original(body)) as any;}
  }next();
});
app.post('/__fixture/action',async(req,res)=>{
  if(req.body.action==='lose-response')loseResponse=true;
  else if(req.body.action==='ambiguous-503')ambiguous503=true;
  else if(req.body.action==='approve'){
    const latest=(await store.operatorSnapshot()).reports.at(-1);
    if(latest)await store.review(latest.id,{state:'approved',summary:'격리 합성 시험 위험 지점',source:'브라우저 격리시험 근거'});
  }else if(req.body.action==='expire')clockOffset+=2*3600000;
  else return res.status(400).json({ok:false});
  res.json({ok:true});
});
app.get('/__fixture/state',async(_req,res)=>{
  const snapshot=await store.operatorSnapshot();res.json({synthetic:true,productionConnected:false,upstreamCalls:0,records:snapshot.reports.length,submissionRequests,states:snapshot.reports.map(r=>r.state)});
});
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const origin=`http://127.0.0.1:${(server.address() as any).port}`;
app.use('/api',createOperationsRouter(store,{publicOrigin:origin,operatorToken:randomBytes(32).toString('hex')}));
app.post('/__fixture/finish',async(_req,res)=>{res.json({ok:true});server.closeAllConnections();server.close();await rm(directory,{recursive:true,force:true});});
console.log(JSON.stringify({origin,synthetic:true,productionConnected:false,upstreamCalls:0}));
