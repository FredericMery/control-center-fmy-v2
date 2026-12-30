import base from "@/public/manifest.json";
import { iconUrl, personalInitial } from "@/lib/identity/personalBrand";

export function GET(request: Request) {
  const initial = personalInitial(new URL(request.url).searchParams.get("initial") || "");
  return Response.json({
    ...base,
    id: "/",
    icons: [192, 512].map(size => ({ src: iconUrl(initial, size as 192 | 512), sizes: size + "x" + size, type: "image/png", purpose: "any" })),
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=86400" } });
}
