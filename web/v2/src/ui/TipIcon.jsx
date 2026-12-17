import { useId } from 'preact/hooks';
import { Icon } from './Icon.jsx';

/**
 * 누르면 뜻을 말풍선으로 보여 주는 아이콘 (폰에는 마우스 올리기가 없어서 title 대신).
 * Popover API로 열고 닫고(바깥을 누르면 닫힘), 앵커 위치를 아는 브라우저는 아이콘 바로 위에,
 * 모르는 브라우저는 화면 가운데에 띄움. Popover도 모르면 말풍선 없이 aria-label만 남음.
 * label이 없으면 그냥 장식 아이콘.
 */
export function TipIcon({ name, label, tip }) {
  const id = 'tip' + useId().replace(/[^\w-]/g, '');
  if (!label) return <Icon name={name} />;
  return (
    <>
      <button type="button" class="tipbtn" popovertarget={id} aria-label={label} style={{ anchorName: '--' + id }}>
        <Icon name={name} />
      </button>
      <span id={id} popover="auto" role="tooltip" class="tip" style={{ positionAnchor: '--' + id }}>{tip || label}</span>
    </>
  );
}
