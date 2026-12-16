// C7: 이미지 블러업 트랜지션 컴포넌트 (이미 캐시된 사진은 깜빡임 없이 즉시 선명하게)
import { useEffect, useRef, useState } from 'preact/hooks';

export function SmoothImg({ src, alt = '', class: cls = '', loading = 'lazy', imgRef, onError }) {
  const localRef = useRef(null);
  const [loaded, setLoaded] = useState(false);

  const bindRef = el => {
    localRef.current = el;
    if (typeof imgRef === 'function') imgRef(el);
    else if (imgRef && typeof imgRef === 'object') imgRef.current = el;
  };

  useEffect(() => {
    const el = localRef.current;
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true);
    else setLoaded(false);
  }, [src]);

  return (
    <img
      ref={bindRef}
      src={src}
      alt={alt}
      loading={loading}
      class={(cls ? cls + ' ' : '') + 'img-fade' + (loaded ? ' is-loaded' : '')}
      onLoad={() => setLoaded(true)}
      onError={e => {
        setLoaded(true);
        if (onError) onError(e);
      }}
    />
  );
}
