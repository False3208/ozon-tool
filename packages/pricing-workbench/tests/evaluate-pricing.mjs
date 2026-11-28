import {readFileSync} from 'node:fs';
import {makeProduct,calculate} from '../lib/pricing.ts';
const cases=JSON.parse(readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(cases.map(p=>calculate({...makeProduct(true),...p}))));
