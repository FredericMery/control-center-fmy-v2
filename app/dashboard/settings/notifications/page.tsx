"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { activateBadgeDevice, getNotificationPreferences, sendDeviceBadgeTest } from "@/lib/notifications/deviceClient";
import { MODULE_LABELS, moduleTheme, normalizeMode, type PushMode } from "@/lib/notifications/presentation";
import { DASHBOARD_MODULES, type DashboardModuleId } from "@/lib/modules/dashboardModules";
import { supabase } from "@/lib/supabase/client";
import { useAuthStore } from "@/store/authStore";
import { useI18n } from "@/components/providers/LanguageProvider";

export default function NotificationSettingsPage() {
  const { t } = useI18n();
  const user = useAuthStore((state) => state.user);

  type NotificationSettingKey =
    | "daily_summary"
    | "deadline_reminder"
    | "push_enabled"
    | "sound_enabled"
    | "summary_hour";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState("");
  const [deviceError, setDeviceError] = useState(false);
  const [deviceReady, setDeviceReady] = useState(false);
  const [pushMode, setPushMode] = useState<PushMode>("discreet");
  const [previewMode, setPreviewMode] = useState<boolean | null>(null);
  const [modeSaving, setModeSaving] = useState(false);
  const [modeError, setModeError] = useState("");
  const [testModule, setTestModule] = useState<DashboardModuleId>("pro");

  const [settings, setSettings] = useState({
    daily_summary: true,
    deadline_reminder: true,
    push_enabled: false,
    sound_enabled: true,
    summary_hour: 8,
  });

  useEffect(() => {
    if (!user) return;

    const fetchSettings = async () => {
      const { data } = await supabase
        .from("notification_settings")
        .select("*")
        .eq("user_id", user.id)
        .single();

      if (data) {
        setSettings({
          daily_summary: data.daily_summary,
          deadline_reminder: data.deadline_reminder,
          push_enabled: data.push_enabled,
          sound_enabled: data.sound_enabled,
          summary_hour: data.summary_hour,
        });
      } else {
        // création par défaut si pas existant
        await supabase.from("notification_settings").insert({
          user_id: user.id,
        });
      }

      setLoading(false);
    };

    fetchSettings();
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setPreviewMode(null);
    const loadMode = async () => {
      try {
        const { preview } = await getNotificationPreferences();
        if (!active) return;
        const mode = preview
          ? normalizeMode(window.localStorage.getItem(`cc-preview-push-mode-${user.id}`))
          : normalizeMode(user.user_metadata?.notification_push_mode);
        setPushMode(mode);
        setPreviewMode(preview);
        setModeError("");
      } catch {
        if (active) setModeError("Impossible de vérifier le réglage de confidentialité. Réessaie en rouvrant cette page.");
      }
    };
    void loadMode();
    return () => { active = false; };
  }, [user?.id, user?.user_metadata?.notification_push_mode]);

  const changeMode = async (mode: PushMode) => {
    if (!user || previewMode === null || modeSaving) return;
    setModeSaving(true);
    setModeError("");
    try {
      if (previewMode) {
        window.localStorage.setItem(`cc-preview-push-mode-${user.id}`, mode);
      } else {
        const { error } = await supabase.auth.updateUser({ data: { notification_push_mode: mode } });
        if (error) throw error;
      }
      setPushMode(mode);
    } catch { setModeError("Impossible d’enregistrer ce réglage. Réessaie."); }
    finally { setModeSaving(false); }
  };

  const updateSetting = (key: NotificationSettingKey, value: boolean | number) => {
    setSettings((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const toggleItems: Array<{
    key: Extract<NotificationSettingKey, "daily_summary" | "deadline_reminder" | "push_enabled" | "sound_enabled">;
    label: string;
  }> = [
    { key: "daily_summary", label: t('notifications.dailySummary') },
    { key: "deadline_reminder", label: t('notifications.deadlineReminder') },
    { key: "push_enabled", label: t('notifications.mobilePush') },
    { key: "sound_enabled", label: t('notifications.soundVibration') },
  ];

  const saveSettings = async () => {
    if (!user) return;

    setSaving(true);

    await supabase
      .from("notification_settings")
      .update(settings)
      .eq("user_id", user.id);

    setSaving(false);
  };

  const activateDevice = async () => {
    if (!user || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError(false);
    setDeviceMessage("");
    try {
      const result = await activateBadgeDevice(user.id);
      if (!result.preview) setSettings((prev) => ({ ...prev, push_enabled: true }));
      setDeviceReady(true);
      setDeviceMessage(result.preview
        ? "Appareil prêt pour les tests Preview (pas d’activation globale en production)."
        : "Notifications et pastille activées sur cet appareil.");
    } catch (error) {
      setDeviceError(true);
      setDeviceMessage(error instanceof Error ? error.message : "Activation impossible");
    } finally { setDeviceBusy(false); }
  };

  const testDevice = async () => {
    if (!deviceReady || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError(false);
    setDeviceMessage("Test dans quelques secondes. Reviens sur l’écran d’accueil pour voir la pastille.");
    try {
      await sendDeviceBadgeTest(pushMode, testModule);
      setDeviceMessage("Test programmé dans 8 secondes. Reviens à l’écran d’accueil, touche l’alerte pour ouvrir le module, puis marque le test comme lu dans le centre.");
    } catch (error) {
      setDeviceError(true);
      setDeviceMessage(error instanceof Error ? error.message : "Test impossible");
    } finally { setDeviceBusy(false); }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <div className="text-gray-500 text-sm">{t('common.loading')}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white px-6 py-10">

      <h1 className="text-xl font-light tracking-wide mb-10">
        {t('notifications.settingsTitle')}
      </h1>

      <div className="space-y-6 max-w-xl">

        <section className="space-y-3 rounded-2xl border border-sky-300/20 bg-white/5 p-4">
          <h2 className="text-sm font-semibold text-slate-100">Pastille sur l’icône</h2>
          <p className="text-xs leading-relaxed text-slate-400">
            Sur l’app installée, affiche le nombre de notifications non lues. Autorise également les pastilles dans les réglages iOS.
          </p>
          <button type="button" onClick={activateDevice} disabled={deviceBusy}
            className="w-full rounded-xl border border-sky-300/30 bg-sky-400/15 px-4 py-3 text-sm text-sky-100 disabled:opacity-50">
            {deviceReady ? "Vérifier l’activation" : "Activer sur cet appareil"}
          </button>
          <div className="space-y-2 border-t border-white/10 pt-3">
            <h3 className="text-sm font-medium text-slate-100">Contenu des alertes</h3>
            <div className="grid grid-cols-2 gap-2">
              {(["discreet", "detailed"] as const).map(mode => (
                <button key={mode} type="button" aria-pressed={pushMode === mode}
                  onClick={() => void changeMode(mode)} disabled={previewMode === null || modeSaving || deviceBusy}
                  className={`rounded-xl border px-3 py-2 text-sm disabled:opacity-50 ${pushMode === mode ? "border-sky-300/50 bg-sky-400/15 text-sky-100" : "border-white/10 text-slate-300"}`}>
                  {mode === "discreet" ? "Discret" : "Détaillé"}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              {pushMode === "discreet" ? "Message générique sur l’écran verrouillé. Le clic ouvre toujours l’élément concerné si disponible."
                : "Module, objet et contenu de la notification peuvent être visibles sur l’écran verrouillé."}
              {previewMode === true && " Ce réglage de test reste sur cet appareil."}
            </p>
            {modeError && <p role="alert" className="text-xs text-rose-300">{modeError}</p>}
          </div>
          <div className="space-y-2 border-t border-white/10 pt-3">
            <label htmlFor="test-module" className="text-xs text-slate-300">Module à tester</label>
            <select id="test-module" value={testModule} onChange={(event) => setTestModule(event.target.value as DashboardModuleId)}
              disabled={deviceBusy} className="w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm"
              style={{ borderColor: moduleTheme(testModule).accent + "66", color: moduleTheme(testModule).accent }}>
              {DASHBOARD_MODULES.map(module => <option key={module.id} value={module.id}>{MODULE_LABELS[module.id]}</option>)}
            </select>
          </div>
          <button type="button" onClick={testDevice} disabled={!deviceReady || deviceBusy || modeSaving || previewMode === null}
            className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-200 disabled:opacity-50">
            Envoyer une notification de test
          </button>
          {deviceMessage && <p role="status" className={`text-xs leading-relaxed ${deviceError ? "text-rose-300" : "text-slate-300"}`}>{deviceMessage}</p>}
          <Link href="/dashboard/notifications" className="inline-block text-xs text-sky-300 underline underline-offset-4">Ouvrir le centre de notifications</Link>
        </section>

        {/* TOGGLES */}
        {toggleItems.map((item) => (
          <div
            key={item.key}
            className="flex justify-between items-center bg-white/5 p-4 rounded-2xl"
          >
            <span className="text-sm font-light tracking-wide text-gray-200">
              {item.label}
            </span>

            <button
              onClick={() =>
                updateSetting(
                  item.key,
                  !settings[item.key]
                )
              }
              className={`w-12 h-6 flex items-center rounded-full transition ${
                settings[item.key as keyof typeof settings]
                  ? "bg-indigo-600"
                  : "bg-gray-600"
              }`}
            >
              <div
                className={`w-5 h-5 bg-white rounded-full shadow-md transform transition ${
                  settings[item.key as keyof typeof settings]
                    ? "translate-x-6"
                    : "translate-x-1"
                }`}
              />
            </button>
          </div>
        ))}

        {/* HEURE RÉSUMÉ */}
        <div className="bg-white/5 p-4 rounded-2xl">
          <div className="flex justify-between items-center mb-3">
            <span className="text-sm font-light tracking-wide text-gray-200">
              {t('notifications.summaryHour')}
            </span>
          </div>

          <input
            type="number"
            min={0}
            max={23}
            value={settings.summary_hour}
            onChange={(e) =>
              updateSetting("summary_hour", parseInt(e.target.value))
            }
            className="w-24 px-3 py-2 bg-black border border-white/10 rounded-xl text-sm text-white focus:outline-none"
          />
          <span className="text-xs text-gray-500 ml-3">
            {t('notifications.localHour')}
          </span>
        </div>

        {/* SAVE BUTTON */}
        <div className="pt-6">
          <button
            onClick={saveSettings}
            disabled={saving}
            className="px-6 py-2 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-sm font-light tracking-wide shadow-lg shadow-indigo-500/30 hover:scale-105 transition-transform"
          >
            {saving ? t('notifications.saving') : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
