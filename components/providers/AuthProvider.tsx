"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import PersonalBrandProvider from "./PersonalBrandProvider";
import AppBadgeProvider from "./AppBadgeProvider";
import { getReadyServiceWorker } from "@/lib/notifications/serviceWorker";

export default function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialize = useAuthStore((state) => state.initialize);

  useEffect(() => {
    initialize();
    // Prépare le service worker sans demander d’autorisation de notifications.
    void getReadyServiceWorker().catch(() => undefined);
  }, []);

  return <><AppBadgeProvider /><PersonalBrandProvider />{children}</>;
}
