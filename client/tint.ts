// A theme colour with an alpha, for the overview's faint row and box backgrounds. Only `#rgb` and `#rrggbb` can be
// tinted; for anything else the caller falls back to a theme surface.
export function faint(color: string, alpha: number): string | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  const hex = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : color;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  return `${hex.toLowerCase()}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
}
