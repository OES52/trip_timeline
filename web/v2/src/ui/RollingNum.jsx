// 롤링 숫자 컴포넌트 (number-flow Web Component 래퍼): 금액·환산 숫자가 부드럽게 굴러감
import { useEffect, useRef } from 'preact/hooks';
import 'number-flow';

export function RollingNum({ value, prefix = '', suffix = '', locales = 'en-US', maximumFractionDigits = 0, class: cls = '' }) {
  const ref = useRef(null);
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.update !== 'function') return;
    el.locales = locales;
    el.format = { maximumFractionDigits };
    el.numberPrefix = prefix || undefined;
    el.numberSuffix = suffix || undefined;
    el.update(num);
  }, [num, prefix, suffix, locales, maximumFractionDigits]);

  return <number-flow ref={ref} class={'rnum num ' + cls} aria-label={prefix + num.toLocaleString(locales, { maximumFractionDigits }) + suffix} />;
}
