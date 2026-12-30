"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { firstNameFromMetadata, personalInitial, iconUrl, manifestUrl } from "@/lib/identity/personalBrand";

export default function PersonalBrandProvider() {
  const user = useAuthStore(state => state.user);
  const loading = useAuthStore(state => state.loading);
  const name = !loading && user ? firstNameFromMetadata(user.user_metadata) : "";

  useEffect(() => {
    // Update the actual existing links rather than adding competing Apple icons.
    const entries = [
      ['link[rel="apple-touch-icon"]', name ? iconUrl(personalInitial(name)) : "/apple-touch-icon.png?v=2"],
      ['link[rel="manifest"]', name ? manifestUrl(personalInitial(name)) : "/manifest.json"],
    ];
    function apply() {
      for (const [selector, href] of entries) {
        const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>(selector));
        for (const link of links) {
          if (link.getAttribute("href") !== href) link.setAttribute("href", href);
        }
      }
    }
    apply();
    // Next metadata can be reconciled on navigation; preserve the active account's icon.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    return () => observer.disconnect();
  }, [name]);

  return null;
}
