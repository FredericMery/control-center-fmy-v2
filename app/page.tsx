"use client";

import { useState } from "react";
import AuthScreen from "@/components/auth/AuthScreen";
import styles from "@/components/auth/AuthScreen.module.css";
import { supabase } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/providers/LanguageProvider";

export default function AuthPage() {
  const { t } = useI18n();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [firstName, setFirstName] = useState("");
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [resetMode, setResetMode] = useState(false);

  const passwordStrong =
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password);

  const handleAuth = async () => {
    setLoading(true);

    if (resetMode) {
      await supabase.auth.resetPasswordForEmail(email);
      alert(t('auth.resetEmailSent'));
      setLoading(false);
      return;
    }

    if (isLogin) {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        alert(error.message);
        setLoading(false);
        return;
      }

      router.push("/dashboard");
    } else {
      if (!passwordStrong) {
        alert(t('auth.passwordWeak'));
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { first_name: firstName.trim() } },
      });

      if (error) {
        alert(error.message);
        setLoading(false);
        return;
      }

      if (data.user) {
        await supabase.from("profiles").insert({
          id: data.user.id,
          username,
        });
      }

      router.push("/dashboard");
    }

    setLoading(false);
  };

  const title = resetMode
    ? t('auth.reset')
    : isLogin
    ? t('login.signIn')
    : t('auth.createAccount');

  return (
    <AuthScreen tagline={t('login.remember')} title={title}>
      <form className={styles.form} onSubmit={(event) => {
        event.preventDefault();
        if (!loading) void handleAuth();
      }}>
        <div className={styles.field}>
          <label htmlFor="auth-email" className={styles.label}>Email</label>
          <input
            id="auth-email"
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

        {!isLogin && !resetMode && (
          <div className={styles.field}>
            <label htmlFor="auth-first-name" className={styles.label}>Prénom</label>
            <input id="auth-first-name" autoComplete="given-name" maxLength={60} required value={firstName} onChange={(e) => setFirstName(e.target.value)} className={styles.input} placeholder="Prénom" />
          </div>
        )}
        {!isLogin && !resetMode && (
          <div className={styles.field}>
            <label htmlFor="auth-username" className={styles.label}>Pseudo</label>
            <input
              id="auth-username"
              autoComplete="username"
              placeholder="Pseudo"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={styles.input}
            />
          </div>
        )}

        {!resetMode && (
          <div className={styles.field}>
            <label htmlFor="auth-password" className={styles.label}>{t('login.password')}</label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isLogin ? "current-password" : "new-password"}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={styles.input}
              required
            />
            {!isLogin && (
              <p className={styles.note}>
                8 caractères minimum, 1 majuscule, 1 chiffre
              </p>
            )}
          </div>
        )}

        <button type="submit" disabled={loading} className={styles.submit}>
          {loading ? t('common.loading') : title}
          {!loading && <span className={styles.arrow} aria-hidden="true">→</span>}
        </button>
      </form>

      <div className={styles.assistance}>
        {!resetMode && (
          <button type="button" disabled={loading} onClick={() => setIsLogin(!isLogin)} className={styles.link}>
            {isLogin ? t('auth.createAccount') : t('auth.hasAccount')}
          </button>
        )}
        <button type="button" disabled={loading} onClick={() => setResetMode(!resetMode)} className={styles.link}>
          {resetMode ? t('auth.back') : t('auth.forgotPassword')}
        </button>
      </div>
    </AuthScreen>
  );
}
