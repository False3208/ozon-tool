import test from 'node:test';
import assert from 'node:assert/strict';
import { saveTranslationConfig, translationConfig } from '../apps/server/translation-models.mjs';
import { translateTexts } from '../apps/server/translation.mjs';
function fixture() {
  const settings = new Map(),
    calls = [];
  const w = {
    setting: (key) => settings.get(key),
    setSetting: (key, value) => settings.set(key, value),
    vault: async (action, value) => (action === 'protect' ? `protected:${value}` : value.slice(10)),
    translationFetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({ texts: ['Платье AB-102, 95% полиэстер, 5% эластан'] }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 25 },
        }),
      };
    },
  };
  return { w, calls };
}
const input = { from: 'zh-CHS', to: 'ru', texts: ['连衣裙 AB-102，95% 聚酯纤维，5% 氨纶'] };
test('Gemini/DeepSeek credentials, fixed destinations, cache and model-change isolation', async () => {
  const { w, calls } = fixture();
  await saveTranslationConfig(w, {
    provider: 'gemini',
    baseUrl: 'https://wrong.example',
    model: 'gemini-test',
    key: 'gemini-key',
    activate: true,
  });
  await saveTranslationConfig(w, {
    provider: 'deepseek',
    model: 'deepseek-test',
    key: 'deepseek-key',
  });
  assert.equal(JSON.stringify(translationConfig(w)).includes('gemini-key'), false);
  const first = await translateTexts(w, input);
  assert.equal(first.provider, 'gemini');
  assert.equal(
    calls[0].url,
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  );
  assert.equal(calls[0].init.headers.Authorization, 'Bearer gemini-key');
  assert.equal((await translateTexts(w, input)).cached, true);
  assert.equal(calls.length, 1);
  await translateTexts(w, { ...input, provider: 'deepseek' });
  assert.equal(calls[1].init.headers.Authorization, 'Bearer deepseek-key');
  assert.deepEqual(JSON.parse(calls[1].init.body).thinking, { type: 'disabled' });
  await saveTranslationConfig(w, { provider: 'gemini', model: 'different' });
  await assert.rejects(
    translateTexts(w, { ...input, provider: 'gemini', fingerprint: first.fingerprint }),
    /修改/,
  );
  await translateTexts(w, input);
  assert.equal(calls.length, 3);
  await assert.rejects(translateTexts(w, { ...input, provider: 'unknown' }), /未知/);
});
test('custom endpoint change drops key, errors do not leak response, invalid output is not cached', async () => {
  const { w, calls } = fixture();
  await saveTranslationConfig(w, {
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'local',
    key: 'local-key',
    activate: true,
  });
  await saveTranslationConfig(w, {
    provider: 'custom',
    baseUrl: 'http://localhost:1234/v1',
    model: 'local',
  });
  assert.equal(translationConfig(w).profiles.find((p) => p.id === 'custom').hasKey, false);
  await translateTexts(w, input);
  assert.equal(calls[0].init.headers.Authorization, undefined);
  w.translationFetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: 'secret' }),
  });
  await assert.rejects(
    translateTexts(w, { ...input, texts: ['新文案'] }),
    (e) => e.message.includes('401') && !e.message.includes('secret'),
  );
  w.translationFetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: '{"texts":["English result"]}' } }] }),
  });
  await assert.rejects(translateTexts(w, { ...input, texts: ['新文案'] }), /语言/);
  await assert.rejects(
    saveTranslationConfig(w, {
      provider: 'custom',
      baseUrl: 'http://external.example',
      model: 'x',
    }),
    /HTTPS/,
  );
  const empty = fixture();
  await assert.rejects(translateTexts(empty.w, { ...input, provider: 'deepseek' }), /保存/);
  assert.equal(empty.calls.length, 0);
});
test('English and Chinese backtranslation use same pinned model, not cached Russian', async () => {
  const { w, calls } = fixture();
  await saveTranslationConfig(w, {
    provider: 'deepseek',
    model: 'test',
    key: 'fake',
    activate: true,
  });
  const first = await translateTexts(w, input);
  w.translationFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                texts: JSON.parse(init.body).messages[0].content.includes('翻译为自然、准确的英语')
                  ? ['Dress AB-102']
                  : ['连衣裙 AB-102'],
              }),
            },
          },
        ],
      }),
    };
  };
  assert.deepEqual(
    (await translateTexts(w, { ...input, to: 'en', fingerprint: first.fingerprint })).texts,
    ['Dress AB-102'],
  );
  assert.deepEqual(
    (
      await translateTexts(w, {
        from: 'en',
        to: 'zh-CHS',
        texts: ['Dress AB-102'],
        fingerprint: first.fingerprint,
      })
    ).texts,
    ['连衣裙 AB-102'],
  );
  assert.equal(calls.length, 3);
});
