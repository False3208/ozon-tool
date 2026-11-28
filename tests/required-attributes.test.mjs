import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDraft } from '../packages/core/validation.mjs';

test('required attribute failures identify the field and SKU for a compact repair form', () => {
  const draft = { variants: [{sku:'A'}, {sku:'B', attributes:[{id:31,values:[{value:'unmapped'}]}]}], attributes:[] };
  const issues = validateDraft(draft, {}, [{id:31,name:'品牌',is_required:true,dictionary_id:7}])
    .filter(x => x.field === 'attributes');
  assert.deepEqual(issues.map(x => ({attributeId:x.attributeId,sku:x.sku})), [
    {attributeId:31,sku:'A'}, {attributeId:31,sku:'B'},
  ]);
  draft.variants.forEach(v => v.attributes = [{id:31, values:[{dictionary_value_id:123,value:'品牌'}]}]);
  assert.equal(validateDraft(draft, {}, [{id:31,name:'品牌',is_required:true,dictionary_id:7}]).filter(x=>x.field==='attributes').length,0);
});
