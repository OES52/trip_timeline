import { Fragment } from 'preact';

/** 날씨 글 조각들("교토 2° / 9°", "오사카 비 31%" …)을 " · "로 이어 붙임.
 *  조각 안에서는 줄이 안 바뀌고 " · " 사이에서만 바뀜 ("눈 / 12%"처럼 끊기지 않게) */
export function WxText({ parts, class: cls }) {
  if (!parts || !parts.length) return null;
  return (
    <span class={cls}>
      {parts.map((t, i) => <Fragment key={i}>{i > 0 && ' · '}<span class="nw">{t}</span></Fragment>)}
    </span>
  );
}
