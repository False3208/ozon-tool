import {defaultStandards,standardValues} from './product-standards.mjs';
export function userRussianSize(size, gender, library=defaultStandards(), sourceKey='') {
  const values=standardValues(library,'size',size,{gender,sourceKey});
  return values.length===1 ? values[0] : '';
}
