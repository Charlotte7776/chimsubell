import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';
import {queryRegion,regionAtReference,queryRegions} from '../src/domain/nationalRegions';
import {NationalService} from '../src/server/nationalService';import {OfficialAlerts} from '../src/server/officialAlerts';
const out=path.resolve('../../../output/map-accessibility-20261023'),dist=path.resolve('dist'),counts:Record<string,number>={};
const started=Date.now();const timestamp=(age=0)=>new Date(Date.now()-age*60000).toISOString();
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const banner='<div id="isolated-fixture-banner" role="note" style="position:fixed;z-index:100000;top:0;left:0;right:0;background:#fff1cc;color:#583900;text-align:center;font:14px/30px sans-serif;height:30px;overflow:hidden;white-space:nowrap">격리 합성 시험 · 실제 자료·지도 아님</div><style>body{padding-top:30px!important}#root .app-shell{height:calc(100dvh - 30px)!important}#root .mobile-screen{height:100%!important}</style>';
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url??'/','http://127.0.0.1'),ref=new URL(req.headers.referer??url.href,'http://127.0.0.1'),mode=ref.searchParams.get('case')??'received';
 res.setHeader('Cache-Control','no-store');res.setHeader('Permissions-Policy','geolocation=(),camera=(),microphone=()');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'");
 if(url.pathname==='/__test/map-sdk.js'){res.setHeader('Content-Type','text/javascript');res.end(await fs.readFile('scripts/map-test-sdk.js'));return;}
 if(url.pathname==='/__test/stats'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({synthetic:true,counts,externalProviderRequests:0,productionAccessed:false,startedAt:new Date(started).toISOString()}));return;}
 if(url.pathname.startsWith('/api/')){
  counts[url.pathname]=(counts[url.pathname]??0)+1;res.setHeader('Content-Type','application/json');
  if(url.pathname==='/api/config'){res.end(JSON.stringify({kakaoMapKey:null}));return;}
  if(url.pathname==='/api/status'){res.end(JSON.stringify({services:{weather:false,radar:false,river:false,kakaoMap:false,kakaoMobility:false,shelter:false,traffic:false}}));return;}
  if(url.pathname==='/api/community'){res.end(JSON.stringify({revision:0,updatedAt:timestamp(),expiresAt:timestamp(-5),hazards:[],facilities:[]}));return;}
  if(url.pathname==='/api/national/region'){
   const region=queryRegion(url.searchParams.get('code'));if(!region){res.writeHead(400);res.end('{}');return;}
   if(mode==='slow'&&region.province==='서울특별시')await new Promise(r=>setTimeout(r,400));
   if(mode==='error'){res.writeHead(503);res.end('{}');return;}
   const age=mode==='stale'?180:5;
   const facilities={fetchedAt:timestamp(),totalCount:1,invalidCount:0,items:mode==='empty'?[]:[{id:'synthetic:'+region.code,name:'합성 시험시설 '+region.name,address:region.name+' 합성 기준 지점',province:region.province,district:region.district,regionCode:undefined,lat:region.lat,lng:region.lng,capacity:null}]};if(mode==='empty')facilities.totalCount=0;
   const service=new NationalService({weather:async()=>mode==='unlinked'?{ok:false,message:'합성 미연계'}:{ok:true,source:'합성 기상',observedAt:timestamp(age),currentRainfall:mode==='stale'?777.3:12.3,forecastIssuedAt:timestamp(age),forecastAt:timestamp(age===5?-30:age-30),forecastAmount:{kind:'less-than',mm:1},expectedRainfall1h:0.5},facilities:async()=>facilities,alerts:new OfficialAlerts({key:()=>undefined})});
   const result=await service.read(region.code);
   if(mode==='malformed')(result.alerts as any).items=null;
   if(mode==='wrong-region')result.region.code='bogus';
   res.end(JSON.stringify(result));return;
  }
  if(url.pathname==='/api/live'){
   const lat=Number(url.searchParams.get('lat')),lng=Number(url.searchParams.get('lng')),region=regionAtReference({lat,lng});
   const location={lat,lng,address:(region?.name??'기본 조회 지점')+' · 합성 시험'},at=timestamp(),age=mode==='stale'?180:5;
   const data:any={location,weather:{ok:mode!=='unlinked',source:'합성 기상',observedAt:timestamp(age),currentRainfall:mode==='stale'?777.3:12.3,forecastIssuedAt:timestamp(age),forecastAt:timestamp(-30),forecastAmount:{kind:'less-than',mm:1},expectedRainfall1h:0.5},river:{ok:false,message:'합성 수위 미연계'},radar:{ok:false,message:'합성 레이더 미연계'},traffic:{ok:true,fetchedAt:at,totalCount:0,items:[]},shelters:{ok:true,fetchedAt:at,totalCount:0,items:[]}};
   const size=mode==='dense'?1200:3;
   data.traffic.items=Array.from({length:size},(_,i)=>({id:'synthetic-hazard:'+i,name:'합성 위험구간 '+(i+1),description:'시험용 점 제보 · 실제 통제 아님',lat:lat+.015+(i%30)*.0001,lng:lng+.015+Math.floor(i/30)*.0001,type:'통제',radius:10,observedAt:at,expiresAt:timestamp(-10),source:'격리 합성 시험'}));data.traffic.totalCount=size;
   data.shelters.items=Array.from({length:3},(_,i)=>({id:'synthetic-shelter:'+i,name:'합성 시설 '+(i+1),lat:lat-.005-i*.002,lng:lng-.005,distance:1+i,estimatedTimeWalk:10,estimatedTimeDrive:5,capacity:100,capacityAvailable:false,isHigherGround:false,wheelchairAccessible:false,status:'운영정보 미제공',phone:'',address:'합성 시험 지점'}));data.shelters.totalCount=3;
   const events=[{type:'start',location,at},...['location','weather','river','radar','traffic','shelters'].map(source=>({type:'source',source,data:data[source],at})),{type:'complete',at}];
   res.setHeader('Content-Type','text/event-stream');res.end(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''));return;
  }
  res.writeHead(503);res.end(JSON.stringify({message:'격리 시험: 실제 API 전달 없음'}));return;
 }
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 try{const pathname=decodeURIComponent(url.pathname);let file=path.resolve(dist,'.'+pathname);if(!file.startsWith(dist+path.sep)&&file!==dist){res.writeHead(403);res.end();return;}
  if(pathname==='/'||!path.extname(pathname))file=path.join(dist,'index.html');let bytes=await fs.readFile(file);
  if(file.endsWith('.html')){let html=bytes.toString('utf8').replace(/<link[^>]+href="https:[^"]+"[^>]*>/g,'').replace('<body>','<body>'+banner);if(url.searchParams.get('sdk')!=='off')html=html.replace('<body>','<body><script src="/__test/map-sdk.js"></script>');bytes=Buffer.from(html);}
  res.setHeader('Content-Type',mime[path.extname(file)]??'application/octet-stream');res.end(bytes);
 }catch{res.writeHead(404);res.end('Not found');}
});
server.listen(0,'127.0.0.1',async()=>{const port=(server.address() as any).port;const config={url:'http://127.0.0.1:'+port,synthetic:true,externalProviderRequests:0,productionAccessed:false};await fs.writeFile(out+'/preview-server.json',JSON.stringify(config,null,2));console.log(JSON.stringify(config));});
