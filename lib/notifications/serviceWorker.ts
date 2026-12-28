"use client";

// Une URL versionnée permet de distinguer l'ancien worker Workbox de celui
// qui contient les handlers actuels. Le scope racine reste inchangé.
const workerScript = "/sw.js?v=badge-3";
const timeoutMs = 22000;
let pending: Promise<ServiceWorkerRegistration> | null = null;

async function activateWorker(): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    throw new Error("Service de notifications indisponible sur cet appareil.");
  }
  const container = navigator.serviceWorker;
  const expected = new URL(workerScript, window.location.origin).href;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let stage = "inscription";
  let finished = false;
  try {
    const operation = async () => {
      let registration: ServiceWorkerRegistration;
      try {
        registration = await container.register(workerScript, { scope: "/", updateViaCache: "none" });
      } catch (reason) {
        const name = reason instanceof Error ? reason.name : "Erreur";
        throw new Error(`Inscription du service de notifications impossible (${name}).`);
      }
      if (finished) throw new Error("Inscription interrompue.");
      stage = "activation";
      const active = () => registration.active?.state === "activated" &&
        registration.active.scriptURL === expected;
      if (active()) return registration;
      return new Promise<ServiceWorkerRegistration>((resolve) => {
        interval = setInterval(() => {
          if (active()) resolve(registration);
        }, 150);
      });
    };
    return await Promise.race([
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`Service de notifications non prêt (étape : ${stage}, v3). Réessaie dans quelques secondes.`)), timeoutMs);
      }),
      operation(),
    ]);
  } finally {
    finished = true;
    if (timeout) clearTimeout(timeout);
    if (interval) clearInterval(interval);
  }
}

// Partage un démarrage en cours, mais autorise un nouvel essai après échec.
export function getReadyServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!pending) {
    pending = activateWorker().finally(() => { pending = null; });
  }
  return pending;
}
