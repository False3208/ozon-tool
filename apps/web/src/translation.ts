import { api } from './api';
export type TextLanguage = 'russian' | 'english' | 'chinese_simplified';
const codes = { russian: 'ru', english: 'en', chinese_simplified: 'zh-CHS' };
// Pin provider/model across forward and back translation, including other browser tabs.
export function translationSession(provider: string) {
  let fingerprint: string | undefined;
  return async (texts: string[], from: TextLanguage, to: TextLanguage): Promise<string[]> => {
    const result = await api('/translation', {
      texts,
      from: codes[from],
      to: codes[to],
      provider,
      fingerprint,
    });
    fingerprint = result.fingerprint;
    return result.texts;
  };
}
