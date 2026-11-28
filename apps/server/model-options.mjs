// Local Gemma's installed llama.cpp template rejects grammar-constrained JSON.
// Keep prompt JSON and caller validation, without retrying the failed request.
export function modelOutputOptions(config, maxTokens) {
  const host = new URL(config.baseUrl).hostname;
  const localGemma = ['127.0.0.1', 'localhost', '[::1]'].includes(host) &&
    /^gemma(?:[-_/]|$)/i.test(config.model);
  if (localGemma) return { max_tokens: Math.min(maxTokens || 1024, 1024) };
  return { response_format: { type: 'json_object' }, ...(maxTokens ? { max_tokens: maxTokens } : {}) };
}
