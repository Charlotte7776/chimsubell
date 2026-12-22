import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ITS_TURN_TYPES,passengerCarLink,checkStandardMovement,auditStandardTurns,auditedVehiclePath,traceTurnConnectors,type StandardLink,type StandardTurn} from '../src/validation/standardNodeLink';
const a='3870000001',b='3870000002',c='3870000003',d='3870000004',e='3870000005';
const link=(id:string,from:string,to:string,length=10):StandardLink=>({LINK_ID:id,F_NODE:from,T_NODE:to,LENGTH:length,ROAD_USE:'0',ROAD_TYPE:'000',REST_VEH:'0'});
const x=link('3870000101',a,b),y=link('3870000102',b,c),z=link('3870000103',c,a);
const turn=(type='101',oper='0'):StandardTurn=>({NODE_ID:b,TURN_ID:1,ST_LINK:x.LINK_ID,ED_LINK:y.LINK_ID,TURN_TYPE:type,TURN_OPER:oper});
test('ITS: F_NODE/T_NODE is directed and never invents a reverse edge',()=>{
  const nodes=[a,b].map(NODE_ID=>({NODE_ID,TURN_P:'0'}));assert.deepEqual(auditedVehiclePath([x],nodes,[],a,b)?.roadIds,[x.LINK_ID]);assert.equal(auditedVehiclePath([x],nodes,[],b,a),null);
});
test('ITS: official 0 means used; 1 means unused, unknown codes require review',()=>{
  assert.equal(passengerCarLink(x).status,'allowed');assert.equal(passengerCarLink({...x,ROAD_USE:'1'}).status,'blocked');assert.equal(passengerCarLink({...x,ROAD_USE:'2'}).status,'review');
  assert.equal(passengerCarLink({...x,REST_VEH:'15'}).status,'blocked');assert.equal(passengerCarLink({...x,REST_VEH:'5'}).status,'allowed');assert.equal(passengerCarLink({...x,REST_VEH:'6'}).status,'review');assert.equal(passengerCarLink({...x,REST_VEH:'05'}).status,'review');
});
for(const code of ['002','003','101','102','103'])test('ITS: explicit all-day prohibited passenger-car transition '+code,()=>assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[turn(code)]).status,'blocked'));
for(const code of ['001','011','012'])test('ITS: maneuver '+code+' is not relabelled as a prohibition',()=>{
  assert.ok(!ITS_TURN_TYPES[code as keyof typeof ITS_TURN_TYPES].includes('금지'));assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[turn(code)]).status,'review');
});
test('ITS: time-dependent restrictions without a time table cannot be assumed inactive',()=>assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[turn('101','1')]).status,'review'));
test('ITS: missing detail, contradictory flags, and unknown codes fail closed',()=>{
  assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[]).status,'review');assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'0'},[turn()]).status,'review');assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[turn('999')]).status,'review');
});
test('ITS: inherited object-property names are never valid official turn codes',()=>assert.equal(checkStandardMovement(x,y,{NODE_ID:b,TURN_P:'1'},[turn('constructor')]).status,'review'));
test('ITS: wrong transition direction and duplicate turn identities are detected',()=>{
  const nodes=[a,b,c].map(NODE_ID=>({NODE_ID,TURN_P:NODE_ID===b?'1':'0'}));assert.ok(auditStandardTurns([x,y,z],nodes,[turn(),turn()]).issues.some(issue=>issue.reason==='duplicate_turn_identity'));
  assert.ok(auditStandardTurns([x,y,z],nodes,[{...turn(),ED_LINK:z.LINK_ID}]).issues.some(issue=>issue.reason==='separated_turn_exit_node_requires_review'));
});
test('ITS: shortest path must retain incoming-link state to find a valid alternate approach',()=>{
  const ab=x,bc=y,ad=link('3870000104',a,d,7),db=link('3870000105',d,b,7),ce=link('3870000106',c,e);
  const nodes=[a,b,c,d,e].map(NODE_ID=>({NODE_ID,TURN_P:NODE_ID===b?'1':'0'}));
  assert.deepEqual(auditedVehiclePath([ab,bc,ad,db,ce],nodes,[turn()],a,e)?.roadIds,[ad.LINK_ID,db.LINK_ID,bc.LINK_ID,ce.LINK_ID]);
});
test('ITS: out-of-scope turn references are not treated as complete junction knowledge',()=>{
  const nodes=[a,b,c].map(NODE_ID=>({NODE_ID,TURN_P:NODE_ID===b?'1':'0'}));const outside={...turn(),ED_LINK:'3870999999'};
  assert.ok(auditStandardTurns([x,y],nodes,[outside]).issues.some(issue=>issue.reason==='referenced_link_outside_selected_scope'));assert.equal(auditedVehiclePath([x,y],nodes,[outside],a,c),null);
});
test('ITS: duplicate or malformed graph identities cannot enter routing',()=>{
  const nodes=[a,b].map(NODE_ID=>({NODE_ID,TURN_P:'0'}));assert.throws(()=>auditedVehiclePath([x,x],nodes,[],a,b));assert.throws(()=>auditedVehiclePath([{...x,LENGTH:NaN}],nodes,[],a,b));
});
test('ITS: expanded junctions require actual connector edges, never prefix or proximity merging',()=>{
  const bc=link('3870000201',b,c,12),cd=link('3870000202',c,d,12),target=link('3870000203',d,e,12),t={...turn(),ED_LINK:target.LINK_ID};
  assert.equal(traceTurnConnectors(t,[x,target]).status,'unresolved');assert.deepEqual(traceTurnConnectors(t,[x,bc,cd,target]).connectorIds,[bc.LINK_ID,cd.LINK_ID]);
  assert.equal(traceTurnConnectors(t,[x,{...bc,F_NODE:c,T_NODE:b},cd,target]).status,'unresolved');
});
test('ITS: bounded connector review cannot claim a long detour is the junction maneuver',()=>{
  const bc=link('3870000201',b,c,200),target=link('3870000203',c,d,12),t={...turn(),ED_LINK:target.LINK_ID};assert.equal(traceTurnConnectors(t,[x,bc,target]).status,'unresolved');
});
