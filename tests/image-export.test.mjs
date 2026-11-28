import test from 'node:test';
import assert from 'node:assert/strict';
import {exportLocalImages} from '../packages/core/image-export.mjs';
test('export preserves local image bytes and original order; rejects traversal and reports no local images',async()=>{
 const bytes=Buffer.from('fixture-image');
 const output=Buffer.from(await exportLocalImages(['https://example.com/original.jpg','/media/a.jpg'],async()=>bytes));
 assert.equal(output.readUInt32LE(0),0x04034b50);assert.ok(output.includes(Buffer.from('02.jpg')));assert.ok(output.includes(bytes));
 await assert.rejects(exportLocalImages(['/media/../a.jpg']),/路径/);
 await assert.rejects(exportLocalImages(['https://example.com/original.jpg']),/本地/);
});
