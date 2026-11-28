import { OzonAdapter } from './ozon.mjs';
// A platform adapter owns metadata, mapping, submit and status. Add a new entry without changing the product model.
export const platforms = {
  ozon: { label: 'Ozon', create: (credentials) => new OzonAdapter(credentials) },
};
