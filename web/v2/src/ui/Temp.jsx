/** 기온 "2° 체감 -3°". 둘이 같으면 기온만 */
export function Temp({ x }) {
  if (!x) return null;
  return (
    <span class="temp">
      <span class="sr">기온 </span><span class="num">{x.t}°</span>
      {x.feels != null && x.feels !== x.t && <> 체감 <span class="num">{x.feels}°</span></>}
    </span>
  );
}
