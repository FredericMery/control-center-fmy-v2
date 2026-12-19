// Répétition espacée : intervalles en minutes (30 min, 4 h, 1 j, 3 j, 7 j, 14 j, puis 30 j et 60 j pour vérifier l'assimilation durable).
export const SRS_INTERVALS_MIN = [30, 240, 1440, 4320, 10080, 20160, 43200, 86400];

export type SrsState = {
  step: number;
  streak: number;
  mastery: number;
  timesSeen: number;
  timesCorrect: number;
  timesWrong: number;
};

export type SrsResult = SrsState & { nextReviewAt: Date };

export function nextSrs(state: SrsState, correct: boolean, now = new Date()): SrsResult {
  const timesSeen = state.timesSeen + 1;
  let { step, streak, mastery } = state;
  let timesCorrect = state.timesCorrect;
  let timesWrong = state.timesWrong;

  if (correct) {
    timesCorrect += 1;
    streak += 1;
    step = Math.min(step + 1, SRS_INTERVALS_MIN.length - 1);
    mastery = Math.min(100, mastery + 12 + Math.min(streak, 4) * 2);
  } else {
    timesWrong += 1;
    streak = 0;
    step = Math.max(0, step - 2);
    mastery = Math.max(0, mastery - 20);
  }

  // Un bon résultat isolé ne suffit pas : on plafonne la maîtrise tant que la série est courte.
  if (streak < 2) mastery = Math.min(mastery, 60);

  const baseMin = SRS_INTERVALS_MIN[step];
  // Plus la notion est fragile, plus l'intervalle est raccourci.
  const factor = mastery < 40 ? 0.75 : mastery > 80 ? 1.25 : 1;
  const nextReviewAt = new Date(now.getTime() + Math.round(baseMin * factor) * 60_000);

  return { step, streak, mastery, timesSeen, timesCorrect, timesWrong, nextReviewAt };
}

// « Maîtrisé » exige plusieurs réussites espacées, jamais une seule.
export function isMastered(v: { mastery: number; streak: number; times_correct: number }): boolean {
  return v.mastery >= 80 && v.streak >= 3 && v.times_correct >= 3;
}
