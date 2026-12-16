// 사진·티켓 핀치 줌 라이트박스 (PhotoSwipe v5 동적 로드)
import 'photoswipe/style.css';

/**
 * @param {string[]} urls 전체 해상도 이미지 주소 목록
 * @param {number} startIndex 처음 열 사진 번호
 * @param {Array<HTMLImageElement|null>} imgEls 이미 그려진 img DOM (비율 즉시 맞추기용)
 */
export async function openLightbox(urls, startIndex = 0, imgEls = []) {
  if (!urls || !urls.length) return;
  const { default: PhotoSwipe } = await import('photoswipe');
  const dataSource = urls.map((src, i) => {
    const el = imgEls[i];
    if (el && el.naturalWidth > 0 && el.naturalHeight > 0) {
      const w = Math.max(el.naturalWidth, 1200);
      return {
        src,
        msrc: el.currentSrc || src,
        width: w,
        height: Math.round(w * (el.naturalHeight / el.naturalWidth)),
      };
    }
    return { src, width: 1400, height: 1050, unknownSize: true };
  });

  const pswp = new PhotoSwipe({
    dataSource,
    index: Math.max(0, Math.min(startIndex, dataSource.length - 1)),
    bgOpacity: 0.92,
    pinchToClose: true,
    closeOnVerticalDrag: true,
    wheelToZoom: true,
    showHideAnimationType: 'fade',
    padding: { top: 24, bottom: 24, left: 8, right: 8 },
  });

  pswp.on('contentLoad', ({ content }) => {
    if (!content.data || !content.data.unknownSize) return;
    const probe = new Image();
    probe.onload = () => {
      if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        content.data.width = Math.max(probe.naturalWidth, 1200);
        content.data.height = Math.round(content.data.width * (probe.naturalHeight / probe.naturalWidth));
        content.data.unknownSize = false;
        pswp.refreshSlideContent(content.index);
      }
    };
    probe.src = content.data.src;
  });

  pswp.init();
}
