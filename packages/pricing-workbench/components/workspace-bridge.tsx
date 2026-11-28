import { useEffect, useRef, useState } from 'react';
import { parseProduct, type Product } from '../lib/pricing';
export function WorkspaceBridge({
  product,
  onLoad,
}: {
  product: Product;
  onLoad: (p: Product) => void;
}) {
  const [binding, setBinding] = useState<{ requestId: string; label: string } | null>(null);
  const loader = useRef(onLoad);
  loader.current = onLoad;
  const bound = useRef<typeof binding>(null);
  useEffect(() => {
    if (window.parent === window) return;
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== location.origin ||
        event.source !== window.parent ||
        event.data?.type !== 'shelf-pricing:init'
      )
        return;
      try {
        const p = parseProduct(event.data.product);
        if (typeof event.data.requestId !== 'string' || typeof event.data.label !== 'string')
          return;
        const next = { requestId: event.data.requestId, label: event.data.label };
        bound.current = next;
        setBinding(next);
        loader.current(p);
      } catch {
        /* Invalid messages do not replace the current calculation. */
      }
    };
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'shelf-pricing:ready' }, location.origin);
    return () => window.removeEventListener('message', receive);
  }, []);
  useEffect(() => {
    if (bound.current)
      window.parent.postMessage(
        { type: 'shelf-pricing:changed', requestId: bound.current.requestId, product },
        location.origin,
      );
  }, [product]);
  if (!binding) return null;
  return (
    <section className="panel" style={{ margin: '16px', border: '2px solid #16715e' }}>
      <h2>已连接平台草稿：{binding.label}</h2>
      <p className="note">
        自动按各规格采购价、这里设置的费用和目标利润率计算。草稿编辑页直接更新上方售价，修改后的包装也会同步；保存草稿后生效。单件试算的采购价不替代各规格采购价。
      </p>
    </section>
  );
}
