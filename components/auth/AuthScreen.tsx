import type { ReactNode } from "react";
import styles from "./AuthScreen.module.css";

export default function AuthScreen({
  children,
  tagline,
  title,
}: {
  children: ReactNode;
  tagline: string;
  title: string;
}) {
  return (
    <main className={styles.screen}>
      <div className={styles.content}>
        <header className={styles.brand}>
          <div className={styles.emblem} aria-hidden="true" />
          <p className={styles.wordmark}>Control Center <span>+</span></p>
          <p className={styles.signature}>FMY</p>
          <p className={styles.tagline}>{tagline}</p>
        </header>
        <section className={styles.card} aria-labelledby="auth-title">
          <h1 id="auth-title" className={styles.title}>{title}</h1>
          {children}
        </section>
      </div>
    </main>
  );
}
