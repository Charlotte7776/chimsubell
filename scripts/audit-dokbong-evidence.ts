// Read-only official-source collection. Never persist or print credential-bearing URLs.
import dotenv from 'dotenv';
import {resolve} from 'node:path';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as shapefile from 'shapefile';
import {pointInGeometry} from '../src/validation/geometry';
import {kstRiverSlot,publicChartThresholds,latestPublicMeasurement} from '../src/server/riverProvider';
dotenv.config({path:resolve('../..','.env'),quiet:true});
const out=resolve(process.argv[2]??'');
if(!process.argv[2])throw new Error('Provide a new evidence output directory.');
await mkdir(out,{recursive:false});
const now=Date.now(),end=kstRiverSlot(now-20*60000),start=kstRiverSlot(now-80*60000),code='2503635';
const origin='https://www.nakdongriver.go.kr';
async function post(path:string,body:Record<string,string>){
  const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Referer:origin+'/sumun/wlList.do'},body:new URLSearchParams(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Public source HTTP '+r.status);return r.json();
}
const [stations,table,chart]=await Promise.all([
  post('/sumun/servlet/rthdlatLonList.do',{check:'wl',ymdhm:end}),
  post('/servlet/wlPopupData.do',{wlobscd:code,sdt:start,edt:end,type:'10M'}),
  post('/servlet/wlPopupChart.do',{wlobscd:code,sdt:start,edt:end,type:'10M'}),
]);
const station=stations.find((row:any)=>String(row.wlobscd)===code);
if(!station)throw new Error('Station not returned.');
const measurement=latestPublicMeasurement(table,code,start,end);
const thresholds=publicChartThresholds(chart,code,start,end,measurement);
const key=process.env.HRFCO_SERVICE_KEY?.trim();
if(!key)throw new Error('Existing standard key is not configured.');
let standardStation:Record<string,unknown>|undefined,standardStatus:number|undefined;
try {
  const r=await fetch('https://api.hrfco.go.kr/'+encodeURIComponent(key)+'/waterlevel/info.json',{signal:AbortSignal.timeout(15000)});
  standardStatus=r.status;
  const p=await r.json();standardStation=p.content?.find((row:any)=>String(row.wlobscd)===code);
} catch { /* Retain successful public evidence if the primary network is unavailable. */ }
const root=resolve('./local/20261014');
const shapeBase=resolve(root,'wamis-standard-basins-2010/mgnl_sbsn_bsn');
const source=await shapefile.open(shapeBase+'.shp',shapeBase+'.dbf',{encoding:'utf-8'});
const stationPoint:[number,number]=[128.63333333333333,34.87722222222222];
const defaultQuery:[number,number]=[128.6211,34.8806];
const features:any[]=[],candidates:any[]=[];
for(;;){const result=await source.read();if(result.done)break;const f=result.value;
  if(['250302','201204'].includes(String(f.properties?.stdbsncd))){features.push(f);candidates.push({properties:f.properties,containsStation:pointInGeometry(stationPoint,f.geometry),containsDefaultQuery:pointInGeometry(defaultQuery,f.geometry)});}
}
const hash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const records={
  'public-map-station.json':station,
  'public-station-table.json':table,
  'public-station-chart.json':chart,
  'standard-station-metadata.json':standardStation??{unavailable:true,status:standardStatus??null},
  'wamis-candidate-basins.geojson':{type:'FeatureCollection',features},
};
const files=[];
for(const [name,value] of Object.entries(records)){const data=JSON.stringify(value,null,2)+'\n';await writeFile(resolve(out,name),data,{flag:'wx'});files.push({name,sha256:hash(data)});}
const evidence={checkedAt:new Date(now).toISOString(),stationCode:code,stationName:'거제시(독봉교)',riverName:'고현천',
  officialSources:{map:origin+'/sumun/wlList.do',graph:origin+'/sumun/popup/wlPopup.do?Fbscd=63&Obscd='+code,standardDocumentation:'https://www.hrfco.go.kr/web/openapiPage/reference.do',basins:'https://map.wamis.go.kr:8445/'},
  standardStatus:standardStatus??null,thresholds,standardThresholds:standardStation?{attwl:standardStation.attwl,wrnwl:standardStation.wrnwl,almwl:standardStation.almwl,srswl:standardStation.srswl}:null,
  graphAndStandardAgree:standardStation?['wrnwl','almwl','srswl'].every(k=>Number(standardStation![k])===thresholds[k]):null,
  measurement:{waterLevel:measurement.wl,observedSlot:measurement.ymdhm},
  standardWatershed:{dataYear:2010,publishedDate:'2025-04-29',crs:'EPSG:4326',geometryRole:'standard-watershed',candidates,archiveSha256:hash(await readFile(resolve(root,'wamis-standard-basins-2010.zip')))},
  scoringAuthorized:false,blocker:'No reviewed station-specific Dokbong catchment or applicable-area linkage. Standard watershed 250302 is not station catchment evidence; similarly named 201204 is a different river.',
  files,secretsIncluded:false,userGpsUsed:false};
await writeFile(resolve(out,'audit.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({outputDirectory:out,thresholds,graphAndStandardAgree:evidence.graphAndStandardAgree,basinCandidates:candidates,scoringAuthorized:false,secretsPrinted:false},null,2));
