// TEST ONLY: local DOM-backed contract double. No vendor SDK, keys, tiles or egress.
(()=>{
 const stats={constructed:0,attached:0,removed:0,maps:0,relayouts:0};
 const sync=()=>{for(const [key,value]of Object.entries(stats))document.documentElement.dataset['sdk'+key[0].toUpperCase()+key.slice(1)]=String(value);};
 class LatLng{constructor(lat,lng){this.lat=lat;this.lng=lng;}getLat(){return this.lat;}getLng(){return this.lng;}}
 class LatLngBounds{constructor(sw,ne){this.points=[];if(sw)this.extend(sw);if(ne)this.extend(ne);}extend(p){this.points.push(p);}getSouthWest(){return new LatLng(Math.min(...this.points.map(p=>p.lat)),Math.min(...this.points.map(p=>p.lng)));}getNorthEast(){return new LatLng(Math.max(...this.points.map(p=>p.lat)),Math.max(...this.points.map(p=>p.lng)));}}
 class Map{
  constructor(el,{center}){this.el=el;this.center=center;this.listeners={};stats.maps++;el.style.background='repeating-linear-gradient(0deg,#eef5f8,#eef5f8 39px,#d6e4eb 40px)';el.style.overflow='hidden';el.dataset.sdkTest='true';const note=document.createElement('p');note.textContent='모의 지도 SDK · 실제 지도 아님';note.style.cssText='position:absolute;left:12px;top:52%;z-index:1;color:#234b64;background:#ffffffdd;padding:6px;pointer-events:none';el.append(note);this.renderCenter();sync();}
  renderCenter(){this.el.dataset.centerLat=String(this.center.lat);this.el.dataset.centerLng=String(this.center.lng);}
  getCenter(){return this.center;}setCenter(p){this.center=p;this.renderCenter();this.emit('idle');}panTo(p){this.setCenter(p);}
  setBounds(b){const s=b.getSouthWest(),n=b.getNorthEast();this.setCenter(new LatLng((s.lat+n.lat)/2,(s.lng+n.lng)/2));}
  getBounds(){return new LatLngBounds(new LatLng(this.center.lat-.03,this.center.lng-.03),new LatLng(this.center.lat+.03,this.center.lng+.03));}
  relayout(){stats.relayouts++;sync();}emit(name){for(const f of this.listeners[name]??[])f();}
 }
 class Shape{constructor(options){this.options=options;stats.constructed++;sync();if(options.map)this.setMap(options.map);}setMap(map){if(this.map){stats.attached--;stats.removed++;this.node?.remove();}this.map=map;if(map){stats.attached++;if(this.options.content){const el=this.options.content;this.node=el;const i=map.el.querySelectorAll('.map-pin').length;el.style.position='absolute';el.style.left=(25+(i%8)*9)+'%';el.style.top=(28+(Math.floor(i/8)%5)*9)+'%';map.el.append(el);}}sync();}}
 class CustomOverlay extends Shape{}class Circle extends Shape{}class Polygon extends Shape{}class Polyline extends Shape{}
 window.kakao={maps:{load:cb=>cb(),LatLng,LatLngBounds,Map,CustomOverlay,Circle,Polygon,Polyline,event:{addListener(map,name,f){(map.listeners[name]??=[]).push(f);},removeListener(map,name,f){map.listeners[name]=(map.listeners[name]??[]).filter(x=>x!==f);}}}};
 sync();
})();
