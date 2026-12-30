import sharp from "sharp";
import { glyphPath, personalInitial } from "@/lib/identity/personalBrand";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const initial = personalInitial(params.get("initial") || "");
  const requested = Number(params.get("size"));
  const size = requested === 512 || requested === 192 ? requested : 180;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg"><stop stop-color="#133c77"/><stop offset="1" stop-color="#060b25"/></radialGradient>
    <linearGradient id="neon" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#30e5ff"/><stop offset=".48" stop-color="#4398ff"/><stop offset="1" stop-color="#bd75ff"/></linearGradient>
    <filter id="glow"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id="letterGlow"><feGaussianBlur stdDeviation="2.4"/></filter>
  </defs>
  <rect width="512" height="512" fill="#060b25"/>
  <rect x="22" y="22" width="468" height="468" rx="102" fill="url(#bg)" stroke="url(#neon)" stroke-width="8"/>
  <rect x="29" y="29" width="454" height="454" rx="95" fill="none" stroke="url(#neon)" stroke-width="12" opacity=".8" filter="url(#glow)"/>
  <g transform="translate(105 76) scale(3.02)" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="${glyphPath(initial)}" stroke="url(#neon)" stroke-width="28" opacity=".95" filter="url(#letterGlow)"/>
    <path d="${glyphPath(initial)}" stroke="url(#neon)" stroke-width="23"/>
    <path d="${glyphPath(initial)}" stroke="#11295b" stroke-width="18"/>
    <path d="${glyphPath(initial)}" stroke="url(#neon)" stroke-width="15" opacity=".33"/>
  </g>
  <ellipse cx="255" cy="271" rx="189" ry="61" transform="rotate(-23 255 271)" fill="none" stroke="url(#neon)" stroke-width="5" opacity=".65"/>
  <path d="M256 224 V288 M224 256 H288" fill="none" stroke="#0a2351" stroke-width="25" stroke-linecap="round"/>
  <path d="M256 224 V288 M224 256 H288" fill="none" stroke="#6de9ff" stroke-width="21" stroke-linecap="round" filter="url(#glow)"/>
  <path d="M256 224 V288 M224 256 H288" fill="none" stroke="#effdff" stroke-width="15" stroke-linecap="round"/>
  </svg>`;
  const png = await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
