import {queryRegion} from './nationalRegions';
import {isDatedShelterAccessibility} from './shelterAccessibility';
import type {NationalService} from '../server/nationalService';
type Result=Awaited<ReturnType<NationalService['read']>>;
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=8000):v is string=>typeof v==='string'&&v.length<=max;
const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
const optionalTime=(v:unknown)=>v===undefined||v===null||text(v,50)&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const list=(v:unknown,max:number)=>Array.isArray(v)&&v.length<=max;
function requireShape(ok:unknown):asserts ok{if(!ok)throw Error('NATIONAL_RESULT_INVALID');}

// Validate before storing upstream JSON in React, pinning the requested region.
export function parseNationalResult(value:unknown,code:string):Result{
 const region=queryRegion(code);requireShape(region&&record(value));const v=value;
 requireShape(record(v.region)&&v.region.code===code&&v.region.name===region.name&&v.region.nx===region.nx&&v.region.ny===region.ny&&text(v.warning)&&optionalTime(v.checkedAt));
 requireShape(record(v.weather)&&['received','stale','unlinked','error'].includes(v.weather.state)&&['archive','live'].includes(v.weather.mode)&&text(v.weather.message));
 const w=v.weather.data;
 requireShape(w===null||record(w)&&typeof w.ok==='boolean'&&optionalTime(w.observedAt)&&optionalTime(w.forecastIssuedAt)&&optionalTime(w.forecastAt));
 if(w!==null){for(const key of ['currentRainfall','expectedRainfall1h'])requireShape(w[key]===undefined||key==='expectedRainfall1h'&&w[key]===null||typeof w[key]==='number'&&Number.isFinite(w[key])&&w[key]>=0);}
 requireShape(v.weather.state!=='received'||w?.ok===true);
 const s=v.shelters;requireShape(record(s)&&['received','partial','empty','stale','unlinked'].includes(s.state)&&text(s.message)&&optionalTime(s.fetchedAt)&&list(s.items,30));
 const ids=new Set<string>();for(const item of s.items){requireShape(record(item)&&text(item.id,200)&&item.id&&!ids.has(item.id)&&text(item.name,500)&&text(item.address,1000)&&(item.capacity===null||count(item.capacity)));requireShape(item.lat===undefined&&item.lng===undefined||typeof item.lat==='number'&&Number.isFinite(item.lat)&&item.lat>=32&&item.lat<=39&&typeof item.lng==='number'&&Number.isFinite(item.lng)&&item.lng>=124&&item.lng<=132);requireShape(item.accessibilityReference===undefined||isDatedShelterAccessibility(item.accessibilityReference));ids.add(item.id);}
 if('matchedCount' in s){requireShape(['totalCount','validCount','invalidCount','unmappedNationalCount','districtHeldCount','matchedCount'].every(k=>count(s[k]))&&s.totalCount===s.validCount+s.invalidCount&&s.matchedCount<=s.validCount&&s.matchedCount>=s.items.length&&s.unmappedNationalCount<=s.validCount&&s.districtHeldCount<=s.validCount&&text(s.scope));}
 const a=v.alerts;requireShape(record(a)&&['unlinked','error','partial','received','stale'].includes(a.state)&&text(a.message)&&optionalTime(a.fetchedAt)&&list(a.items,1000));
 ids.clear();for(const item of a.items){requireShape(record(item)&&text(item.id,200)&&item.id&&!ids.has(item.id)&&text(item.text)&&optionalTime(item.issuedAt));ids.add(item.id);}
 return value as Result;
}
