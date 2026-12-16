// 여권 도장 그림 (SVG). 일본 에키 스탬프(駅スタンプ) 기법:
//  종류별 테두리 + 원형 곡선 각인(<textPath>) + 도시 상징 모티프 워터마크 + 장소별 고정 기울기·인주 번짐 + 금박 그라데이션
import { useId } from 'preact/hooks';
import { INK, hashNum, wrapStampName, stampLineWidth } from '../lib/passport.js';
import { cityMeta } from '../lib/colors.js';

function Shape({ type, c }) {
  if (type === '식당') return <><rect x="14" y="14" width="172" height="172" rx="26" fill="none" stroke={c} stroke-width="7.5" /><rect x="25" y="25" width="150" height="150" rx="18" fill="none" stroke={c} stroke-width="2" /></>;
  if (type === '카페') return <><polygon points="100,10 178,55 178,145 100,190 22,145 22,55" fill="none" stroke={c} stroke-width="7.5" stroke-linejoin="round" /><polygon points="100,21 168,60 168,140 100,179 32,140 32,60" fill="none" stroke={c} stroke-width="2" stroke-linejoin="round" /></>;
  if (type === '교통') return <><rect x="10" y="42" width="180" height="116" rx="14" fill="none" stroke={c} stroke-width="7.5" /><line x1="10" y1="70" x2="190" y2="70" stroke={c} stroke-width="2.5" /><line x1="10" y1="130" x2="190" y2="130" stroke={c} stroke-width="2" /></>;
  if (type === '숙소') return <path d="M100 12 L188 80 L188 188 L12 188 L12 80 Z" fill="none" stroke={c} stroke-width="7.5" stroke-linejoin="round" />;
  if (type === '쇼핑') return <><polygon points="60,12 140,12 188,60 188,140 140,188 60,188 12,140 12,60" fill="none" stroke={c} stroke-width="7.5" stroke-linejoin="round" /><polygon points="65,23 135,23 177,65 177,135 135,177 65,177 23,135 23,65" fill="none" stroke={c} stroke-width="2" stroke-linejoin="round" /></>;
  return (
    <>
      <circle cx="100" cy="100" r="88" fill="none" stroke={c} stroke-width="7.5" />
      <circle cx="100" cy="100" r="76" fill="none" stroke={c} stroke-width="2" stroke-dasharray="3 3" />
      <circle cx="100" cy="100" r="71" fill="none" stroke={c} stroke-width="1.5" />
    </>
  );
}

/** 도시별 배경 워터마크 실루엣 (인주 옅은 톤) */
function Motif({ motif, c }) {
  if (motif === 'torii') {
    return (
      <g fill="none" stroke={c} stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="0.16">
        <path d="M56 66 Q100 57 144 66" stroke-width="7" />
        <line x1="64" y1="80" x2="136" y2="80" />
        <line x1="76" y1="68" x2="72" y2="144" stroke-width="6" />
        <line x1="124" y1="68" x2="128" y2="144" stroke-width="6" />
        <line x1="100" y1="65" x2="100" y2="80" stroke-width="4" />
      </g>
    );
  }
  if (motif === 'castle') {
    return (
      <g fill="none" stroke={c} stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.16">
        <path d="M78 72 L100 54 L122 72" />
        <path d="M66 94 L82 78 H118 L134 94" />
        <path d="M54 118 L72 100 H128 L146 118" />
        <path d="M62 118 L56 144 H144 L138 118" />
      </g>
    );
  }
  if (motif === 'pagoda') {
    return (
      <g fill="none" stroke={c} stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.16">
        <line x1="100" y1="48" x2="100" y2="62" />
        <path d="M80 72 Q100 64 120 72" />
        <path d="M72 90 Q100 82 128 90" />
        <path d="M66 108 Q100 100 134 108" />
        <path d="M60 126 Q100 118 140 126" />
        <line x1="84" y1="72" x2="76" y2="144" />
        <line x1="116" y1="72" x2="124" y2="144" />
      </g>
    );
  }
  if (motif === 'tower') {
    return (
      <g fill="none" stroke={c} stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.16">
        <line x1="100" y1="48" x2="100" y2="64" />
        <path d="M96 64 L74 144 M104 64 L126 144" />
        <line x1="82" y1="96" x2="118" y2="96" />
        <line x1="76" y1="118" x2="124" y2="118" />
        <path d="M79 144 Q100 124 121 144" />
      </g>
    );
  }
  if (motif === 'wave') {
    return (
      <g fill="none" stroke={c} stroke-width="3.5" stroke-linecap="round" opacity="0.16">
        <path d="M52 128 A20 20 0 0 1 92 128 A20 20 0 0 1 132 128 A20 20 0 0 1 152 128" />
        <path d="M44 142 A22 22 0 0 1 88 142 A22 22 0 0 1 132 142 A22 22 0 0 1 156 142" />
        <circle cx="100" cy="82" r="16" />
      </g>
    );
  }
  if (motif === 'plane') {
    return (
      <path d="M100 58 L108 86 L142 104 L142 112 L108 104 L106 128 L120 138 L120 144 L100 138 L80 144 L80 138 L94 128 L92 104 L58 112 L58 104 L92 86 Z"
        fill={c} opacity="0.14" />
    );
  }
  return (
    <g fill="none" stroke={c} stroke-width="3.5" stroke-linecap="round" opacity="0.15">
      <line x1="82" y1="62" x2="66" y2="142" />
      <line x1="118" y1="62" x2="134" y2="142" />
      <line x1="78" y1="80" x2="122" y2="80" />
      <line x1="74" y1="100" x2="126" y2="100" />
      <line x1="70" y1="120" x2="130" y2="120" />
    </g>
  );
}

