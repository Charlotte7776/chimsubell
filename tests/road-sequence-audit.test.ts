import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditRoadSequence} from '../src/validation/roadSequenceAudit';
import {checkStandardMovement,type StandardLink,type StandardTurn} from '../src/validation/standardNodeLink';
const a='3870000001',b='3870000002',c='3870000003',d='3870000004';
const link=(id:string,f:string,t:string):StandardLink=>({LINK_ID:id,F_NODE:f,T_NODE:t,LENGTH:10,ROAD_USE:'0',ROAD_TYPE:'000',REST_VEH:'0'});
const ab=link('3870000101',a,b),bc=link('3870000102',b,c),cd=link('3870000103',c,d),links=[ab,bc,cd];
const nodes=[a,b,c,d].map(NODE_ID=>({NODE_ID,TURN_P:'0'}));
const turn=(node=c,start=bc.LINK_ID,end=cd.LINK_ID):StandardTurn=>({NODE_ID:node,TURN_ID:1,ST_LINK:start,ED_LINK:end,TURN_TYPE:'101',TURN_OPER:'0'});
test('movement: blocked or unknown incoming road cannot be accepted',()=>{
  for(const p of [{REST_VEH:'1'},{ROAD_USE:'1'}])assert.equal(checkStandardMovement({...ab,...p},bc,nodes[1],[]).status,'blocked');
  assert.equal(checkStandardMovement({...ab,REST_VEH:'6'},bc,nodes[1],[]).status,'review');
});
test('movement: duplicate or invalid turn identities require review',()=>{
  const t=turn(b,ab.LINK_ID,bc.LINK_ID),n={NODE_ID:b,TURN_P:'1'};
  for(const rows of [[t,t],[{...t,TURN_ID:0}]])assert.equal(checkStandardMovement(ab,bc,n,rows).status,'review');
});
test('sequence: checks intermediate restrictions instead of only endpoint connectivity',()=>{
  const r=auditRoadSequence(links.map(l=>l.LINK_ID),links,nodes.map(n=>({...n,TURN_P:n.NODE_ID===c?'1':'0'})),[turn()]);
  assert.equal(r.status,'blocked');assert.equal(r.transitions[1].status,'blocked');assert.equal(r.navigationAuthorized,false);
});
test('sequence: time-dependent and unprotected movements remain review',()=>{
  for(const patch of [{TURN_OPER:'1'},{TURN_TYPE:'001'},{TURN_TYPE:'011'}])assert.equal(auditRoadSequence(links.map(l=>l.LINK_ID),links,nodes.map(n=>({...n,TURN_P:n.NODE_ID===c?'1':'0'})),[{...turn(),...patch}]).status,'review');
});
test('sequence: a separated turn at an intermediate node is never silently ignored',()=>{
  const r=auditRoadSequence(links.map(l=>l.LINK_ID),links,nodes.map(n=>({...n,TURN_P:n.NODE_ID===b?'1':'0'})),[turn(b,ab.LINK_ID,cd.LINK_ID)]);
  assert.equal(r.status,'review');assert.equal(r.transitions[0].status,'review');
});
test('sequence: missing turn rows and references stay review',()=>{
  const marked=nodes.map(n=>({...n,TURN_P:n.NODE_ID===c?'1':'0'}));
  for(const rows of [[],[{...turn(),ED_LINK:'3870999999'}]])assert.equal(auditRoadSequence(links.map(l=>l.LINK_ID),links,marked,rows).status,'review');
});
test('sequence: reversed, skipped, repeated and absent links are invalid',()=>{
  for(const ids of [[bc.LINK_ID,ab.LINK_ID],[ab.LINK_ID,cd.LINK_ID],[ab.LINK_ID,ab.LINK_ID],['3870999999'],[]])assert.equal(auditRoadSequence(ids,links,nodes,[]).status,'invalid');
});
test('sequence: static pass remains explicitly unauthorized for navigation',()=>{
  const r=auditRoadSequence(links.map(l=>l.LINK_ID),links,nodes,[]);assert.equal(r.status,'static-pass');assert.equal(r.navigationAuthorized,false);
});
test('sequence: blocked first road is caught even with no transitions',()=>assert.equal(auditRoadSequence([ab.LINK_ID],[{...ab,ROAD_USE:'1'}],nodes,[]).status,'blocked'));
