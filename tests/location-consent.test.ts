import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LocationConsent} from '../src/services/locationConsent';

test('opening a request does not approve or acquire position',async()=>{
  const gate=new LocationConsent();let acquired=0;
  const ticket=gate.request();const result=ticket.result.then(ok=>{if(ok&&ticket.isCurrent())acquired++;});
  await Promise.resolve();assert.equal(acquired,0);gate.cancel();await result;assert.equal(acquired,0);
});
test('one explicit approval permits one current request only',async()=>{
  const gate=new LocationConsent();const a=gate.request();gate.approve();assert.equal(await a.result,true);assert.ok(a.isCurrent());
  const b=gate.request();let settled=false;b.result.then(()=>settled=true);await Promise.resolve();assert.equal(settled,false);assert.equal(a.isCurrent(),false);gate.cancel();assert.equal(await b.result,false);
});
test('cancel after approval invalidates queued acquisition',async()=>{
  const gate=new LocationConsent();const ticket=gate.request();gate.approve();gate.cancel();assert.equal(await ticket.result,true);assert.equal(ticket.isCurrent(),false);
});
test('a second request cancels the earlier unresolved request',async()=>{
  const gate=new LocationConsent();const a=gate.request(),b=gate.request();assert.equal(await a.result,false);assert.equal(a.isCurrent(),false);gate.approve();assert.equal(await b.result,true);assert.ok(b.isCurrent());
});
test('repeated approve cannot preapprove future GPS requests',async()=>{
  const gate=new LocationConsent();gate.approve();gate.approve();const ticket=gate.request();let done=false;ticket.result.then(()=>done=true);await Promise.resolve();assert.equal(done,false);gate.cancel();assert.equal(await ticket.result,false);
});
test('all app location entrypoints use shared consent boundary',()=>{
  const app=readFileSync(new URL('../src/AppContext.tsx',import.meta.url),'utf8');
  assert.match(app,/const approved=await ticket.result;\s*if\(!approved\|\|!ticket.isCurrent\(\)\)return false/);
  assert.match(app,/confirmLocationUse\('once',locateCurrentPosition\)/);
  assert.match(app,/if\(!approved\|\|!ticket.isCurrent\(\)\)return false;\s*return onApproved\(\)/);
  assert.equal((app.match(/navigator\.geolocation\.getCurrentPosition/g)||[]).length,1);
  assert.match(app,/cancelLocationConsent\(\);gpsRequests.current.invalidate/);
  const modal=readFileSync(new URL('../src/components/LocationConsentDialog.tsx',import.meta.url),'utf8');
  assert.match(modal,/showModal\(\)/);assert.match(modal,/cancel.current\?\.focus\(\)/);assert.match(modal,/onCancel=\{event=>\{event.preventDefault\(\);onCancel\(\);\}\}/);
  assert.match(modal,/RainPath 서버로 보냅니다/);assert.match(modal,/매번 확인/);assert.doesNotMatch(modal,/localStorage|sessionStorage/);
});
test('navigation never starts a location watch merely by opening the route map',()=>{
  const nav=readFileSync(new URL('../src/screens/RealTimeNav.tsx',import.meta.url),'utf8');
  assert.match(nav,/\[tracking,setTracking\]=useState\(false\)/);
  assert.match(nav,/if\(!tracking\|\|!usable/);
  assert.match(nav,/await requestLocationTracking\(\)/);
  assert.match(nav,/active=false;navigator.geolocation.clearWatch\(watch\)/);
  assert.match(nav,/next=gpsCoordinates\(p.coords\)/);
  assert.match(nav,/if\(!active\)return/);
  assert.match(nav,/document.addEventListener\('visibilitychange',pause\)/);
});
