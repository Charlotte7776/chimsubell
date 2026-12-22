import React,{useId,useState} from 'react';
import {regionProvinces,regionDistricts,regionTowns,queryRegion,townLabel,type NationalQueryRegion} from '../domain/nationalRegions';
export function NationalRegionPicker({onSelect}:{onSelect:(r:NationalQueryRegion)=>void}){
 const id=useId(),[province,setProvince]=useState(regionProvinces[0]),[district,setDistrict]=useState(''),[code,setCode]=useState('');
 const districts=regionDistricts(province);
 const candidates=regionTowns(province,district),selected=candidates.find(r=>r.code===code)||candidates.find(r=>!r.town)||candidates[0];
 return <div className="national-query-picker"><label htmlFor={id+'p'}>시·도</label><select id={id+'p'} value={province} onChange={e=>{setProvince(e.target.value);setDistrict('');setCode('');}}>{regionProvinces.map(p=><option key={p}>{p}</option>)}</select>
 <label htmlFor={id+'d'}>시·군·구</label><select id={id+'d'} value={district} onChange={e=>{setDistrict(e.target.value);setCode('');}}><option value="">광역 대표 지점</option>{districts.map(d=><option key={d}>{d}</option>)}</select>
 <label htmlFor={id+'t'}>읍·면·동</label><select id={id+'t'} value={selected?.code||''} onChange={e=>setCode(e.target.value)}>{candidates.map(r=><option key={r.code} value={r.code}>{r.town?townLabel(r.town):'대표 지점'}</option>)}</select>
 <button disabled={!selected} onClick={()=>selected&&onSelect(selected)}>이 지역 보기</button></div>;
}
