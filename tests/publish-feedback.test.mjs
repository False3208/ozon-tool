import test from 'node:test';
import assert from 'node:assert/strict';
import { publicationIssues } from '../packages/core/publish-feedback.mjs';

test('groups platform currency rejections with actionable Chinese explanation', () => {
  const job = { snapshot: { currency: 'RUB' }, result: { result: { items: ['A', 'B'].map(offer_id => ({offer_id, errors: [{code:'currency_differs_from_contract', message:'Неверно указана валюта.'}]})) } } };
  const issues = publicationIssues(job);
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].skus, ['A', 'B']);
  assert.match(issues[0].message, /RUB/);
  assert.match(issues[0].message, /合同币种/);
  assert.match(issues[0].message, /重新计算售价/);
});
test('keeps unknown platform error explanations and handles no receipt', () => {
  assert.deepEqual(publicationIssues({}), []);
  assert.equal(publicationIssues({result:{result:{items:[{offer_id:'A',errors:[{code:'other',description:'Detail'}]}]}}})[0].message,'Detail');
});
