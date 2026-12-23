type RestOutline = {
  width: number;
  /** The whole height, up to the top of the swell. */
  height: number;
  /** The height of the pill either side of the swell. */
  bar: number;
  /** The width of the swell in the middle. */
  swell: number;
  /** The most the pill's ends are rounded. */
  radius: number;
};

/** How far a quarter circle's Bézier handles sit from the corner, as a share of its radius. */
const HANDLE = 0.448;

/** The rest pill's outline: a pill that rises in the middle to hold the hourglass, with a soft shoulder on each side. */
export function restOutline({ width, height, bar, swell, radius }: RestOutline): string {
  const top = height - bar;
  const shoulder = top * 0.4;
  const corner = top * 0.6;
  const left = (width - swell) / 2;
  const right = (width + swell) / 2;
  const end = Math.min(radius, bar / 2);

  return [
    `M${end} ${top}H${left - shoulder}`,
    `C${left - shoulder * HANDLE} ${top} ${left} ${top - shoulder * HANDLE} ${left} ${corner}`,
    `C${left} ${corner * HANDLE} ${left + corner * HANDLE} 0 ${left + corner} 0`,
    `H${right - corner}`,
    `C${right - corner * HANDLE} 0 ${right} ${corner * HANDLE} ${right} ${corner}`,
    `C${right} ${top - shoulder * HANDLE} ${right + shoulder * HANDLE} ${top} ${right + shoulder} ${top}`,
    `H${width - end}`,
    `A${end} ${end} 0 0 1 ${width} ${top + end}V${height - end}`,
    `A${end} ${end} 0 0 1 ${width - end} ${height}H${end}`,
    `A${end} ${end} 0 0 1 0 ${height - end}V${top + end}`,
    `A${end} ${end} 0 0 1 ${end} ${top}Z`,
  ].join('');
}