/**
 * @param name 장소 이름  @param type 종류  @param sub 아래 작은 글(날짜)  @param seed 고정 모양용 키  @param rare 금박 이유  @param city 도시명
 */
export function Stamp({ name, type, sub, seed, rare, city }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const n = hashNum(seed || name);
  const fid = 'sf' + uid, gid = 'sg' + uid, arcId = 'sa' + uid;
  const c = rare ? 'url(#' + gid + ')' : INK[type] || INK['기타'];
  const meta = cityMeta(city);
  const lines = wrapStampName(name);
  const longest = Math.max(1, ...lines.map(stampLineWidth));
  const fs = lines.length > 1 ? (longest > 6.6 ? 17 : 19) : longest <= 4 ? 29 : longest <= 6 ? 24 : 19;
  const curved = type !== '교통' && type !== '숙소';
  const topLabel = (rare ? '★ ' + rare : meta.en + ' · ' + (type || 'SPOT'));

  return (
    <svg class="stamp" viewBox="0 0 200 200" role="img" aria-label={name + ' 도장' + (rare ? ', 금박: ' + rare : '')}>
      <defs>
        <filter id={fid}>
          <feTurbulence type="fractalNoise" baseFrequency="0.88" numOctaves="2" seed={n % 50} />
          <feDisplacementMap in="SourceGraphic" scale="3.2" />
          <feComponentTransfer><feFuncA type="discrete" tableValues="0 .85 .95 1 1" /></feComponentTransfer>
        </filter>
        {curved && <path id={arcId} d="M 40,104 A 60,60 0 0,1 160,104" fill="none" />}
        {rare && (
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#7A560F" />
            <stop offset=".32" stop-color="#C9961F" />
            <stop offset=".5" stop-color="#F6E299" />
            <stop offset=".68" stop-color="#C9961F" />
            <stop offset="1" stop-color="#7A560F" />
          </linearGradient>
        )}
      </defs>
      <g transform={'rotate(' + ((n % 25) - 12) + ' 100 100)'} filter={'url(#' + fid + ')'} opacity={rare ? 1 : 0.92}>
        <Shape type={type} c={c} />
        <Motif motif={meta.motif} c={c} />
        {curved ? (
          <text font-size={rare ? 12 : 11} letter-spacing={rare ? 1.4 : 2} font-weight="700" fill={c}
            font-family={rare ? 'Galmuri11, DotGothic16, monospace' : 'IBM Plex Mono, LINE Seed KR, monospace'}>
            <textPath href={'#' + arcId} startOffset="50%" text-anchor="middle">{topLabel}</textPath>
          </text>
        ) : (
          <text x="100" y="60" text-anchor="middle" font-size={rare ? 13 : 14} letter-spacing="1.5" fill={c} font-family="Galmuri11, DotGothic16, monospace">{rare ? '★ ' + rare : type}</text>
        )}
        <line x1="48" y1="74" x2="152" y2="74" stroke={c} stroke-width="1.2" opacity={curved ? 0.35 : 0} />
        {lines.map((l, i) => (
          <text key={i} x="100" y={(lines.length > 1 ? 99 + i * 24 : 111) - (type === '교통' ? 4 : 0)} text-anchor="middle" font-size={fs} font-weight="700" fill={c} font-family="LINE Seed KR, Pretendard JP Variable, sans-serif">{l}</text>
        ))}
        <line x1="48" y1="136" x2="152" y2="136" stroke={c} stroke-width="1.2" opacity={curved ? 0.35 : 0} />
        <text x="100" y={type === '교통' ? 148 : 158} text-anchor="middle" font-size="13" font-weight="700" letter-spacing="1" fill={c} font-family="IBM Plex Mono, Galmuri11, monospace">◆ {sub} ◆</text>
      </g>
    </svg>
  );
}
