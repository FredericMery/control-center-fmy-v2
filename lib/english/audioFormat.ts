// Pur : format réel d'un enregistrement et classification des échecs de capture (aucun import).
const CANDIDATES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

// Safari iOS enregistre en MP4/AAC : on le privilégie quand il est disponible.
export function pickRecorderMime(isSupported: (m: string) => boolean): string | undefined {
  return CANDIDATES.find((m) => {
    try {
      return isSupported(m);
    } catch {
      return false;
    }
  });
}

export function audioExtension(mime: string | undefined | null): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('mp4') || m.includes('aac') || m.includes('m4a')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('wav')) return 'wav';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return 'webm';
}

export type CaptureFailure = 'technical' | 'silence' | 'ok';

// Distingue une panne d'enregistrement (aucune donnée) d'une vraie absence de parole (audio capté mais niveau nul).
export function classifyCapture(input: { bytes: number; durationMs: number; peakLevel: number | null }): CaptureFailure {
  if (input.durationMs < 400) return 'silence';
  if (input.bytes < 200) return 'technical';
  if (input.peakLevel !== null && input.peakLevel < 0.01) return 'silence';
  if (input.bytes < 1500 && input.peakLevel === null) return 'silence';
  return 'ok';
}

export function describeSttError(message: string, status?: number): { kind: 'budget' | 'technical'; text: string } {
  if (status === 402 || /budget/i.test(message)) return { kind: 'budget', text: `Budget : ${message}` };
  return { kind: 'technical', text: `Erreur technique de transcription (${message}). Votre voix n'est pas en cause : réessayez ou écrivez votre réponse.` };
}
