export class EnglishApiError extends Error {
  // true : le fournisseur a explicitement refusé la requête (aucune consommation) — seule situation où une réservation démarrée peut être libérée.
  refused = false;
  constructor(
    message: string,
    public status = 500,
    public code: 'budget' | 'rate_limit' | 'unavailable' | 'invalid_output' | 'bad_request' | 'config' = 'unavailable'
  ) {
    super(message);
  }
}

export function refusedError(message: string, status: number) {
  const error = new EnglishApiError(message, status, 'unavailable');
  error.refused = true;
  return error;
}
