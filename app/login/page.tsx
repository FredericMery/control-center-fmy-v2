"use client";

import { useState } from "react";
import AuthScreen from "@/components/auth/AuthScreen";
import styles from "@/components/auth/AuthScreen.module.css";
import { useAuthStore } from "@/store/authStore";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/providers/LanguageProvider";

export default function LoginPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const signIn = useAuthStore((state) => state.signIn);
  const router = useRouter();

  const handleLogin = async () => {
    if (!email || !password || isLoading) return;
    
    setIsLoading(true);
    try {
      await signIn(email, password);
      router.push("/dashboard");
    } catch {
      // The store already displays the authentication error.
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthScreen tagline={t('login.remember')} title={t('login.signIn')}>
      <form className={styles.form} onSubmit={(event) => {
        event.preventDefault();
        void handleLogin();
      }}>
        <div className={styles.field}>
          <label htmlFor="login-email" className={styles.label}>Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder="email@exemple.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={styles.input}
            required
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="login-password" className={styles.label}>{t('login.password')}</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={styles.input}
            required
          />
        </div>

        <button
          type="submit"
          disabled={!email || !password || isLoading}
          className={styles.submit}
        >
          {isLoading ? t('login.signingIn') : t('login.signIn')}
          {!isLoading && <span className={styles.arrow} aria-hidden="true">→</span>}
        </button>
      </form>
      <p className={`${styles.note} ${styles.session}`}>{t('login.sessionSaved')}</p>
    </AuthScreen>
  );
}
