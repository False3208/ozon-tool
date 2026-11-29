import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceAddress} from '../apps/extension/lib/workspace-address.ts';
test('collector connects to the loopback workspace and rejects remote or credential-bearing URLs',()=>{
  assert.equal(workspaceAddress(' http://127.0.0.1:4780 ').origin,'http://127.0.0.1:4780');
  assert.equal(workspaceAddress('http://127.0.0.1:4800').port,'4800');
  assert.equal(workspaceAddress('http://localhost:4780').origin,'http://127.0.0.1:4780');
  for(const url of ['https://workspace.example.com','http://192.168.1.2:4780','http://127.0.0.1.evil.test:4780','http://user:pass@127.0.0.1:4780','http://127.0.0.1:4780/path'])
    assert.throws(()=>workspaceAddress(url),/本机/);
});
