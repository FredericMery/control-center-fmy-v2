// Public, deterministic monograms; no email, name or account identifier in asset URLs.
export function firstNameFromMetadata(metadata: Record<string, unknown> | undefined): string {
  for (const key of ["first_name", "given_name"]) {
    const value = metadata?.[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 60);
  }
  return "";
}

export function personalInitial(firstName: string): string {
  const first = Array.from(firstName.trim())[0] || "";
  const normalized = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  return /^[A-Z]$/.test(normalized) ? normalized : "H";
}

// Original rounded monoline glyphs, shared by the dashboard and installation icon.
export const GLYPHS: Record<string, string> = {
 A:"M13 88 L43 14 Q50 3 57 14 L87 88 M29 57 H71",
 B:"M22 88 V12 H54 Q79 12 79 31 Q79 49 55 49 H22 M55 49 Q84 49 84 68 Q84 88 55 88 H22",
 C:"M83 23 Q69 10 50 10 Q16 10 16 50 Q16 90 50 90 Q69 90 83 77",
 D:"M22 12 H48 Q83 12 83 50 Q83 88 48 88 H22 Z",
 E:"M78 12 H22 V88 H78 M22 49 H69",
 F:"M79 12 H22 V88 M22 48 H69",
 G:"M83 23 Q70 10 50 10 Q16 10 16 50 Q16 90 50 90 Q72 90 84 78 V53 H56",
 H:"M20 12 V88 M80 12 V88 M20 50 H80",
 I:"M28 12 H72 M50 12 V88 M28 88 H72",
 J:"M78 12 V65 Q78 90 50 90 Q22 90 22 67",
 K:"M22 12 V88 M81 12 L22 54 M43 39 L83 88",
 L:"M22 12 V88 H80",
 M:"M13 88 V12 L50 59 L87 12 V88",
 N:"M20 88 V12 L80 88 V12",
 O:"M50 10 Q15 10 15 50 Q15 90 50 90 Q85 90 85 50 Q85 10 50 10 Z",
 P:"M22 88 V12 H56 Q82 12 82 35 Q82 58 56 58 H22",
 Q:"M50 10 Q15 10 15 50 Q15 90 50 90 Q85 90 85 50 Q85 10 50 10 Z M60 65 L88 92",
 R:"M22 88 V12 H56 Q82 12 82 33 Q82 55 56 55 H22 M49 55 L83 88",
 S:"M81 22 Q65 10 48 10 Q19 10 19 30 Q19 44 49 50 Q82 57 82 71 Q82 90 51 90 Q30 90 17 76",
 T:"M13 12 H87 M50 12 V88",
 U:"M20 12 V62 Q20 90 50 90 Q80 90 80 62 V12",
 V:"M13 12 L50 88 L87 12",
 W:"M9 12 L27 88 L50 39 L73 88 L91 12",
 X:"M17 12 L83 88 M83 12 L17 88",
 Y:"M14 12 L50 54 L86 12 M50 54 V88",
 Z:"M18 12 H82 L18 88 H82",
};
export function glyphPath(initial: string): string {
  return GLYPHS[personalInitial(initial)];
}

// 3 columns × 4 rows. The primary add control is fixed at row 3, column 2.
// Layouts follow the monogram while keeping all nine existing module targets.
const A_SLOTS = [2,4,6,7,9,10,12,11,5];
const F_SLOTS = [1,2,3,4,5,6,7,10,11];
const H_SLOTS = [1,3,4,6,7,9,10,12,5];
export function moduleSlots(initial: string): number[] {
  const letter = personalInitial(initial);
  if (letter === "A") return A_SLOTS;
  if ("FEPTL".includes(letter)) return F_SLOTS;
  if ("HNMKWX".includes(letter)) return H_SLOTS;
  return [1,2,3,4,6,7,9,10,12];
}
export function iconUrl(initial: string, size: 180 | 192 | 512 = 180): string {
  return "/api/identity/icon?initial=" + personalInitial(initial) + "&size=" + size;
}
export function manifestUrl(initial: string): string {
  return "/api/identity/manifest?initial=" + personalInitial(initial);
}
