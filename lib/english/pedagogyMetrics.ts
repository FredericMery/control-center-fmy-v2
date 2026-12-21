// Indicateurs d'efficacité pédagogique d'une session, calculés sans IA à partir de la transcription (fonctions pures).
export type Pedagogy = {
  reliable: boolean; // false : trop peu de données pour une mesure fiable (aucune statistique inventée)
  learnerWords: number;
  coachWords: number;
  learnerPct: number | null; // part de parole de l'apprenant, estimée d'après le nombre de mots (pas la durée audio)
  corrections: number;
  correctionsRepeated: number;
  wordsProposed: number;
  wordsUsed: number;
  wordsUsedCorrectly: number;
  wordsWithDifficulty: number;
  helpShown: boolean;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const count = (s: string) => norm(s).split(' ').filter(Boolean).length;

// Une correction est « répétée » si un message de l'apprenant reprend au moins 80 % des mots de la phrase corrigée.
export function wasRepeated(corrected: string, learnerTexts: string[]): boolean {
  const target = norm(corrected).split(' ').filter(Boolean);
  if (target.length < 2) return false;
  return learnerTexts.some((t) => {
    const have = new Set(norm(t).split(' '));
    return target.filter((w) => have.has(w)).length / target.length >= 0.8;
  });
}

export function computePedagogy(input: {
  transcript: { role: string; text: string }[];
  mistakes: { corrected: string }[];
  usage: { used: boolean; correct: boolean; difficulty: boolean }[];
  helpShown: boolean;
}): Pedagogy {
  const learner = input.transcript.filter((m) => m.role === 'user').map((m) => m.text);
  const coach = input.transcript.filter((m) => m.role === 'assistant').map((m) => m.text);
  const learnerWords = learner.reduce((n, t) => n + count(t), 0);
  const coachWords = coach.reduce((n, t) => n + count(t), 0);
  const reliable = learner.length >= 2 && coach.length >= 2 && learnerWords + coachWords >= 40;
  return {
    reliable,
    learnerWords,
    coachWords,
    learnerPct: reliable ? Math.round((learnerWords / (learnerWords + coachWords)) * 100) : null,
    corrections: input.mistakes.length,
    correctionsRepeated: input.mistakes.filter((m) => wasRepeated(m.corrected, learner)).length,
    wordsProposed: input.usage.length,
    wordsUsed: input.usage.filter((u) => u.used).length,
    wordsUsedCorrectly: input.usage.filter((u) => u.correct).length,
    wordsWithDifficulty: input.usage.filter((u) => u.difficulty).length,
    helpShown: input.helpShown,
  };
}
