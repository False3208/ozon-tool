import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {openDatabase,ROOT} from '../apps/server/database.mjs';
import {Workspace} from '../apps/server/service.mjs';
import {saveAi,assistDraft} from '../apps/server/assistant.mjs';
import {saveTranslationConfig} from '../apps/server/translation-models.mjs';
import {translateTexts} from '../apps/server/translation.mjs';
import {WorkflowService} from '../apps/server/workflows.mjs';

test('local Gemma completes translation, copy and keywords without unsupported grammar or unbounded output',async()=>{
  const db=await openDatabase(mkdtempSync(ROOT+'/tmp/local-gemma-'));
  let calls=0;
  const modelFetch=async(_url,options)=>{
    calls++;
    const body=JSON.parse(options.body);
    // Reproduce the installed llama.cpp grammar rejection at its HTTP boundary.
    if(body.response_format)return Response.json({error:{message:'Unexpected empty grammar stack'}},{status:400});
    assert.ok(body.max_tokens>0&&body.max_tokens<=1024);
    const input=JSON.parse(body.messages[1].content);
    const output=input.texts?{texts:input.texts.map(()=> 'Красное платье, размер S.')}:
      input.title?{titleRu:'Коробка',descriptionRu:'Коробка для хранения.',titleZh:'收纳盒',descriptionZh:'用于收纳的盒子。',keywords:['收纳盒']}:
      {keywords:['连衣裙']};
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
  };
  const w=new Workspace(db,{translationFetch:modelFetch,assistantFetch:modelFetch});
  try{
    const config={baseUrl:'http://127.0.0.1:18080/v1',model:'gemma-local'};
    await saveAi(w,config);await saveTranslationConfig(w,{...config,provider:'custom',activate:true});
    w.seedDemo();const draft=w.drafts()[0];
    assert.deepEqual((await translateTexts(w,{from:'zh-CHS',to:'ru',texts:['红色连衣裙，S码']})).texts,['Красное платье, размер S.']);
    assert.equal((await assistDraft(w,draft.id,{revision:draft.revision,contentOnly:true})).title,'Коробка');
    assert.deepEqual(w.draft(draft.id),draft);
    const result=await new WorkflowService(w).selectKeywords({requirements:'连衣裙',keywords:'',referenceUrl:''});
    assert.equal(result.provenance,'local-model-from-user-requirements');
    assert.equal(result.keywords,'连衣裙');assert.equal(calls,3);
  }finally{db.close();}
});
