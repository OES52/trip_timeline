// 일본 가격표·영수증 OCR 텍스트에서 엔화 금액 후보를 추출하고 우선순위를 매기는 순수 로직

/** 전각 숫자·기호를 반각으로 정규화 */
export function normalizeOcrText(raw) {
  return String(raw || '')
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[，、]/g, ',')
    .replace(/．/g, '.')
    .replace(/￥/g, '¥')
    .replace(/\r/g, '\n');
}

const TOTAL_RE = /(?:TOTAL|SUBTOTAL|SUM|AMT|AMOUNT|CASH|CARD|合計|小計|お買上|税込|税抜|計)/i;
const CURRENCY_RE = /(?:¥|JPY|円|YEN)/i;
const DATE_TIME_RE = /\b\d{4}[\/.\-]\d{1,2}[\/.\-]\d{1,2}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b|\b0\d{1,3}-\d{2,4}-\d{3,4}\b/g;

/**
 * OCR 결과 문자열에서 엔화 가격 후보 추출 (최대 6개, 신뢰도 높은 순)
 * @param rawText OCR 인식 문자열
 * @returns {{ amount: number, score: number, tag: string }[]}
 */
export function parseYenCandidates(rawText) {
  const text = normalizeOcrText(rawText);
  const byAmt = new Map();

  const lines = text.split('\n');
  lines.forEach(rawLine => {
    // 날짜·시각·전화번호 패턴 제거
    const line = rawLine.replace(DATE_TIME_RE, ' ');
    const lineHasTotal = TOTAL_RE.test(line);

    // 1) 통화 기호가 붙은 숫자 우선 (¥1,980 / Y1,980 / 1,980円 / 1980 JPY)
    // 2) 콤마 구분 숫자 (1,980 / 12,800)
    // 3) 일반 2~6자리 정수 (980 / 1200)
    const re = /(?:([¥Y])\s*)?(\d{1,3}(?:,\d{3})+|\d{2,6})(?:\s*(円|JPY))?(?!\d)/gi;
    let m;
    while ((m = re.exec(line))) {
      const pre = m[1] || '';
      const numStr = m[2] || '';
      const suf = m[3] || '';
      const idx = m.index;

      // 소수점 뒤 자투리(.00 등)나 날짜 조각(/26, -12) 제외
      const before = idx > 0 ? line[idx - 1] : ' ';
      const after = line[idx + m[0].length] || ' ';
      if (before === '.' || before === '/' || before === ':' || before === '-') continue;
      if (after === '/' || after === ':' || (after === '-' && !pre)) continue;
      // 영수증 전화번호·우편번호·바코드(콤마 없는 7자리 이상)는 위 정규식에서 이미 6자리까지만 매칭됨
      // 연도(2020~2035)가 통화 기호나 콤마 없이 단독으로 있으면 제외
      const amount = Number(numStr.replace(/,/g, ''));
      if (!Number.isFinite(amount) || amount < 10 || amount > 500000) continue;
      const hasComma = numStr.includes(',');
      const hasCur = !!(pre === '¥' || suf || (pre === 'Y' && (hasComma || amount >= 100)));
      if (!hasCur && !hasComma && amount >= 2020 && amount <= 2035) continue;
      // 100엔 미만은 통화 기호나 합계 줄이 아니면 노이즈일 확률이 높음
      if (amount < 50 && !hasCur && !lineHasTotal) continue;

      let score = 10;
      let tag = '숫자 후보';
      if (hasCur) { score += 42; tag = '엔화 표시'; }
      if (lineHasTotal) { score += 36; tag = '합계·세금포함'; }
      if (hasComma) score += 26;
      if (amount >= 100 && amount <= 150000) score += 16;
      if (amount % 10 === 0 || amount % 10 === 8 || amount % 10 === 9) score += 8;
      if (CURRENCY_RE.test(line) && !hasCur) score += 10;

      const prev = byAmt.get(amount);
      if (!prev || score > prev.score) {
        byAmt.set(amount, { amount, score, tag });
      }
    }
  });

  return Array.from(byAmt.values())
    .sort((a, b) => b.score - a.score || b.amount - a.amount)
    .slice(0, 6);
}
