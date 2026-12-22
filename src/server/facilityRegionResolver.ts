import registry from '../data/officialFacilityRegions.json';
import {canonicalProvince,regionProvinces} from '../domain/nationalRegions';

type Input={regionCode?:string;province:string;address:string;roadAddress?:string;lotAddress?:string};
type CodeRow={code:string;name:string;active:boolean;sourceRow:number};
export type FacilityRegionResolution={status:'matched'|'unresolved';level?:'province'|'district';province?:string;district?:string;officialCode?:string;officialName?:string;sourceRegionCode?:string;addressRefined?:boolean;method?:'active_code'|'text'|'historical_text_transition'|'retired_text_province_only'|'retired_code_province_only';reason:string;sourceRow?:number;sourceSha256:string;transitionRows:{sourceUrl:string;sheet:string;row:number;oldCode:string;newCode:string}[]};
const normalize=(s:string)=>s.trim().replace(/\s+/g,' ');
const canonicalName=(s:string)=>{const p=normalize(s).split(' ');return [canonicalProvince(p[0]||''),...p.slice(1)].join(' ');};
const rows:CodeRow[]=registry.items;
const byCode=new Map(rows.map(r=>[r.code,r]));
const provinceNames=new Set(rows.filter(r=>!r.name.includes(' ')).map(r=>canonicalProvince(r.name)));
const scopes=new Map<string,CodeRow>();for(const row of rows){const name=canonicalName(row.name);if(!scopes.has(name)||row.active)scopes.set(name,row);}
const maxScopeWords=Math.max(...[...scopes.keys()].map(n=>n.split(' ').length));
export const facilityRegionSource={url:registry.sourceUrl,sha256:registry.sourceSha256,acquiredAt:registry.acquiredAt};
const queryDistricts=new Map<string,Set<string>>();
for(const r of rows.filter(r=>r.active)){
 const [province,...parts]=canonicalName(r.name).split(' ');if(!parts.length)continue;
 const district=parts.join(' '),key=province+'|'+parts.join('');const values=queryDistricts.get(key)??new Set<string>();values.add(district);queryDistricts.set(key,values);
}
export function officialQueryDistrict(province:string,district:string):string|undefined {
 const candidates=queryDistricts.get(canonicalProvince(province)+'|'+district.replace(/\s+/g,''));
 return candidates?.size===1?[...candidates][0]:undefined;
}

