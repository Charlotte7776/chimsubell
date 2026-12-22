import { realpath } from 'node:fs/promises';
import { resolve, dirname, extname, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import * as shapefile from 'shapefile';
import proj4 from 'proj4';
import type { Feature, Geometry } from 'geojson';
import { DATA_VERSION, exactTime, type Evidence, type EvidenceBundle, type EvidenceKind } from '../../src/validation/schema';
import { validateGeometry } from '../../src/validation/geometry';
import {assertEvidence} from '../../src/validation/evidenceValidation';
import {boundedInput,IntakeFiles,intakeLimits,type IntakeLimits} from './intakeFiles';

export type Layer = { file: string; kind: EvidenceKind; crs?: string; encoding?: string; fields?: Record<string,string>; defaults: Partial<Evidence> };
export type IngestManifest = { version: 1; layers: Layer[] };
const truth=(v:unknown)=>v===true||v==='true'||v===1||v==='1';
const numeric=(v:unknown):number|null=>v===null||v===undefined||String(v).trim()===''?null:Number(v);
const knownKinds=['flood','dry','closure','road','observation'];

export function normalizeFeature(feature: Feature,layer: Layer,crs: string): Evidence {
  if(feature?.type!=='Feature')throw new Error('GeoJSON Feature 형식이 필요합니다.');
  const raw=feature.properties??{},p:Record<string,any>={...layer.defaults};
  const keys=['id','eventId','areaId','region','source','license','verified','synthetic','startAt','endAt','availableAt','timePrecision','depthM','metric','value','validAt','from','to','direction'];
  for(const key of keys){const field=layer.fields?.[key]??key;if(Object.hasOwn(raw,field))p[key]=raw[field];}
  if(!knownKinds.includes(layer.kind))throw new Error('지원하지 않는 자료 종류');
  for(const key of ['id','eventId','areaId','region','source','license']){
    if(!['string','number'].includes(typeof p[key])||!String(p[key]).trim())throw new Error('필수 메타데이터 누락: '+key);
    p[key]=String(p[key]).trim();
  }
  if(!['exact','date','unknown'].includes(p.timePrecision))throw new Error('timePrecision(exact/date/unknown)이 필요합니다.');
  if(![true,false,'true','false',1,0,'1','0'].includes(p.verified)||![true,false,'true','false',1,0,'1','0'].includes(p.synthetic))throw new Error('verified/synthetic의 참·거짓을 명시하세요.');
  if(!feature.geometry)throw new Error('도형 누락');
  const g=structuredClone(feature.geometry);
  const transform=(coords:any):any=>typeof coords[0]==='number'?proj4(crs,'EPSG:4326',coords.slice(0,2)):coords.map(transform);
  if(g.type==='GeometryCollection')throw new Error('GeometryCollection은 개별 도형으로 분리해 주세요.');
  g.coordinates=transform(g.coordinates);
  validateGeometry(g);
  if(['flood','dry'].includes(layer.kind)&&!['Polygon','MultiPolygon'].includes(g.type))throw new Error('침수·비침수 정답은 면 도형이 필요합니다. 지점 주위 임의 반경을 정답으로 만들지 않습니다.');
  if(layer.kind==='road'&&g.type!=='LineString')throw new Error('도로는 노드 간 LineString 구간으로 제공하세요.');
  if(layer.kind==='closure'&&!['LineString','MultiLineString','Polygon','MultiPolygon'].includes(g.type))throw new Error('통제 구간은 선 또는 면 도형이 필요합니다.');
  if(layer.kind==='observation'&&g.type!=='Point')throw new Error('관측 자료는 Point가 필요합니다.');
  const startAt=p.timePrecision==='exact'?exactTime(p.startAt):null;
  const endAt=p.timePrecision==='exact'?exactTime(p.endAt):null;
  const availableAt=exactTime(p.availableAt),validAt=exactTime(p.validAt);
  if(p.timePrecision==='exact'&&!startAt)throw new Error('정확한 시각 자료에 startAt이 없습니다.');
  if(startAt&&endAt&&Date.parse(endAt)<=Date.parse(startAt))throw new Error('종료시각은 시작시각보다 뒤여야 합니다.');
  const depthM=numeric(p.depthM),value=numeric(p.value);
  if(depthM!==null&&(!Number.isFinite(depthM)||depthM<0||depthM>30))throw new Error('침수심 m 단위를 확인하세요.');
  if(layer.kind==='observation') {
    if(!['rain1h','forecast1h','trafficCoverage'].includes(p.metric))throw new Error('관측 metric은 정의가 확인된 rain1h/forecast1h/trafficCoverage만 허용합니다. RF·일강수는 사용하지 않습니다.');
    if(value!==null&&(!Number.isFinite(value)||value<0||value>1000))throw new Error('유효하지 않은 관측값');
    if(p.metric==='trafficCoverage'&&value!==null&&value!==1)throw new Error('trafficCoverage=1은 전체 통제 목록 수신 확인을 뜻합니다.');
    if(p.metric==='forecast1h'&&!validAt)throw new Error('예보는 validAt이 필요합니다.');
    if(availableAt&&startAt&&Date.parse(availableAt)<Date.parse(startAt))throw new Error('관측/예보 발표시각보다 빠른 수신시각');
  }
  if(layer.kind==='road'&&(!p.from||!p.to||!['both','forward'].includes(p.direction)))throw new Error('도로 연결노드 from/to와 방향 both/forward가 필요합니다.');
  const record:Evidence={id:p.id,kind:layer.kind,eventId:p.eventId,areaId:p.areaId,region:p.region,source:p.source,license:p.license,verified:truth(p.verified),synthetic:truth(p.synthetic),geometry:g,startAt,endAt,availableAt,timePrecision:p.timePrecision,depthM,
    sourceTime:{start:p.startAt?String(p.startAt):null,end:p.endAt?String(p.endAt):null},
    ...(layer.kind==='observation'?{metric:p.metric,value,validAt}:{}),...(layer.kind==='road'?{from:String(p.from).trim(),to:String(p.to).trim(),direction:p.direction}:{})};
  assertEvidence(record);return record;
}

export async function ingestManifest(manifestPath:string,overrides:Partial<IntakeLimits>={}):Promise<EvidenceBundle> {
  const limits=intakeLimits(overrides),manifestFile=await realpath(manifestPath);
  const manifestBytes=await boundedInput(manifestFile,1024*1024);
  const manifest:IngestManifest=JSON.parse(manifestBytes.toString('utf8').replace(/^\uFEFF/,''));
  if(manifest.version!==1||!Array.isArray(manifest.layers))throw new Error('manifest v1이 필요합니다.');
  if(!manifest.layers.length||manifest.layers.length>limits.maxLayers)throw new Error('입력 레이어 제한을 확인하세요.');
  const input=new IntakeFiles(dirname(manifestFile),limits);let recordCount=0;
  const result:EvidenceBundle={version:DATA_VERSION,generatedAt:new Date().toISOString(),records:[],files:[],rejected:[],warnings:[],intake:{manifestFile:basename(manifestFile),manifestSha256:createHash('sha256').update(manifestBytes).digest('hex'),limits}};
  const ids=new Set<string>();
  for(const layer of manifest.layers) {
    if(!layer||typeof layer.file!=='string'||!knownKinds.includes(layer.kind)||!layer.defaults||typeof layer.defaults!=='object'||Array.isArray(layer.defaults))throw new Error('레이어 종류·파일·명시적 기본 메타데이터를 확인하세요.');
    const file=layer.file,extension=extname(file).toLowerCase();
    const hashFile=(path:string,bytes:Buffer,crs:string,count=0)=>result.files.push({file:path.replace(/\\/g,'/'),sha256:createHash('sha256').update(bytes).digest('hex'),crs,count});
    const bytes=(await input.read(file))!;let crs=layer.crs??'',features:Feature[]=[];
    if(extension==='.shp') {
      const stem=file.slice(0,-4),dbf=(await input.read(stem+'.dbf'))!;
      const prjBytes=await input.read(stem+'.prj',true),prj=prjBytes?.toString('utf8')??null;
      if(!prj&&!crs)throw new Error('SHP는 .prj 또는 명시적 CRS가 필요합니다.');
      crs=prj??crs;
      const cpgBytes=await input.read(stem+'.cpg',true),cpg=cpgBytes?.toString('utf8')??null;
      const encoding=layer.encoding??(cpg?.trim()==='65001'?'utf-8':cpg?.trim()==='949'?'euc-kr':cpg?.trim());
      if(!encoding)throw new Error('한글 DBF 인코딩을 .cpg 또는 encoding으로 명시하세요.');
      features=(await shapefile.read(bytes,dbf,{encoding})).features;
      hashFile(stem+'.dbf',dbf,crs);if(prjBytes)hashFile(stem+'.prj',prjBytes,crs);if(cpgBytes)hashFile(stem+'.cpg',cpgBytes,crs);
    } else if(extension==='.csv') {
      if(!crs)throw new Error('CSV는 CRS를 명시하세요.');
      const rows:Record<string,string>[]=parse(new TextDecoder(layer.encoding??'utf-8',{fatal:true}).decode(bytes),{columns:(columns:string[])=>{if(columns.some(c=>!c.trim())||new Set(columns.map(c=>c.trim())).size!==columns.length)throw new Error('빈 열 이름 또는 중복 CSV 열 이름을 확인하세요.');return columns;},bom:true,skip_empty_lines:true,trim:true,relax_column_count:false});
      features=rows.map((r)=>{
        let geometry:Geometry|null=null;
        try {const value=r[layer.fields?.geometry??'geometry'];geometry=value?JSON.parse(value):{type:'Point',coordinates:[Number(r[layer.fields?.lng??'lng']),Number(r[layer.fields?.lat??'lat'])]};}catch{}
        return {type:'Feature',properties:r,geometry} as Feature;
      });
    } else if(extension==='.geojson'||extension==='.json') {
      const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
      if(data.crs&&!layer.crs)throw new Error('구형 GeoJSON CRS는 명시적 crs 확인이 필요합니다.');
      crs=crs||'EPSG:4326';
      if(!['FeatureCollection','Feature'].includes(data.type))throw new Error('GeoJSON Feature 또는 FeatureCollection이 필요합니다.');
      features=data.type==='FeatureCollection'?data.features:[data];
      if(!Array.isArray(features))throw new Error('FeatureCollection이 필요합니다.');
    }else throw new Error('지원 형식: SHP·GeoJSON·CSV');
    recordCount+=features.length;if(recordCount>limits.maxRecords)throw new Error('입력 레코드 제한을 초과했습니다. 자료 묶음을 나누세요.');
    hashFile(file,bytes,crs,features.length);
    for(let i=0;i<features.length;i++)try {
      const record=normalizeFeature(features[i],layer,crs),identity=JSON.stringify([record.kind,record.eventId,record.id]);
      if(ids.has(identity))throw new Error('중복 자료 ID(자동 병합하지 않음)');ids.add(identity);result.records.push(record);
    }catch(e){result.rejected.push({file:basename(file),row:i+1,reason:e instanceof Error?e.message:String(e)});}
  }
  if(result.records.some(r=>r.timePrecision!=='exact'))result.warnings.push('날짜만 있거나 시각 미확인인 자료는 공간 검토용이며 시각별 성능/선행시간 평가에서 제외됩니다.');
  if(result.records.some(r=>!r.availableAt))result.warnings.push('당시 수신시각 미확인 자료는 경보 입력으로 소급 사용하지 않습니다. 정답 자료는 사후 검증에만 사용합니다.');
  if(result.records.some(r=>r.synthetic))result.warnings.push('합성 자료가 있습니다. 실자료 성능과 별도 집계됩니다.');
  return result;
}
