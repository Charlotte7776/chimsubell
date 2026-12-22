// 11-11 공개 요약 초안: 키가 없으면 규칙 초안, 연락처·태그 제거, 길이 제한, 승인 없이 공개되지 않음.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanSummary,draftSummary,ruleDraft,SUMMARY_DRAFT_POLICY} from '../src/server/reportSummaryDraft';

test('rule draft strips tags and contacts and stays short',()=>{
  const d=ruleDraft({type:'지하차도',description:'[로컬 시험] 고현동 지하차도 입구 물이 차오르고 있습니다. 연락 010-1234-5678'});
  assert.equal(d.source,'rule');assert.equal(d.draft,'지하차도 · 고현동 지하차도 입구 물이 차오르고 있습니다');
  assert.ok(!cleanSummary('문의 010-1234-5678 a@b.com https://x.y 침수').match(/010|@|https/));
  assert.ok(cleanSummary('가'.repeat(200)).length<=SUMMARY_DRAFT_POLICY.maxLength);
  assert.equal(ruleDraft({type:'침수',description:'[태그]'}).draft,'침수 관련 시민 제보');
});

test('without an API key the draft never calls out and falls back to the rule draft',async()=>{
  const saved=process.env.ANTHROPIC_API_KEY;delete process.env.ANTHROPIC_API_KEY;
  try{const d=await draftSummary({type:'통제',description:'장평동 하천변 도로 경찰 통제 중'});assert.equal(d.source,'rule');assert.match(d.draft,/장평동 하천변 도로/);}
  finally{if(saved!==undefined)process.env.ANTHROPIC_API_KEY=saved;}
});