function suppliedScope(text:string):CodeRow|undefined {
 const name=canonicalName(text);
 if(!name||!provinceNames.has(name.split(' ')[0]))return undefined;
 const tokens=name.split(' ');for(let n=Math.min(tokens.length,maxScopeWords);n>0;n--){const found=scopes.get(tokens.slice(0,n).join(' '));if(found)return found;}return undefined;
}
function ancestorsCompatible(scope:CodeRow,target:CodeRow,asOf:string){
 const source=canonicalName(scope.name),dest=canonicalName(target.name);
 if(dest===source||dest.startsWith(source+' ')||source.startsWith(dest+' '))return {ok:true,transitions:[] as typeof registry.transitions};
 // Exact official before/after parent pairs only. No numeric-prefix substitutions.
 const transitions=registry.transitions.filter(t=>t.effectiveAt<=asOf&&t.newCode===target.code&&(canonicalName(t.oldName)===source||canonicalName(t.oldName).startsWith(source+' ')));
 return {ok:transitions.length>0,transitions};
}
export function resolveFacilityRegion(input:Input,asOf=new Date(Date.now()+32400000).toISOString().slice(0,10)):FacilityRegionResolution {
 const base={sourceSha256:registry.sourceSha256,transitionRows:[] as FacilityRegionResolution['transitionRows']};
 const fail=(reason:string):FacilityRegionResolution=>({status:'unresolved',reason,...base});
 if(!input||typeof input.province!=='string'||typeof input.address!=='string'||!/^\d{4}-\d\d-\d\d$/.test(asOf))return fail('invalid_input');
 if(input.regionCode!==undefined&&typeof input.regionCode!=='string'||input.roadAddress!==undefined&&typeof input.roadAddress!=='string'||input.lotAddress!==undefined&&typeof input.lotAddress!=='string')return fail('invalid_input');
 const texts=[input.province,input.address,input.roadAddress??'',input.lotAddress??''].filter(Boolean);
 const supplied=texts.map(suppliedScope).filter((r):r is CodeRow=>!!r);
 const code=input.regionCode?.trim();
 let row:CodeRow|undefined,method:FacilityRegionResolution['method']='active_code';
 if(code){
  if(!/^\d{10}$/.test(code))return fail('invalid_region_code');
  row=byCode.get(code);if(!row)return fail('unknown_region_code');
  if(!row.active){
   // A retired county code cannot prove the present county, even when names repeat.
   const province=canonicalProvince(row.name.split(' ')[0]);
   if(!regionProvinces.includes(province)||!supplied.length||supplied.some(s=>canonicalProvince(s.name.split(' ')[0])!==province))return fail('retired_region_code');
   return {status:'matched',level:'province',province,officialCode:row.code,officialName:row.name,method:'retired_code_province_only',reason:'retired_code_district_held',sourceRow:row.sourceRow,...base};
  }
 }else{
  const current=supplied.filter(r=>r.active);
  if(current.length){row=current.reduce((a,b)=>canonicalName(a.name).length>=canonicalName(b.name).length?a:b);method='text';}
  else{
   // Missing ARCD is not permission to substitute a provider agency code or a guessed prefix.
   // A retired, exact district name can move only through one effective official old/new pair.
   const retired=supplied.filter(r=>!r.active&&r.name.includes(' '));
   if(!retired.length)return fail('no_current_official_scope');
   const specific=retired.reduce((a,b)=>canonicalName(a.name).length>=canonicalName(b.name).length?a:b);
   const links=registry.transitions.filter(t=>t.oldCode===specific.code&&t.effectiveAt<=asOf&&byCode.get(t.newCode)?.active);
   const destinations=[...new Set(links.map(t=>t.newCode))];
   if(destinations.length===1){row=byCode.get(destinations[0])!;method='historical_text_transition';}
   else{
    // Split districts do not acquire a present ward from an old name. Keep province only.
    const province=canonicalProvince(specific.name.split(' ')[0]);
    if(!regionProvinces.includes(province)||supplied.some(s=>canonicalProvince(s.name.split(' ')[0])!==province)||supplied.some(s=>!ancestorsCompatible(s,specific,asOf).ok))return fail('no_unambiguous_official_transition');
    const parent=rows.find(r=>r.active&&canonicalName(r.name)===province);
    if(!parent)return fail('no_current_official_scope');
    return {status:'matched',level:'province',province,officialCode:parent.code,officialName:parent.name,method:'retired_text_province_only',reason:'retired_text_district_held',sourceRow:parent.sourceRow,...base};
   }
  }
 }
 const transitions:FacilityRegionResolution['transitionRows']=[];
 for(const scope of supplied){const match=ancestorsCompatible(scope,row,asOf);if(!match.ok)return fail('code_text_conflict');for(const t of match.transitions)if(!transitions.some(x=>x.oldCode===t.oldCode&&x.newCode===t.newCode))transitions.push({sourceUrl:t.sourceUrl,sheet:t.sheet,row:t.row,oldCode:t.oldCode,newCode:t.newCode});}
 // A city-level ARCD and an exact current address for one of its wards agree.
 // Refine only along the same official name hierarchy; never across sibling wards.
 const originalName=canonicalName(row.name);
 const refinements=supplied.filter(r=>r.active&&canonicalName(r.name).startsWith(originalName+' '));
 if(refinements.length){const candidate=refinements.reduce((a,b)=>canonicalName(a.name).length>=canonicalName(b.name).length?a:b);if(refinements.some(r=>!ancestorsCompatible(r,candidate,asOf).ok))return fail('ambiguous_address_district');row=candidate;}
 const [province,...district]=canonicalName(row.name).split(' ');
 if(!regionProvinces.includes(province))return fail('query_catalog_missing_province');
 return {status:'matched',level:district.length?'district':'province',province,...(district.length?{district:district.join(' ')}:{}),officialCode:row.code,officialName:row.name,...(code?{sourceRegionCode:code,addressRefined:row.code!==code}:{}),method,reason:transitions.length?'official_change_table':'official_current_code',sourceRow:row.sourceRow,sourceSha256:registry.sourceSha256,transitionRows:transitions};
}
