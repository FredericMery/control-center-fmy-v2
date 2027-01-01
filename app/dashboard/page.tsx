"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import styles from "./dashboard-home.module.css";
import { useHomeDisplay } from "./home-display";
import { fitHomeMonogram, homeScenePlacement, homeScenePaintOrder } from "@/lib/identity/homeDisplay";
import { HOME_ARRANGEMENT_METADATA, createHomeContains, homeArrangementPoses, homePosition, positionedTile, projectHomePosition, unprojectHomePosition, moveHomePosition, restoreHomePositions, type HomePositions, type HomeLetter } from "@/lib/identity/homeArrange";
import { useHomeArrangement } from "./use-home-arrangement";
import { firstNameFromMetadata, personalInitial } from "@/lib/identity/personalBrand";
import { homeCanonicalMonogram, isHomeLetterSwipe, roundedHomeStroke, surnameFromMetadata, HOME_MODULE_ORDER, HOME_BOARD_WIDTH, HOME_BOARD_HEIGHT, HOME_STROKE_WIDTH, HOME_ADD_DIAMETER, TILE_PATHS, type HomeTile, type HomePlane, type HomeLetterLayout } from "@/lib/identity/homeLayout";
import { useTaskStore } from "@/store/taskStore";
import { useNotificationStore } from "@/store/notificationStore";
import { MODULE_LABELS } from "@/lib/notifications/presentation";
import { isBudgetOwner } from "@/lib/budget/access";
import { useAuthStore } from "@/store/authStore";
import { getMonthNameFr } from "@/lib/monthHelper";
import { supabase } from "@/lib/supabase/client";
import { getAuthHeaders } from "@/lib/auth/clientSession";
import { useI18n } from "@/components/providers/LanguageProvider";
import {
  DASHBOARD_MODULES,
  DASHBOARD_MODULE_THEMES,
  loadEnabledDashboardModules,
  type DashboardModuleId,
} from "@/lib/modules/dashboardModules";

type AssistantConversation = {
  id: string;
  title: string | null;
  allow_internet: boolean;
  status: string;
  summary: string | null;
  liked: boolean | null;
  ended_at: string | null;
  last_message_at: string;
};

type AssistantMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: string;
};

type DailySuggestion = {
  priority: 'urgent' | 'high' | 'normal' | 'low';
  action: string;
  why: string;
  sender: string;
  email_message_id: string;
};

type AiProposal = {
  id: string;
  priority: 'urgent' | 'high' | 'normal' | 'low';
  action: string;
  why: string;
  sender: string;
  email_message_id: string;
  source_type: string;
  status: string;
  generated_at: string;
  batch_id: string;
};

type SourceEventData = {
  subject: string | null;
  sender_name: string | null;
  sender_email: string | null;
  body_text: string | null;
  received_at: string | null;
  ai_summary: string | null;
  status?: string | null;
  archived?: boolean | null;
};

type SourceMarker = {
  id: string;
  action_type: string;
  action_label: string;
  action_comment: string;
  created_at: string;
};

type SetupCompanyDraft = {
  name: string;
  paymentEmail: string;
  ndfEmail: string;
};

export default function DashboardPage() {
  const { t, language } = useI18n();
  const { mode:homeDisplayMode } = useHomeDisplay();
  const user = useAuthStore((state) => state.user);
  const firstName = firstNameFromMetadata(user?.user_metadata);
  const initial = personalInitial(firstName);
  const surname = surnameFromMetadata(user?.user_metadata);
  const letterLayout = useMemo(() => homeCanonicalMonogram(initial, surname), [initial, surname]);
  const boardWidth = letterLayout.boardWidth || HOME_BOARD_WIDTH;
  const homeTiles = [...letterLayout.tiles, ...(letterLayout.secondary?.tiles || [])];
  const identityStageRef = useRef<HTMLDivElement>(null);
  const [boardSize,setBoardSize] = useState({width:0,height:0});
  useLayoutEffect(() => {
    if (homeDisplayMode !== "personalized") return;
    const stage = identityStageRef.current;
    if (!stage) return;
    const measure = () => {
      const next = fitHomeMonogram(stage.clientWidth,stage.clientHeight,boardWidth,HOME_BOARD_HEIGHT);
      setBoardSize(old => old.width===next.width && old.height===next.height ? old : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [homeDisplayMode,boardWidth]);
  const [surnameInFront, setSurnameInFront] = useState(false);
  const depthSwap = letterLayout.surnameFront;
  const activeDepth = surnameInFront ? depthSwap : letterLayout.firstFront;
  const arrangementSignature = initial+":"+(letterLayout.secondary?.initial??"");
  const arrangement = useHomeArrangement(user?.id,arrangementSignature,user?.user_metadata?.[HOME_ARRANGEMENT_METADATA]);
  const arrangementPoses = useMemo(()=>homeArrangementPoses(letterLayout),[letterLayout]);
  const containsHome = useMemo(()=>createHomeContains(letterLayout),[letterLayout]);
  const [arranging,setArranging] = useState(false);
  const arrangingRef = useRef(false);
  const [arrangePreview,setArrangePreview] = useState<HomePositions|null>(null);
  const [draggingTool,setDraggingTool] = useState<string|null>(null);
  const arrangeGesture = useRef<{
    id:string;pointerId:number;startX:number;startY:number;offsetX:number;offsetY:number;
    snapshot:HomePositions;latest:HomePositions|null;dragging:boolean;timer:ReturnType<typeof setTimeout>|null;
  }|null>(null);
  useEffect(()=>{
    arrangingRef.current=false;setArranging(false);setArrangePreview(null);setDraggingTool(null);
    return ()=>{if(arrangeGesture.current?.timer)clearTimeout(arrangeGesture.current.timer);arrangeGesture.current=null;};
  },[user?.id,arrangementSignature,homeDisplayMode]);
  const homeSwipeStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressHomeClickUntil = useRef(0);
  const swapHomeLetters = () => {
    if (!depthSwap) return;
    setSurnameInFront(value => !value);
  };
  useEffect(() => {
    setSurnameInFront(false);
  }, [initial, surname]);

  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolQuery, setToolQuery] = useState("");
  const closeTools = () => { setToolsOpen(false); setToolQuery(""); };
  useEffect(() => {
    if (!toolsOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setToolsOpen(false); setToolQuery(""); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toolsOpen]);
  const { tasks, fetchTasks } = useTaskStore();
  const notificationAccount = useNotificationStore(state => state.accountId);
  const notificationReady = useNotificationStore(state => state.ready);
  const moduleNotifications = useNotificationStore(state => state.moduleCounts);
  const unreadNotifications = useNotificationStore(state => state.unreadCount);
  const countsAvailable = notificationAccount === user?.id && notificationReady;
  const totalNotifications = countsAvailable ? unreadNotifications : 0;
  const [visionCountMonth, setVisionCountMonth] = useState(0);
  const [activeMemoryCount, setActiveMemoryCount] = useState(0);
  const [enabledModules, setEnabledModules] = useState<DashboardModuleId[]>([]);
  const [recentMemoryItems, setRecentMemoryItems] = useState<Array<{
    id: string;
    item_title: string;
    created_at: string;
    section_id: string;
    section_name: string;
  }>>([]);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const swipeStartRef = useRef<{ id: string; x: number } | null>(null);
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantAllowInternet, setAssistantAllowInternet] = useState(false);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantConversations, setAssistantConversations] = useState<AssistantConversation[]>([]);
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [assistantConversationId, setAssistantConversationId] = useState<string | null>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantFinalizing, setAssistantFinalizing] = useState(false);
  const [assistantRatingLoading, setAssistantRatingLoading] = useState(false);
  const [assistantShowFeedback, setAssistantShowFeedback] = useState(false);
  const [assistantSaveProgress, setAssistantSaveProgress] = useState(0);
  const [assistantFlowStatus, setAssistantFlowStatus] = useState<string | null>(null);
  const [assistantListening, setAssistantListening] = useState(false);
  const [assistantVoiceConversationMode, setAssistantVoiceConversationMode] = useState(false);
  const [assistantModalOpen, setAssistantModalOpen] = useState(false);
  const [assistantSidebarOpen, setAssistantSidebarOpen] = useState(false);
  const [assistantName, setAssistantName] = useState('Assistant');
  const [assistantVoices, setAssistantVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [assistantVoiceName, setAssistantVoiceName] = useState('');
  const [assistantVoiceRate, setAssistantVoiceRate] = useState(1);
  const [assistantVoicePitch, setAssistantVoicePitch] = useState(1);
  const [assistantVoiceVolume, setAssistantVoiceVolume] = useState(1);
  const [assistantVoiceLang, setAssistantVoiceLang] = useState<'auto' | 'fr-FR' | 'en-US' | 'es-ES'>('auto');
  const [assistantAutoRead, setAssistantAutoRead] = useState(false);
  const [assistantSummaryModalOpen, setAssistantSummaryModalOpen] = useState(false);
  const [assistantSummaryPreview, setAssistantSummaryPreview] = useState<string | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  useEffect(() => { setQuickCreateOpen(false); }, [homeDisplayMode]);
  useEffect(() => {
    if (!quickCreateOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setQuickCreateOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [quickCreateOpen]);

  // — Propositions IA
  const [proposals, setProposals] = useState<AiProposal[]>([]);
  const [proposalsLoading, setProposalsLoading] = useState(false);
  const [proposalsGeneratedAt, setProposalsGeneratedAt] = useState<string | null>(null);
  const [proposalsSummary, setProposalsSummary] = useState('');
  const [proposalsError, setProposalsError] = useState<string | null>(null);
  const [validatingProposalId, setValidatingProposalId] = useState<string | null>(null);
  const [validatingAllProposals, setValidatingAllProposals] = useState(false);
  const [propositionsOpen, setPropositionsOpen] = useState(false);
  // — Code mise à jour IA
  const [updateCodeOpen, setUpdateCodeOpen] = useState(false);
  const [updateCodeInput, setUpdateCodeInput] = useState('');
  const [updateCodeLoading, setUpdateCodeLoading] = useState(false);
  // — Feedback proposition (corriger / annuler / classer)
  const [proposalActionOpen, setProposalActionOpen] = useState(false);
  const [proposalActionType, setProposalActionType] = useState<'correct' | 'cancel' | 'classify'>('correct');
  const [proposalActionComment, setProposalActionComment] = useState('');
  const [proposalActionCorrected, setProposalActionCorrected] = useState('');
  const [proposalActionTarget, setProposalActionTarget] = useState<AiProposal | null>(null);
  const [proposalActionLoading, setProposalActionLoading] = useState(false);
  // — Guide animation
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideLoading, setGuideLoading] = useState(false);
  const [guideText, setGuideText] = useState('');
  // — Événement source d'une proposition
  const [sourceEventOpen, setSourceEventOpen] = useState(false);
  const [sourceEventData, setSourceEventData] = useState<SourceEventData | null>(null);
  const [sourceEventLoading, setSourceEventLoading] = useState(false);
  const [sourceEventMarkers, setSourceEventMarkers] = useState<SourceMarker[]>([]);
  const [processedEmailsCount, setProcessedEmailsCount] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupCompanyCount, setSetupCompanyCount] = useState(1);
  const [setupCompanies, setSetupCompanies] = useState<SetupCompanyDraft[]>([{ name: '', paymentEmail: '', ndfEmail: '' }]);
  const [setupSaving, setSetupSaving] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupSuccess, setSetupSuccess] = useState<string | null>(null);
  const [autoLearnLoading, setAutoLearnLoading] = useState(false);
  const [autoLearnStatus, setAutoLearnStatus] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastAutoReadMessageIdRef = useRef<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const monthName =
    language === "fr"
      ? getMonthNameFr()
      : new Intl.DateTimeFormat(language, { month: "long" }).format(new Date());

  useEffect(() => {
    if (user) {
      fetchTasks();
    }
  }, [user]);

  useEffect(() => {
    setEnabledModules(loadEnabledDashboardModules());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const synth = window.speechSynthesis;
    const preferredLang = language === 'en' ? 'en' : language === 'es' ? 'es' : 'fr';

    const loadVoices = () => {
      const voices = synth.getVoices();
      setAssistantVoices(voices);

      setAssistantVoiceName((prev) => {
        if (prev && voices.some((voice) => voice.name === prev)) return prev;

        const preferred = voices.find((voice) => voice.lang.toLowerCase().startsWith(preferredLang));
        return preferred?.name || voices[0]?.name || '';
      });
    };

    loadVoices();
    synth.addEventListener?.('voiceschanged', loadVoices);

    return () => {
      synth.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [language]);

  useEffect(() => {
    if (!user) return;

    const loadConversations = async () => {
      try {
        const response = await fetch("/api/dashboard/assistant", {
          headers: await getAuthHeaders(false),
        });
        const json = await response.json();
        if (!response.ok) return;

        const conversations = (json.conversations || []) as AssistantConversation[];
        setAssistantConversations(conversations);
      } catch {
        // Non bloquant
      }
    };

    loadConversations();
  }, [user]);

  // Charge les propositions depuis la DB et auto-génère si besoin (toutes les 2h, 8h-18h)
  useEffect(() => {
    if (!user) return;

    const loadProposals = async () => {
      setProposalsLoading(true);
      setProposalsError(null);
      try {
        const res = await fetch('/api/email/proposals', {
          headers: await getAuthHeaders(false),
        });
        const json = (await res.json().catch(() => ({}))) as {
          proposals?: AiProposal[];
          generated_at?: string;
          error?: string;
        };
        if (!res.ok) {
          setProposalsError(json.error || 'Impossible de charger les propositions.');
          return;
        }
        const sorted = [...(json.proposals || [])].sort(
          (a, b) => proposalPriorityWeight(b.priority) - proposalPriorityWeight(a.priority)
        );
        setProposals(sorted.filter((p) => p.status === 'pending'));
        setProposalsGeneratedAt(json.generated_at || null);
      } catch {
        setProposalsError('Erreur reseau lors du chargement des propositions.');
      } finally {
        setProposalsLoading(false);
      }
    };

    const autoGenerate = async () => {
      try {
        const res = await fetch('/api/email/proposals', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ mode: 'auto' }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          proposals?: AiProposal[];
          summary?: string;
          generated_at?: string;
          error?: string;
        };
        if (!res.ok) return;
        const sorted = [...(json.proposals || [])].sort(
          (a, b) => proposalPriorityWeight(b.priority) - proposalPriorityWeight(a.priority)
        );
        setProposals(sorted.filter((p) => p.status === 'pending'));
        setProposalsSummary(String(json.summary || ''));
        setProposalsGeneratedAt(json.generated_at || null);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('ai-proposals-last-gen', new Date().toISOString());
        }
      } catch {
        // Silencieux
      }
    };

    // Charge d'abord les données existantes
    loadProposals().then(() => {
      if (typeof window === 'undefined') return;
      const now = new Date();
      const hour = now.getHours();
      if (hour < 8 || hour >= 18) return;
      const lastGenStr = window.localStorage.getItem('ai-proposals-last-gen');
      if (!lastGenStr) {
        autoGenerate();
        return;
      }
      const diffHours = (now.getTime() - new Date(lastGenStr).getTime()) / (1000 * 60 * 60);
      if (diffHours >= 2) autoGenerate();
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const loadAssistantSettings = async () => {
      const readLocalVoiceSettings = () => {
        if (typeof window === 'undefined') return null;
        try {
          const raw = window.localStorage.getItem('assistant_voice_settings');
          if (!raw) return null;
          return JSON.parse(raw) as {
            voiceName?: string;
            rate?: number;
            pitch?: number;
            volume?: number;
            lang?: 'auto' | 'fr-FR' | 'en-US' | 'es-ES';
            autoRead?: boolean;
          };
        } catch {
          return null;
        }
      };

      const { data } = await supabase
        .from('user_ai_settings')
        .select('assistant_name,assistant_voice_name,assistant_voice_rate,assistant_voice_pitch,assistant_voice_volume,assistant_voice_lang,assistant_auto_read')
        .eq('user_id', user.id)
        .maybeSingle();

      const name = String(data?.assistant_name || 'Assistant').trim();
      setAssistantName(name || 'Assistant');
      const persistedVoiceName = String(data?.assistant_voice_name || '').trim();
      if (persistedVoiceName) {
        setAssistantVoiceName(persistedVoiceName);
      }
      setAssistantVoiceRate(Number.isFinite(Number(data?.assistant_voice_rate)) ? Number(data?.assistant_voice_rate) : 1);
      setAssistantVoicePitch(Number.isFinite(Number(data?.assistant_voice_pitch)) ? Number(data?.assistant_voice_pitch) : 1);
      setAssistantVoiceVolume(Number.isFinite(Number(data?.assistant_voice_volume)) ? Number(data?.assistant_voice_volume) : 1);
      const dbVoiceLang = String(data?.assistant_voice_lang || 'auto');
      setAssistantVoiceLang(dbVoiceLang === 'fr-FR' || dbVoiceLang === 'en-US' || dbVoiceLang === 'es-ES' ? dbVoiceLang : 'auto');
      setAssistantAutoRead(Boolean(data?.assistant_auto_read));

      if (!data?.assistant_voice_name && !data?.assistant_voice_rate && !data?.assistant_voice_pitch && !data?.assistant_voice_volume) {
        const local = readLocalVoiceSettings();
        if (local) {
          setAssistantVoiceName(String(local.voiceName || '').trim());
          setAssistantVoiceRate(Number.isFinite(Number(local.rate)) ? Number(local.rate) : 1);
          setAssistantVoicePitch(Number.isFinite(Number(local.pitch)) ? Number(local.pitch) : 1);
          setAssistantVoiceVolume(Number.isFinite(Number(local.volume)) ? Number(local.volume) : 1);
          const lang = local.lang;
          setAssistantVoiceLang(lang === 'fr-FR' || lang === 'en-US' || lang === 'es-ES' ? lang : 'auto');
          setAssistantAutoRead(Boolean(local.autoRead));
        }
      }
    };

    loadAssistantSettings();
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const loadProcessedEmailKpi = async () => {
      const { count } = await supabase
        .from('email_messages')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('archived', true)
        .is('deleted_at', null);

      setProcessedEmailsCount(count || 0);
    };

    loadProcessedEmailKpi();
  }, [user]);

  useEffect(() => {
    if (!assistantConversationId || !user) return;

    const loadMessages = async () => {
      try {
        const response = await fetch(`/api/dashboard/assistant?conversationId=${assistantConversationId}`, {
          headers: await getAuthHeaders(false),
        });
        const json = await response.json();
        if (!response.ok) return;

        setAssistantMessages((json.messages || []) as AssistantMessage[]);
        if (json.conversation) {
          setAssistantAllowInternet(Boolean(json.conversation.allow_internet));
        }
      } catch {
        // Non bloquant
      }
    };

    loadMessages();
  }, [assistantConversationId, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [assistantMessages.length]);

  useEffect(() => {
    const fetchMonthlyStats = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          console.error("Erreur récupération session:", error);
          return;
        }

        const token = data.session?.access_token;
        if (!token) return;

        const response = await fetch('/api/tracking/monthly-stats', {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          setVisionCountMonth(data.stats.google_vision || 0);
        }
      } catch (error) {
        console.error('Erreur récupération stats mois:', error);
      }
    };

    if (user) {
      fetchMonthlyStats();
    }
  }, [user]);

  useEffect(() => {
    const fetchRecentMemoryItems = async () => {
      if (!user) return;

      const [{ data: sectionRows, error: sectionsError }, { data: itemRows, error: itemsError }] = await Promise.all([
        supabase
          .from('memory_sections')
          .select('id, section_name')
          .eq('user_id', user.id),
        supabase
          .from('memory_items')
          .select('id, item_title, created_at, section_id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(6),
      ]);

      if (sectionsError || itemsError) {
        console.error('Erreur chargement entrees memoire dashboard:', sectionsError || itemsError);
        return;
      }

      const sectionNameById = new Map((sectionRows || []).map((row) => [row.id, row.section_name || 'Memoire']));
      const merged = (itemRows || [])
        .filter((row) => sectionNameById.has(row.section_id))
        .map((row) => ({
          ...row,
          section_name: sectionNameById.get(row.section_id) || 'Memoire',
        }));

      setRecentMemoryItems(merged);
    };

    fetchRecentMemoryItems();
  }, [user, tasks.length]);

  useEffect(() => {
    const fetchMemoryCount = async () => {
      if (!user) return;

      const { count } = await supabase
        .from('memories')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id);

      setActiveMemoryCount(count || 0);
    };

    fetchMemoryCount();
  }, [user, recentMemoryItems.length]);

  const proTodoCount = useMemo(
    () => tasks.filter(t => t.type === "pro" && t.status === "todo" && !t.archived).length,
    [tasks]
  );

  const persoTodoCount = useMemo(
    () => tasks.filter(t => t.type === "perso" && t.status === "todo" && !t.archived).length,
    [tasks]
  );

  const todayDoneCount = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return tasks.filter(t => {
      if (t.status !== "done" || !t.created_at) return false;
      const createdDate = new Date(t.created_at);
      createdDate.setHours(0, 0, 0, 0);
      return createdDate.getTime() === today.getTime();
    }).length;
  }, [tasks]);

  const cards = useMemo(() => {
    const enabled = new Set(enabledModules);
    const selected = DASHBOARD_MODULES.filter((module) => enabled.has(module.id));
    return selected.length > 0 ? selected : DASHBOARD_MODULES;
  }, [enabledModules]);


  const isNewcomer = useMemo(
    () => assistantConversations.length === 0 && tasks.length === 0 && activeMemoryCount === 0,
    [assistantConversations.length, tasks.length, activeMemoryCount]
  );

  const displayName = useMemo(() => {
    const mail = user?.email || "";
    const local = mail.split("@")[0] || "";
    if (!local) return "Pose ta question";
    const pretty = local.replace(/[._-]+/g, " ").trim();
    return `${pretty.charAt(0).toUpperCase()}${pretty.slice(1)} pose ta question...`;
  }, [user?.email]);

  const userLabel = useMemo(() => {
    const mail = user?.email || "";
    const local = mail.split("@")[0] || "user";
    const pretty = local.replace(/[._-]+/g, " ").trim() || "user";
    return `[${pretty}]`;
  }, [user?.email]);

  const selectedConversation = useMemo(() => {
    if (!assistantConversationId) return null;
    return assistantConversations.find((entry) => entry.id === assistantConversationId) || null;
  }, [assistantConversations, assistantConversationId]);

  const formatRelativeDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(language, { day: '2-digit', month: 'short' }).format(date);
  };

  const formatChatDayLabel = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
    const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
    if (key === todayKey) return 'Aujourd hui';
    if (key === yesterdayKey) return 'Hier';
    return new Intl.DateTimeFormat(language, { weekday: 'short', day: '2-digit', month: 'short' }).format(date);
  };

  const assistantQuickPrompts = useMemo(
    () => [
      'Priorise ma journee en 3 actions.',
      'Que dois-je traiter en premier ?',
      'Resume mes urgences de ce matin.',
      'Prepare un plan d execution simple.',
    ],
    []
  );

  const getModuleBadge = (moduleId: DashboardModuleId) => {
    if (moduleId === 'pro') return { value: proTodoCount, label: t('dashboard.proToLaunch') };
    if (moduleId === 'perso') return { value: persoTodoCount, label: t('dashboard.persoToLaunch') };
    if (moduleId === 'memoire') return { value: activeMemoryCount, label: t('dashboard.activeMemories') };
    if (moduleId === 'courrier') return { value: '📬', label: 'Gestionnaire courrier' };
    if (moduleId === 'emails') return { value: 'IA', label: 'Traitement et reponses emails' };
    if (moduleId === 'planning') return { value: 'IA', label: 'Planification intelligente' };
    return { value: visionCountMonth, label: t('dashboard.visionCalls', { month: monthName }) };
  };

  const themedStats = useMemo(() => {
    const activeTasks = tasks.filter((task) => !task.archived).length;
    const archivedTasks = tasks.filter((task) => task.archived).length;
    const doneTasks = tasks.filter((task) => task.status === 'done' && !task.archived).length;
    const progress = activeTasks > 0 ? Math.round((doneTasks / activeTasks) * 100) : 0;
    const enabledCount = cards.length;

    return [
      {
        id: 'tasks',
        title: 'Taches',
        icon: '✅',
        accent: 'border-cyan-300/25 bg-cyan-500/10',
        stats: [
          { label: 'Actives', value: String(activeTasks) },
          { label: 'Done', value: String(doneTasks) },
          { label: 'Archives', value: String(archivedTasks) },
          { label: 'Progression', value: `${progress}%` },
          { label: 'Pro todo', value: String(proTodoCount) },
          { label: 'Perso todo', value: String(persoTodoCount) },
          { label: 'Done today', value: String(todayDoneCount) },
        ],
      },
      {
        id: 'memory',
        title: 'Memoire',
        icon: '📚',
        accent: 'border-emerald-300/25 bg-emerald-500/10',
        stats: [
          { label: 'Memoires actives', value: String(activeMemoryCount) },
          { label: 'Entrees recentes', value: String(recentMemoryItems.length) },
          {
            label: 'Section recente',
            value: recentMemoryItems[0]?.section_name ? String(recentMemoryItems[0].section_name) : 'Aucune',
          },
        ],
      },
      {
        id: 'automation',
        title: 'IA & Automations',
        icon: '🧠',
        accent: 'border-fuchsia-300/25 bg-fuchsia-500/10',
        stats: [
          { label: `Vision (${monthName})`, value: String(visionCountMonth) },
          { label: 'Conversations IA', value: String(assistantConversations.length) },
          { label: 'Emails traites', value: String(processedEmailsCount) },
          {
            label: 'Conversations ouvertes',
            value: String(assistantConversations.filter((entry) => entry.status !== 'closed').length),
          },
          {
            label: 'Conversations cloturees',
            value: String(assistantConversations.filter((entry) => entry.status === 'closed').length),
          },
        ],
      },
      {
        id: 'modules',
        title: 'Modules',
        icon: '🧩',
        accent: 'border-amber-300/25 bg-amber-500/10',
        stats: [
          { label: 'Modules visibles', value: String(enabledCount) },
          { label: 'Total modules', value: String(DASHBOARD_MODULES.length) },
          {
            label: 'Couverture',
            value: `${Math.round((enabledCount / Math.max(1, DASHBOARD_MODULES.length)) * 100)}%`,
          },
          {
            label: 'Dernier module',
            value: cards[cards.length - 1]?.title ? String(cards[cards.length - 1].title) : 'N/A',
          },
        ],
      },
    ] as const;
  }, [
    tasks,
    cards,
    proTodoCount,
    persoTodoCount,
    todayDoneCount,
    activeMemoryCount,
    recentMemoryItems,
    visionCountMonth,
    assistantConversations,
    processedEmailsCount,
    monthName,
  ]);

  const resetSwipe = (id: string) => {
    setSwipeOffsets((prev) => ({ ...prev, [id]: 0 }));
  };

  const onSwipeStart = (id: string, x: number) => {
    swipeStartRef.current = { id, x };
    if (armedDeleteId && armedDeleteId !== id) {
      setArmedDeleteId(null);
    }
  };

  const onSwipeMove = (id: string, x: number) => {
    if (!swipeStartRef.current || swipeStartRef.current.id !== id) return;
    const delta = x - swipeStartRef.current.x;
    const next = Math.min(0, Math.max(-112, delta));
    setSwipeOffsets((prev) => ({ ...prev, [id]: next }));
  };

  const onSwipeEnd = (id: string) => {
    const currentOffset = swipeOffsets[id] || 0;
    if (currentOffset <= -72) {
      setArmedDeleteId(id);
      setSwipeOffsets((prev) => ({ ...prev, [id]: -96 }));
    } else {
      if (armedDeleteId === id) {
        setArmedDeleteId(null);
      }
      resetSwipe(id);
    }
    swipeStartRef.current = null;
  };

  const deleteRecentMemoryItem = async (itemId: string) => {
    if (!user) return;

    const { error } = await supabase
      .from('memory_items')
      .delete()
      .eq('id', itemId)
      .eq('user_id', user.id);

    if (error) {
      console.error('Erreur suppression entree memoire:', error);
      return;
    }

    setRecentMemoryItems((prev) => prev.filter((entry) => entry.id !== itemId));
    setArmedDeleteId(null);
  };

  const speakText = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    const selectedVoice = assistantVoices.find((voice) => voice.name === assistantVoiceName);
    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }
    utterance.lang = selectedVoice?.lang || (assistantVoiceLang === 'auto' ? (language === "en" ? "en-US" : language === "es" ? "es-ES" : "fr-FR") : assistantVoiceLang);
    utterance.rate = Math.min(2, Math.max(0.5, assistantVoiceRate));
    utterance.pitch = Math.min(2, Math.max(0, assistantVoicePitch));
    utterance.volume = Math.min(1, Math.max(0, assistantVoiceVolume));
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    if (!assistantAutoRead || assistantMessages.length === 0) return;
    const lastMessage = assistantMessages[assistantMessages.length - 1];
    if (!lastMessage || lastMessage.role !== 'assistant') return;
    if (lastAutoReadMessageIdRef.current === lastMessage.id) return;
    lastAutoReadMessageIdRef.current = lastMessage.id;
    speakText(lastMessage.content);
  }, [assistantMessages, assistantAutoRead]);

  useEffect(() => {
    if (!assistantVoiceConversationMode) return;
    if (!assistantModalOpen) return;
    if (assistantLoading) return;
    if (assistantShowFeedback) return;
    if (assistantListening) return;

    const timer = window.setTimeout(() => {
      startVoiceInput();
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [assistantVoiceConversationMode, assistantModalOpen, assistantLoading, assistantShowFeedback, assistantListening]);

  const startVoiceInput = () => {
    if (typeof window === "undefined") return;
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) {
      setAssistantError("La reconnaissance vocale n est pas disponible sur cet appareil.");
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore stale recognition instance cleanup errors.
      }
      recognitionRef.current = null;
    }

    const recognition = new Ctor();
    recognition.lang = assistantVoiceLang === 'auto'
      ? (language === "en" ? "en-US" : language === "es" ? "es-ES" : "fr-FR")
      : assistantVoiceLang;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setAssistantError(null);
      setAssistantListening(true);
    };
    recognition.onend = () => {
      setAssistantListening(false);
      recognitionRef.current = null;
    };
    recognition.onerror = (event: any) => {
      setAssistantListening(false);
      setAssistantError(`Micro indisponible: ${event?.error || 'erreur inconnue'}.`);
      recognitionRef.current = null;
    };
    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      setAssistantQuestion(transcript.trim());

      if (assistantVoiceConversationMode && !assistantLoading) {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }

        const message = finalTranscript.trim();
        if (message) {
          stopVoiceInput();
          void askAssistant(message);
        }
      }
    };

    try {
      recognition.start();
    } catch {
      setAssistantListening(false);
      setAssistantError('Impossible de lancer le micro. Autorise la permission microphone et reessaie.');
      recognitionRef.current = null;
    }
  };

  const stopVoiceInput = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setAssistantListening(false);
  };

  const closeAssistantModal = () => {
    stopVoiceInput();
    setAssistantVoiceConversationMode(false);
    setAssistantModalOpen(false);
    setAssistantSidebarOpen(false);
    setAssistantSummaryModalOpen(false);
    setAssistantSummaryPreview(null);
    setAssistantShowFeedback(false);
    setAssistantSaveProgress(0);
    setAssistantFlowStatus(null);
  };

  const openAssistantModal = () => {
    setAssistantModalOpen(true);
    setAssistantSidebarOpen(false);
    setAssistantConversationId(null);
    setAssistantMessages([]);
    setAssistantQuestion('');
    setAssistantError(null);
    setAssistantSummaryModalOpen(false);
    setAssistantSummaryPreview(null);
    setAssistantShowFeedback(false);
    setAssistantSaveProgress(0);
    setAssistantFlowStatus(null);
  };

  const openAssistantWithVoice = () => {
    openAssistantModal();
    setAssistantVoiceConversationMode(true);
    window.setTimeout(() => {
      startVoiceInput();
    }, 140);
  };

  // openOnboardingShowcase est défini plus bas comme alias de openGuide

  const resizeSetupCompanies = (count: number) => {
    const safeCount = Math.min(8, Math.max(1, count));
    setSetupCompanyCount(safeCount);
    setSetupCompanies((prev) => {
      const next = [...prev];
      while (next.length < safeCount) {
        next.push({ name: '', paymentEmail: '', ndfEmail: '' });
      }
      return next.slice(0, safeCount);
    });
  };

  const updateSetupCompany = (index: number, field: keyof SetupCompanyDraft, value: string) => {
    setSetupCompanies((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const runSetupWizard = async () => {
    const companies = setupCompanies
      .map((company) => ({
        name: company.name.trim(),
        paymentEmail: company.paymentEmail.trim(),
        ndfEmail: company.ndfEmail.trim(),
      }))
      .filter((company) => company.name && company.paymentEmail && company.ndfEmail);

    if (companies.length === 0) {
      setSetupError('Ajoute au moins une societe complete (nom + justificatifs + NDF).');
      return;
    }

    setSetupSaving(true);
    setSetupError(null);
    setSetupSuccess(null);

    try {
      const recipientIdsByPaymentEmail = new Map<string, string[]>();
      const recipientIdsByNdfEmail = new Map<string, string[]>();
      const allPaymentEmails: string[] = [];
      const allNdfEmails: string[] = [];

      for (const company of companies) {
        const createRecipientResponse = await fetch('/api/settings/expense-recipients', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(await getAuthHeaders()),
          },
          body: JSON.stringify({ name: company.name, destination: company.paymentEmail }),
        });

        const recipientJson = (await createRecipientResponse.json().catch(() => ({}))) as {
          error?: string;
          recipient?: { id?: string };
        };

        if (!createRecipientResponse.ok || !recipientJson.recipient?.id) {
          throw new Error(recipientJson.error || `Erreur creation societe ${company.name}`);
        }

        const recipientId = String(recipientJson.recipient.id);

        const paymentKey = company.paymentEmail.toLowerCase();
        const ndfKey = company.ndfEmail.toLowerCase();

        allPaymentEmails.push(company.paymentEmail);
        allNdfEmails.push(company.ndfEmail);

        recipientIdsByPaymentEmail.set(paymentKey, [
          ...(recipientIdsByPaymentEmail.get(paymentKey) || []),
          recipientId,
        ]);
        recipientIdsByNdfEmail.set(ndfKey, [
          ...(recipientIdsByNdfEmail.get(ndfKey) || []),
          recipientId,
        ]);
      }

      const paymentEmailList = uniqueNormalizedEmails(allPaymentEmails);
      const ndfEmailList = uniqueNormalizedEmails(allNdfEmails);

      const [saveFactureResponse, saveNdfResponse] = await Promise.all([
        fetch('/api/settings/emails', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(await getAuthHeaders()),
          },
          body: JSON.stringify({ type: 'facture', email: paymentEmailList.join(', ') }),
        }),
        fetch('/api/settings/emails', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(await getAuthHeaders()),
          },
          body: JSON.stringify({ type: 'ndf', email: ndfEmailList.join(', ') }),
        }),
      ]);

      const saveFactureJson = (await saveFactureResponse.json().catch(() => ({}))) as { error?: string };
      const saveNdfJson = (await saveNdfResponse.json().catch(() => ({}))) as { error?: string };
      if (!saveFactureResponse.ok) throw new Error(saveFactureJson.error || 'Erreur sauvegarde emails justificatifs');
      if (!saveNdfResponse.ok) throw new Error(saveNdfJson.error || 'Erreur sauvegarde emails NDF');

      const factureLinksPayload = paymentEmailList.map((email) => ({
        email,
        companyRecipientIds: uniqueNormalizedEmails(recipientIdsByPaymentEmail.get(email.toLowerCase()) || []),
      }));

      const ndfLinksPayload = ndfEmailList.map((email) => ({
        email,
        companyRecipientIds: uniqueNormalizedEmails(recipientIdsByNdfEmail.get(email.toLowerCase()) || []),
      }));

      const [saveFactureLinksResponse, saveNdfLinksResponse] = await Promise.all([
        fetch('/api/settings/email-company-links', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(await getAuthHeaders()),
          },
          body: JSON.stringify({ type: 'facture', links: factureLinksPayload }),
        }),
        fetch('/api/settings/email-company-links', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(await getAuthHeaders()),
          },
          body: JSON.stringify({ type: 'ndf', links: ndfLinksPayload }),
        }),
      ]);

      const saveFactureLinksJson = (await saveFactureLinksResponse.json().catch(() => ({}))) as { error?: string };
      const saveNdfLinksJson = (await saveNdfLinksResponse.json().catch(() => ({}))) as { error?: string };
      if (!saveFactureLinksResponse.ok) throw new Error(saveFactureLinksJson.error || 'Erreur liens societes justificatifs');
      if (!saveNdfLinksResponse.ok) throw new Error(saveNdfLinksJson.error || 'Erreur liens societes NDF');

      setSetupSuccess('Parametrage termine. L assistant est pret avec tes societes et tes destinataires.');
      setSetupOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur parametrage guide.';
      setSetupError(message);
    } finally {
      setSetupSaving(false);
    }
  };

  const runAutoLearning = async (source: 'auto' | 'manual') => {
    if (autoLearnLoading) return;

    setAutoLearnLoading(true);
    setAutoLearnStatus(null);

    try {
      const response = await fetch('/api/settings/email-ai-rules/learn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getAuthHeaders()),
        },
        body: JSON.stringify({ apply: true, maxSamples: 80 }),
      });

      const json = (await response.json().catch(() => ({}))) as { summary?: string; error?: string; editedSamples?: number };

      if (!response.ok) {
        setAutoLearnStatus(json.error || 'Auto-apprentissage indisponible.');
        return;
      }

      const summary = String(json.summary || 'Regles mises a jour.');
      setAutoLearnStatus(
        source === 'auto'
          ? `Auto-apprentissage execute: ${summary}`
          : `Apprentissage lance: ${summary}`
      );

      if (typeof window !== 'undefined') {
        window.localStorage.setItem('email-ai-auto-learn-last-day', dayKey(new Date()));
      }
    } catch {
      setAutoLearnStatus('Erreur reseau auto-apprentissage.');
    } finally {
      setAutoLearnLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    if (typeof window === 'undefined') return;

    const today = dayKey(new Date());
    const alreadyDone = window.localStorage.getItem('email-ai-auto-learn-last-day');
    if (alreadyDone === today) return;

    runAutoLearning('auto');
  }, [user]);

  const openConversation = (conversation: AssistantConversation) => {
    setAssistantConversationId(conversation.id);
    setAssistantSidebarOpen(false);
    setAssistantAllowInternet(Boolean(conversation.allow_internet));
    setAssistantError(null);
    if (conversation.summary) {
      setAssistantSummaryPreview(conversation.summary);
      setAssistantSummaryModalOpen(true);
    } else {
      setAssistantSummaryPreview(null);
      setAssistantSummaryModalOpen(false);
    }
    setAssistantShowFeedback(false);
    setAssistantSaveProgress(0);
    setAssistantFlowStatus(null);
  };

  const askAssistant = async (questionOverride?: string) => {
    const question = (questionOverride ?? assistantQuestion).trim();
    if (!question || assistantLoading) return;
    const targetConversationId = selectedConversation?.status === 'closed' ? null : assistantConversationId;

    setAssistantError(null);
    setAssistantShowFeedback(false);
    setAssistantFlowStatus(null);
    setAssistantLoading(true);

    try {
      const response = await fetch("/api/dashboard/assistant", {
        method: "POST",
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          action: "ask",
          question,
          allowInternet: assistantAllowInternet,
          conversationId: targetConversationId,
        }),
      });

      const json = await response.json();
      if (!response.ok) {
        setAssistantError(json?.error || "Erreur assistant.");
        return;
      }

      setAssistantConversationId(json.conversationId || null);
      setAssistantMessages((json.messages || []) as AssistantMessage[]);
      if (!questionOverride) {
        setAssistantQuestion("");
      } else {
        setAssistantQuestion('');
      }

      const listResponse = await fetch("/api/dashboard/assistant", {
        headers: await getAuthHeaders(false),
      });
      const listJson = await listResponse.json();
      if (listResponse.ok) {
        setAssistantConversations((listJson.conversations || []) as AssistantConversation[]);
      }
    } catch {
      setAssistantError("Erreur reseau assistant.");
    } finally {
      setAssistantLoading(false);
    }
  };

  // Valide une proposition en créant une tâche pro
  const validateProposal = async (proposal: AiProposal) => {
    const emailId = String(proposal.email_message_id || '').trim();
    if (!emailId || validatingProposalId === proposal.id) return;

    setValidatingProposalId(proposal.id);
    setProposalsError(null);

    try {
      const response = await fetch(`/api/email/messages/${emailId}/task`, {
        method: 'POST',
        headers: await getAuthHeaders(),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setProposalsError(json.error || 'Impossible de creer la tache depuis la proposition.');
        return;
      }

      await fetch('/api/email/proposals', {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          proposalId: proposal.id,
          decision: 'validate',
          comment: 'Validation utilisateur',
        }),
      });

      // Retire la proposition validée de la liste
      setProposals((prev) => prev.filter((p) => p.id !== proposal.id));
      await fetchTasks();
      setProcessedEmailsCount((prev) => prev + 1);
    } catch {
      setProposalsError('Erreur reseau pendant la validation.');
    } finally {
      setValidatingProposalId(null);
    }
  };

  const openProposalActionModal = (
    proposal: AiProposal,
    decision: 'correct' | 'cancel' | 'classify'
  ) => {
    setProposalActionTarget(proposal);
    setProposalActionType(decision);
    setProposalActionComment('');
    setProposalActionCorrected(decision === 'correct' ? proposal.action : '');
    setProposalActionOpen(true);
  };

  const submitProposalActionFeedback = async () => {
    if (!proposalActionTarget?.id) return;
    const comment = proposalActionComment.trim();
    if (comment.length < 6) {
      setProposalsError('Ajoute un commentaire (minimum 6 caracteres).');
      return;
    }

    setProposalActionLoading(true);
    setProposalsError(null);
    try {
      const response = await fetch('/api/email/proposals', {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          proposalId: proposalActionTarget.id,
          decision: proposalActionType,
          comment,
          correctedAction: proposalActionType === 'correct' ? proposalActionCorrected.trim() : '',
        }),
      });

      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setProposalsError(json.error || 'Impossible d enregistrer ton retour.');
        return;
      }

      setProposals((prev) => prev.filter((p) => p.id !== proposalActionTarget.id));
      setProposalActionOpen(false);
      setProposalActionTarget(null);
      await fetchTasks();
      if (proposalActionType === 'classify') {
        setProcessedEmailsCount((prev) => prev + 1);
      }
    } catch {
      setProposalsError('Erreur reseau pendant l enregistrement du retour.');
    } finally {
      setProposalActionLoading(false);
    }
  };

  // Valide toutes les propositions en une fois
  const validateAllProposals = async () => {
    const pending = proposals.filter((p) => p.status === 'pending');
    if (pending.length === 0 || validatingAllProposals) return;

    setValidatingAllProposals(true);
    setProposalsError(null);

    const priorities = Array.from(new Set(pending.map((p) => p.priority))).filter(
      (priority): priority is 'urgent' | 'high' | 'normal' | 'low' =>
        ['urgent', 'high', 'normal', 'low'].includes(priority)
    );

    try {
      const response = await fetch('/api/email/summary/daily', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ priorities }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setProposalsError(json.error || 'Impossible de valider toutes les propositions.');
        return;
      }
      setProposals([]);
      await fetchTasks();
    } catch {
      setProposalsError('Erreur reseau pendant la validation globale.');
    } finally {
      setValidatingAllProposals(false);
    }
  };

  // Ouvre la modale de saisie du code securite configure dans Parametres > Mon IA
  const openUpdateCodeModal = () => {
    setUpdateCodeInput('');
    setUpdateCodeOpen(true);
  };

  // Verifie le code securite utilisateur et lance la generation manuelle
  const confirmUpdateCode = async () => {
    if (!updateCodeInput.trim()) return;
    setUpdateCodeOpen(false);
    setUpdateCodeLoading(true);
    setProposalsError(null);
    setProposalsLoading(true);
    try {
      const res = await fetch('/api/email/proposals', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          mode: 'manual',
          securityCode: updateCodeInput.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        proposals?: AiProposal[];
        summary?: string;
        generated_at?: string;
        error?: string;
      };
      if (!res.ok) {
        setProposalsError(json.error || 'Erreur lors de la génération.');
        return;
      }
      const sorted = [...(json.proposals || [])].sort(
        (a, b) => proposalPriorityWeight(b.priority) - proposalPriorityWeight(a.priority)
      );
      setProposals(sorted.filter((p) => p.status === 'pending'));
      setProposalsSummary(String(json.summary || ''));
      setProposalsGeneratedAt(json.generated_at || null);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ai-proposals-last-gen', new Date().toISOString());
      }
    } catch {
      setProposalsError('Erreur reseau lors de la generation.');
    } finally {
      setUpdateCodeLoading(false);
      setProposalsLoading(false);
    }
  };

  // Charge et affiche l'événement source d'une proposition
  const openSourceEvent = async (sourceId: string, sourceType: string) => {
    if (!sourceId) return;
    setSourceEventLoading(true);
    setSourceEventData(null);
    setSourceEventMarkers([]);
    setSourceEventOpen(true);
    try {
      if (sourceType === 'mail' || sourceType === 'courrier') {
        const [sourceRes, markerRes] = await Promise.all([
          fetch(`/api/mail/${sourceId}`, { headers: await getAuthHeaders(false) }),
          fetch(`/api/source-markers?source_type=${encodeURIComponent(sourceType)}&source_id=${encodeURIComponent(sourceId)}`, {
            headers: await getAuthHeaders(false),
          }),
        ]);

        const sourceJson = (await sourceRes.json().catch(() => ({}))) as { item?: any };
        const markerJson = (await markerRes.json().catch(() => ({}))) as { markers?: SourceMarker[] };

        if (sourceRes.ok && sourceJson.item) {
          setSourceEventData({
            subject: String(sourceJson.item.subject || ''),
            sender_name: String(sourceJson.item.sender_name || ''),
            sender_email: String(sourceJson.item.sender_email || ''),
            body_text: String(sourceJson.item.full_text || ''),
            received_at: String(sourceJson.item.received_at || ''),
            ai_summary: String(sourceJson.item.summary || ''),
            status: String(sourceJson.item.status || ''),
          });
        }

        if (markerRes.ok) {
          setSourceEventMarkers(markerJson.markers || []);
        }
        return;
      }

      const [res, markerRes] = await Promise.all([
        fetch(`/api/email/messages/${sourceId}`, {
          headers: await getAuthHeaders(false),
        }),
        fetch(`/api/source-markers?source_type=${encodeURIComponent(sourceType || 'email')}&source_id=${encodeURIComponent(sourceId)}`, {
          headers: await getAuthHeaders(false),
        }),
      ]);

      const json = (await res.json().catch(() => ({}))) as { item?: SourceEventData; error?: string };
      const markerJson = (await markerRes.json().catch(() => ({}))) as { markers?: SourceMarker[] };
      if (res.ok && json.item) setSourceEventData(json.item);
      if (markerRes.ok) setSourceEventMarkers(markerJson.markers || []);
    } catch {
      // Silencieux
    } finally {
      setSourceEventLoading(false);
    }
  };

  // Lance l'animation Guide (présentation de l'app)
  const openGuide = async () => {
    setGuideOpen(true);
    setGuideLoading(true);
    setGuideText('');
    try {
      const response = await fetch('/api/dashboard/assistant', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ action: 'onboarding_showcase' }),
      });
      const json = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) {
        setGuideText(json.error || 'Impossible de lancer la presentation.');
        return;
      }
      setGuideText(String(json.message || 'Presentation indisponible.'));
      speakText(String(json.message || ''));
    } catch {
      setGuideText('Erreur reseau pendant la presentation.');
    } finally {
      setGuideLoading(false);
    }
  };

  const closeConversation = async () => {
    if (!assistantConversationId || assistantFinalizing) return;

    setAssistantFinalizing(true);
    setAssistantError(null);
    try {
      const response = await fetch("/api/dashboard/assistant", {
        method: "POST",
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          action: "close",
          conversationId: assistantConversationId,
        }),
      });
      const json = await response.json();
      if (!response.ok) {
        setAssistantError(json?.error || "Cloture impossible.");
        return;
      }

      const listResponse = await fetch('/api/dashboard/assistant', {
        headers: await getAuthHeaders(false),
      });
      const listJson = await listResponse.json();
      if (listResponse.ok) {
        setAssistantConversations((listJson.conversations || []) as AssistantConversation[]);
      }
      setAssistantShowFeedback(true);
      setAssistantFlowStatus('Conversation cloturee. Donne ton avis.');
    } catch {
      setAssistantError("Erreur reseau pendant la cloture.");
    } finally {
      setAssistantFinalizing(false);
    }
  };

  const rateConversation = async (liked: boolean) => {
    if (!assistantConversationId || assistantRatingLoading) return;

    setAssistantRatingLoading(true);
    setAssistantError(null);
    setAssistantFlowStatus(null);

    let progressTimer: ReturnType<typeof setInterval> | null = null;
    if (liked) {
      setAssistantSaveProgress(8);
      progressTimer = setInterval(() => {
        setAssistantSaveProgress((prev) => {
          if (prev >= 92) return prev;
          return prev + 7;
        });
      }, 180);
    }

    try {
      const response = await fetch('/api/dashboard/assistant', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          action: 'rate',
          conversationId: assistantConversationId,
          liked,
        }),
      });

      const json = await response.json();
      if (!response.ok) {
        setAssistantError(json?.error || 'Evaluation impossible.');
        return;
      }

      if (liked) {
        setAssistantSaveProgress(100);
        setAssistantFlowStatus('Enregistrement OK');
      } else {
        setAssistantFlowStatus('Conversation fermee sans enregistrement');
      }

      const listResponse = await fetch('/api/dashboard/assistant', {
        headers: await getAuthHeaders(false),
      });
      const listJson = await listResponse.json();
      if (listResponse.ok) {
        setAssistantConversations((listJson.conversations || []) as AssistantConversation[]);
      }

      setTimeout(() => {
        startNewConversation();
      }, liked ? 900 : 500);
    } catch {
      setAssistantError('Erreur reseau pendant le feedback.');
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      setAssistantRatingLoading(false);
    }
  };

  const startNewConversation = () => {
    stopVoiceInput();
    setAssistantConversationId(null);
    setAssistantMessages([]);
    setAssistantError(null);
    setAssistantQuestion("");
    setAssistantSummaryModalOpen(false);
    setAssistantSummaryPreview(null);
    setAssistantShowFeedback(false);
    setAssistantSaveProgress(0);
    setAssistantFlowStatus(null);
  };

  const quickCreateOptions = useMemo(() => {
    const byModuleId: Partial<Record<DashboardModuleId, { id: string; label: string; icon: string; link: string }>> = {
      pro: { id: 'task-pro', label: 'Tache Pro', icon: '💼', link: '/dashboard/tasks?type=pro&new=1' },
      perso: { id: 'task-perso', label: 'Tache Perso', icon: '🎯', link: '/dashboard/tasks?type=perso&new=1' },
      memoire: { id: 'memoire', label: 'Memoire', icon: '📚', link: '/dashboard/memoire/quick-add' },
      courrier: { id: 'courrier', label: 'Courrier', icon: '📬', link: '/dashboard/courrier' },
      emails: { id: 'emails', label: 'Email', icon: '✉️', link: '/dashboard/emails' },
      planning: { id: 'planning', label: 'Agenda', icon: '📅', link: '/dashboard/agenda/new' },
      expenses: { id: 'expenses', label: 'Depense', icon: '💰', link: '/dashboard/expenses' },
      reunions: { id: 'reunion', label: 'Reunion', icon: '🎙️', link: '/dashboard/reunions' },
      english: { id: 'english', label: 'English Coach', icon: '🇬🇧', link: '/dashboard/english' },
    };

    return cards.flatMap((card) => {
      const option = byModuleId[card.id];
      return option ? [{ ...option, moduleId: card.id }] : [];
    });
  }, [cards]);

  const openOnboardingShowcase = openGuide; // alias conservé pour la section newcomer

  const surnameGlyph = letterLayout.secondary && homeLetterGlyph(letterLayout.secondary,"surname",activeDepth?.surname,letterLayout.secondary.initial);
  const primaryGlyph = homeLetterGlyph(letterLayout,"primary",activeDepth?.primary);
  // Keep the approved module assignments as the default. Only the user's
  // explicit edits replace a module's center and/or its letter.
  const sortedSceneCards = [...cards].sort((a,b) => HOME_MODULE_ORDER.indexOf(a.id)-HOME_MODULE_ORDER.indexOf(b.id)).slice(0,homeTiles.length);
  const sceneQuickTools = letterLayout.secondary ? [
    {id:"assistant",label:"Assistant",accent:"#A7BDEB",action:openAssistantModal},
    {id:"vocal",label:"Vocal",accent:"#A8D9D0",action:openAssistantWithVoice},
    {id:"guide",label:"Guide",accent:"#B6D1A5",action:openGuide},
    {id:"propositions",label:"Propositions",accent:"#DDB4E4",action:() => setPropositionsOpen(true)},
  ].slice(0,Math.max(0,homeTiles.length-cards.length)) : [];
  const slotPositions=useMemo(()=>[...letterLayout.tiles,...(letterLayout.secondary?.tiles??[])].map((tile,index)=>homePosition(tile,index<letterLayout.tiles.length?"primary":"surname")),[letterLayout]);
  const sceneIdSignature=[...sortedSceneCards,...sceneQuickTools].map(item=>item.id).join("|");
  const defaults=useMemo<HomePositions>(()=>Object.fromEntries(sceneIdSignature.split("|").filter(Boolean).map((id,index)=>[id,slotPositions[index]])),[sceneIdSignature,slotPositions]);
  const savedPositions=useMemo(()=>restoreHomePositions(defaults,arrangement.positions,arrangementPoses,containsHome,slotPositions),[defaults,arrangement.positions,arrangementPoses,containsHome,slotPositions]);
  const visiblePositions=arrangePreview??savedPositions;
  const sceneModules = sortedSceneCards.map((module,index)=>{
    const count=countsAvailable?moduleNotifications[module.id]:0;
    const p=visiblePositions[module.id]??defaults[module.id],primary=p.letter==="primary";
    const tile=positionedTile(homeTiles[index],p);
    return {letter:p.letter,node:<HomeSceneTile key={module.id} id={module.id} label={MODULE_LABELS[module.id]} tile={tile}
      letter={p.letter} plane={primary?activeDepth?.primary:activeDepth?.surname}
      initialScale={letterLayout.secondary?(primary?1.05:.96):1} dragging={draggingTool===module.id}
      accent={DASHBOARD_MODULE_THEMES[module.id].accent} href={module.link} count={count}/>};
  });
  const sceneTools = sceneQuickTools.map((tool,index)=>{
    const p=visiblePositions[tool.id]??defaults[tool.id],primary=p.letter==="primary";
    const tile=positionedTile(homeTiles[sortedSceneCards.length+index],p);
    return {letter:p.letter,node:<HomeSceneTile key={tool.id} id={tool.id} label={tool.label} tile={tile}
      letter={p.letter} plane={primary?activeDepth?.primary:activeDepth?.surname}
      initialScale={primary?1.05:.96} dragging={draggingTool===tool.id} accent={tool.accent} onAction={()=>void tool.action()}/>};
  });
  const sceneTiles = [...sceneModules,...sceneTools];
  const primaryScene = {glyph:primaryGlyph,tiles:sceneTiles.filter(tile=>tile.letter==="primary").map(tile=>tile.node)};
  const surnameScene = surnameGlyph ? {glyph:surnameGlyph,tiles:sceneTiles.filter(tile=>tile.letter==="surname").map(tile=>tile.node)} : null;
  const sceneLayers = homeScenePaintOrder(primaryScene,surnameScene,surnameInFront,<ellipse key="home-orbit" cx="180" cy="210" rx="157" ry="49" transform="rotate(-23 180 210)" fill="none" stroke="url(#home-identity-gradient)" strokeWidth="1.5" opacity=".48" pointerEvents="none" />);
  const currentPose=activeDepth??arrangementPoses[0];
  const boardPoint=(clientX:number,clientY:number)=>{
    const svg=identityStageRef.current?.querySelector("svg."+styles.identityScene);
    const rect=svg?.getBoundingClientRect();
    if(!rect||!rect.width||!rect.height)return null;
    return {x:(clientX-rect.left)*boardWidth/rect.width,y:(clientY-rect.top)*HOME_BOARD_HEIGHT/rect.height};
  };
  const cancelArrangeGesture=()=>{
    if(arrangeGesture.current?.timer)clearTimeout(arrangeGesture.current.timer);
    arrangeGesture.current=null;setDraggingTool(null);setArrangePreview(null);
  };
  const finishArrange=()=>{
    cancelArrangeGesture();arrangingRef.current=false;setArranging(false);
    homeSwipeStart.current=null;suppressHomeClickUntil.current=performance.now()+350;
  };
  const startArrangePointer=(event:ReactPointerEvent<HTMLDivElement>)=>{
    if(!event.isPrimary||event.button!==0)return false;
    const target=event.target instanceof Element?event.target.closest("[data-home-tile]"):null;
    const id=target?.getAttribute("data-home-tile");
    if(!id||!savedPositions[id]||!containsHome||!user?.id)return false;
    const point=boardPoint(event.clientX,event.clientY);if(!point)return false;
    const center=projectHomePosition(savedPositions[id],currentPose),stage=event.currentTarget;
    const gesture={id,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
      offsetX:point.x-center.x,offsetY:point.y-center.y,snapshot:savedPositions,latest:null as HomePositions|null,dragging:false,timer:null as ReturnType<typeof setTimeout>|null};
    arrangeGesture.current=gesture;
    const activate=()=>{
      if(arrangeGesture.current!==gesture)return;
      gesture.timer=null;gesture.dragging=true;arrangingRef.current=true;
      homeSwipeStart.current=null;setArranging(true);setDraggingTool(id);
      // Capture on the stable stage, not on a tile that changes depth planes.
      try{stage.setPointerCapture(gesture.pointerId)}catch{}
      suppressHomeClickUntil.current=performance.now()+450;
    };
    if(arrangingRef.current){activate();return true;}
    gesture.timer=setTimeout(activate,500);
    return false;
  };
  const moveArrangePointer=(event:ReactPointerEvent<HTMLDivElement>)=>{
    const g=arrangeGesture.current;if(!g||g.pointerId!==event.pointerId)return;
    if(!g.dragging){
      if(Math.hypot(event.clientX-g.startX,event.clientY-g.startY)>9){if(g.timer)clearTimeout(g.timer);arrangeGesture.current=null;}
      return;
    }
    event.preventDefault();
    const point=boardPoint(event.clientX,event.clientY);if(!point||!containsHome)return;
    const x=point.x-g.offsetX,y=point.y-g.offsetY;
    const letters:HomeLetter[]=letterLayout.secondary?(surnameInFront?["surname","primary"]:["primary","surname"]):["primary"];
    // An occupied card is a swap target, if both positions remain legal.
    const over=Object.entries(g.snapshot).filter(([id])=>id!==g.id).sort((a,b)=>letters.indexOf(a[1].letter)-letters.indexOf(b[1].letter)).find(([,p])=>{
      const c=projectHomePosition(p,currentPose);return Math.abs(x-c.x)<=c.w/2&&Math.abs(y-c.y)<=c.h/2;
    });
    let next=over?moveHomePosition(g.snapshot,g.id,over[1],arrangementPoses,containsHome,over[0]):null;
    if(!next)for(const letter of letters){
      const p=unprojectHomePosition(letter,x,y,currentPose);
      next=moveHomePosition(g.snapshot,g.id,{...p,x:Math.round(p.x*2)/2,y:Math.round(p.y*2)/2},arrangementPoses,containsHome);
      if(next)break;
    }
    if(next){g.latest=next;setArrangePreview(next);}
  };
  const endArrangePointer=(event:ReactPointerEvent<HTMLDivElement>)=>{
    const g=arrangeGesture.current;if(!g||g.pointerId!==event.pointerId)return false;
    if(g.timer)clearTimeout(g.timer);
    arrangeGesture.current=null;setDraggingTool(null);setArrangePreview(null);
    if(!g.dragging)return false;
    if(g.latest)arrangement.save(g.latest);
    suppressHomeClickUntil.current=performance.now()+450;homeSwipeStart.current=null;
    return true;
  };

  return (
    <div className={`${styles.home} ${homeDisplayMode === "classic" ? styles.classicHome : ""}`}>
      <div className={styles.content}>
        {homeDisplayMode !== "classic" && <div className={styles.greeting}>
          {arranging ? <div className={styles.arrangeToolbar}><span>Glisse les icônes · balaye le fond pour permuter</span><button type="button" onClick={finishArrange}>Terminé</button>{arrangement.warning&&<small role="status">{arrangement.warning}</small>}</div> : <h1>{language === "en" ? "Hello" : language === "es" ? "¡Hola" : "Bonjour"}{firstName ? ` ${firstName}` : ""} !</h1>}
          {!arranging&&!firstName && <Link href="/dashboard/settings" className={styles.nameLink}>Personnaliser mon accueil</Link>}
        </div>}
        {homeDisplayMode === "classic" ? (
          <div className={styles.classicStage} aria-label="Affichage classique">
        <section aria-label="Ajout rapide" className={`${styles.quickSection} ${styles.classicQuick}`}>
          <p className={styles.sectionLabel}>Ajout rapide</p>
          <div className={`${styles.radial} ${styles.classicRadial}`}>
            {quickCreateOptions.map((option, index) => {
              const angle = (-90 + index * (360 / quickCreateOptions.length)) * (Math.PI / 180);
              const x = Math.cos(angle).toFixed(6);
              const y = Math.sin(angle).toFixed(6);

              return (
                <Link
                  key={option.id}
                  href={option.link}
                  className={`${styles.radialOption} ${quickCreateOpen ? styles.optionOpen : styles.optionClosed}`}
                  style={{
                    "--module-accent": DASHBOARD_MODULE_THEMES[option.moduleId].accent,
                    transform: quickCreateOpen
                      ? `translate(calc(var(--quick-radius) * ${x}), calc(var(--quick-radius) * ${y})) scale(1)`
                      : "translate(0, 0) scale(0.5)",
                  } as CSSProperties}
                  tabIndex={quickCreateOpen ? undefined : -1}
                >
                  <HomeIcon name={option.id} />
                  <span>{option.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setQuickCreateOpen((prev) => !prev)}
              className={styles.quickButton}
              aria-label="Ajout rapide"
              aria-expanded={quickCreateOpen}
            >
              <span aria-hidden="true">+</span>
            </button>
          </div>
        </section>

        <section aria-label="Fonctionnalités" className={`${styles.modules} ${styles.classicModules}`}>
          {cards.map((module) => {
            const count = countsAvailable ? moduleNotifications[module.id] : 0;
            const label = MODULE_LABELS[module.id];
            return (
              <div key={module.id} className={styles.moduleTile}
                style={{ "--module-accent": DASHBOARD_MODULE_THEMES[module.id].accent } as CSSProperties}>
                <Link href={module.link} className={styles.module}>
                  <HomeIcon name={module.id} />
                  <span>{label}</span>
                </Link>
                {count > 0 && (
                  <Link href={`/dashboard/notifications?module=${module.id}`}
                    className={styles.moduleBadgeLink}
                    aria-label={`${label} : ${count} notification${count > 1 ? "s" : ""} non lue${count > 1 ? "s" : ""}`}>
                    <span className={styles.moduleBadge}>{count > 99 ? "99+" : count}</span>
                  </Link>
                )}
              </div>
            );
          })}
          {isNewcomer && (
            <button
              type="button"
              onClick={() => setSetupOpen((prev) => !prev)}
              className={styles.module}
            >
              <HomeIcon name="settings" />
              <span>Configurer</span>
            </button>
          )}
          <Link href="/dashboard/notifications" className={`${styles.module} ${styles.notificationModule}`}
            aria-label={`Notifications : ${totalNotifications} non lues`}>
            <span className={styles.notificationModuleLabel}><HomeIcon name="notifications" /><span>Notifications</span></span>
            {countsAvailable && totalNotifications > 0 ? (
              <span className={styles.notificationTotal}>{totalNotifications} <span>non lue{totalNotifications > 1 ? "s" : ""}</span></span>
            ) : countsAvailable ? <span className={styles.notificationQuiet}>À jour</span> : <span aria-hidden="true" className={styles.notificationQuiet}>—</span>}
          </Link>
        </section>

        <section aria-label="Actions rapides" className={`${styles.dock} ${styles.classicDock} ${isBudgetOwner(user?.id) ? styles.dockWithBudget : ""}`}>
          <button
            type="button"
            onClick={openAssistantModal}
            className={styles.dockAction}
          >
            <HomeIcon name="assistant" />
            <span>Assistant</span>
          </button>
          <button
            type="button"
            onClick={openAssistantWithVoice}
            className={styles.dockAction}
          >
            <HomeIcon name="vocal" />
            <span>Vocal</span>
          </button>
          <button
            type="button"
            onClick={openGuide}
            className={styles.dockAction}
          >
            <HomeIcon name="guide" />
            <span>Guide</span>
          </button>
          <button
            type="button"
            onClick={() => setPropositionsOpen((prev) => !prev)}
            className={`${styles.dockAction} ${propositionsOpen ? styles.dockActive : ""}`}
          >
            <HomeIcon name="propositions" />
            <span>Propositions</span>
            {proposals.length > 0 && (
              <span className="absolute -right-1 -top-1 rounded-full border border-cyan-300/50 bg-cyan-500/80 px-1.5 text-[10px] font-bold text-white">
                {proposals.length}
              </span>
            )}
          </button>
          {isBudgetOwner(user?.id) && <Link href="/dashboard/budget" className={`${styles.dockAction} ${styles.budgetDockAction}`}><HomeIcon name="budget" /><span>Budget</span></Link>}
        </section>

          </div>
        ) : (
        <div ref={identityStageRef} className={styles.identityStage}
          data-swipe-enabled={Boolean(depthSwap)}
          data-arranging={arranging}
          onPointerDownCapture={event => {
            if(startArrangePointer(event))return;
            if (!depthSwap || !event.isPrimary || event.button !== 0) return;
            suppressHomeClickUntil.current = 0;
            homeSwipeStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          }}
          onPointerMoveCapture={moveArrangePointer}
          onPointerUpCapture={event => {
            if(endArrangePointer(event))return;
            const start = homeSwipeStart.current;
            homeSwipeStart.current = null;
            if (!start || start.id !== event.pointerId || !isHomeLetterSwipe(event.clientX-start.x,event.clientY-start.y)) return;
            suppressHomeClickUntil.current = performance.now()+450;
            swapHomeLetters();
          }}
          onPointerCancel={() => { homeSwipeStart.current = null; cancelArrangeGesture(); }}
          onPointerLeave={event=>{if(arrangeGesture.current&&!arrangeGesture.current.dragging&&event.pointerType==="mouse")cancelArrangeGesture();}}
          onContextMenu={event=>{if(event.target instanceof Element&&event.target.closest("[data-home-tile]"))event.preventDefault();}}
          onKeyDownCapture={event=>{if(arrangingRef.current){if(event.key==="Escape"){event.preventDefault();finishArrange();}else if(event.key==="Enter"||event.key===" "){event.preventDefault();event.stopPropagation();}}}}
          onClickCapture={event => {
            if (arrangingRef.current || (event.detail !== 0 && performance.now()<suppressHomeClickUntil.current)) {
              event.preventDefault(); event.stopPropagation();
            }
          }}
          onDragStart={event => { if (letterLayout.secondary||arrangingRef.current||event.target instanceof Element&&event.target.closest("[data-home-tile]")) event.preventDefault(); }}>
        <section aria-label={letterLayout.secondary ? "Fonctionnalités — balayez horizontalement pour permuter les initiales" : "Fonctionnalités"}
          tabIndex={letterLayout.secondary ? 0 : undefined}
          onKeyDown={event => {
            if (event.target===event.currentTarget && letterLayout.secondary && (event.key==="ArrowLeft" || event.key==="ArrowRight")) {
              event.preventDefault(); swapHomeLetters();
            }
          }}
          className={styles.identityBoard} data-initial={initial}
          data-front-letter={letterLayout.secondary ? (surnameInFront ? "surname" : "primary") : undefined}
          style={{width:boardSize.width,height:boardSize.height,visibility:boardSize.width>0&&boardSize.height>0?"visible":"hidden","--home-board-ratio":boardWidth/HOME_BOARD_HEIGHT,"--home-board-width":boardWidth,"--home-render-width":`${boardSize.width}px`} as CSSProperties}>
          <svg className={`${styles.identityGlyph} ${styles.identityScene}`} width={boardSize.width} height={boardSize.height} viewBox={`0 0 ${boardWidth} ${HOME_BOARD_HEIGHT}`} role="group" aria-label="Modules et ajout rapide">
            <defs>
              {/* The installed icon is immutable. Reuse its palette only on the interactive home. */}
              <linearGradient id="home-identity-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#30e5ff" />
                <stop offset="48%" stopColor="#4398ff" />
                <stop offset="100%" stopColor="#bd75ff" />
              </linearGradient>
              <linearGradient id="home-identity-fill" x1="8%" y1="0%" x2="90%" y2="100%">
                <stop offset="0%" stopColor="#133c77" />
                <stop offset="38%" stopColor="#11295b" />
                <stop offset="74%" stopColor="#0b1939" />
                <stop offset="100%" stopColor="#060b25" />
              </linearGradient>
              <linearGradient id="home-identity-bevel" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6de9ff" stopOpacity=".33" />
                <stop offset="45%" stopColor="#4398ff" stopOpacity=".13" />
                <stop offset="100%" stopColor="#bd75ff" stopOpacity=".12" />
              </linearGradient>
              <radialGradient id="home-scene-orb-fill" cx="34%" cy="25%" r="80%">
                <stop offset="0%" stopColor="#4398ff"/><stop offset="30%" stopColor="#164b8e"/>
                <stop offset="60%" stopColor="#11295b"/><stop offset="100%" stopColor="#060b25"/>
              </radialGradient>
              <radialGradient id="home-scene-orb-light" cx="29%" cy="15%" r="50%">
                <stop stopColor="#effdff" stopOpacity=".4"/><stop offset="100%" stopColor="#effdff" stopOpacity="0"/>
              </radialGradient>
            </defs>
            {sceneLayers}
          <HomeSceneAdd tile={letterLayout.add} target={activeDepth?.add} open={quickCreateOpen} onAction={()=>setQuickCreateOpen(true)}/>
          </svg>
        </section>
        </div>
        )}
        {homeDisplayMode !== "classic" && quickCreateOpen && (
          <div className={styles.quickOverlay} onClick={() => setQuickCreateOpen(false)}>
            <section aria-label="Ajout rapide" role="dialog" aria-modal="true" className={styles.quickDialog} onClick={event => event.stopPropagation()}>
              <p className={styles.sectionLabel}>Ajout rapide</p>
              <div className={styles.radial}>
            {quickCreateOptions.map((option, index) => {
              const angle = (-90 + index * (360 / quickCreateOptions.length)) * (Math.PI / 180);
              const x = Math.cos(angle).toFixed(6);
              const y = Math.sin(angle).toFixed(6);

              return (
                <Link
                  key={option.id}
                  href={option.link}
                  className={`${styles.radialOption} ${quickCreateOpen ? styles.optionOpen : styles.optionClosed}`}
                  style={{
                    "--module-accent": DASHBOARD_MODULE_THEMES[option.moduleId].accent,
                    transform: quickCreateOpen
                      ? `translate(calc(var(--quick-radius) * ${x}), calc(var(--quick-radius) * ${y})) scale(1)`
                      : "translate(0, 0) scale(0.5)",
                  } as CSSProperties}
                  tabIndex={quickCreateOpen ? undefined : -1}
                >
                  <HomeIcon name={option.id} />
                  <span>{option.label}</span>
                </Link>
              );
            })}

                <button type="button" className={styles.quickButton} onClick={() => setQuickCreateOpen(false)} aria-label="Fermer l’ajout rapide"><span aria-hidden="true">×</span></button>
              </div>
            </section>
          </div>
        )}
        {homeDisplayMode !== "classic" && isNewcomer && <button type="button" className={styles.setupShortcut} onClick={() => setSetupOpen(true)}>Configurer mon espace</button>}
        {homeDisplayMode !== "classic" && <nav aria-label="Navigation accueil" className={`${styles.homeNav} ${isBudgetOwner(user?.id) ? styles.homeNavWithBudget : ""}`}>
          <Link href="/dashboard" aria-current="page" className={`${styles.homeNavItem} ${styles.homeNavActive}`}><HomeIcon name="home" /><span>Accueil</span></Link>
          <button type="button" onClick={() => { setToolQuery(""); setToolsOpen(true); }} className={styles.homeNavItem} aria-expanded={toolsOpen}><HomeIcon name="tools" /><span>Outils</span></button>
          <Link href="/dashboard/notifications" className={styles.homeNavItem} aria-label={`Notifications : ${totalNotifications} non lues`}>
            <span className={styles.navIconWrap}><HomeIcon name="notifications" />{countsAvailable && totalNotifications > 0 && <span className={styles.navCounter}>{totalNotifications > 99 ? "99+" : totalNotifications}</span>}</span><span>Notifications</span>
          </Link>
          {isBudgetOwner(user?.id) && <Link href="/dashboard/budget" className={styles.homeNavItem}><HomeIcon name="budget" /><span>Budget</span></Link>}
        </nav>}

        {toolsOpen && (
          <div className={styles.quickOverlay} onClick={closeTools}>
            <section role="dialog" aria-modal="true" aria-label="Outils" className={styles.toolsSheet} onClick={event => event.stopPropagation()}>
              <div className={styles.toolsHeader}><h2>Outils</h2><button type="button" onClick={closeTools} aria-label="Fermer">×</button></div>
              <label className={styles.toolsSearch}><HomeIcon name="search" /><input value={toolQuery} onChange={event => setToolQuery(event.target.value)} placeholder="Rechercher un outil..." aria-label="Rechercher un outil" /></label>
              <div className={styles.toolsGrid}>
                {cards.filter(module => homeSearchMatches(MODULE_LABELS[module.id],toolQuery)).map(module => {
                  const count = countsAvailable ? moduleNotifications[module.id] : 0;
                  return <div key={module.id} className={styles.moduleTile} style={{"--module-accent": DASHBOARD_MODULE_THEMES[module.id].accent} as CSSProperties}>
                    <Link href={module.link} className={styles.module} onClick={closeTools}><HomeIcon name={module.id} /><span>{MODULE_LABELS[module.id]}</span></Link>
                    {count > 0 && <Link href={`/dashboard/notifications?module=${module.id}`} onClick={closeTools} className={styles.moduleBadgeLink} aria-label={`${MODULE_LABELS[module.id]} : ${count} notifications`}><span className={styles.moduleBadge}>{count > 99 ? "99+" : count}</span></Link>}
                  </div>;
                })}
                {[
                  {id:"assistant",label:"Assistant",action:openAssistantModal},
                  {id:"vocal",label:"Vocal",action:openAssistantWithVoice},
                  {id:"guide",label:"Guide",action:openGuide},
                  {id:"propositions",label:"Propositions",action:() => setPropositionsOpen(true)},
                ].filter(item => homeSearchMatches(item.label,toolQuery)).map(item => (
                  <button key={item.id} type="button" className={styles.module} onClick={() => { closeTools(); void item.action(); }}>
                    <HomeIcon name={item.id} /><span>{item.label}</span>
                    {item.id === "propositions" && proposals.length > 0 && <span className={styles.moduleBadge}>{proposals.length}</span>}
                  </button>
                ))}
                {isBudgetOwner(user?.id) && homeSearchMatches("Budget",toolQuery) && <Link href="/dashboard/budget" className={styles.module} onClick={closeTools}><HomeIcon name="budget" />Budget</Link>}
                {isNewcomer && homeSearchMatches("Configurer",toolQuery) && <button type="button" className={styles.module} onClick={() => { closeTools(); setSetupOpen(true); }}><HomeIcon name="settings" />Configurer</button>}
              </div>
            </section>
          </div>
        )}

        {isNewcomer && setupOpen && (
          <section className="fixed inset-3 z-40 overflow-y-auto rounded-3xl border border-cyan-300/30 bg-slate-900/95 p-4 shadow-2xl backdrop-blur sm:inset-8 sm:p-5">
            <p className="text-xs uppercase tracking-[0.18em] text-cyan-200">Nouveau ici</p>
            <h2 className="mt-1 text-lg font-semibold text-white">Demarrage assiste</h2>
            <p className="mt-1 text-sm text-slate-200">
              En 2 minutes max, je t explique tout. Ensuite, on configure l app ensemble (societes, justificatifs, NDF).
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openOnboardingShowcase}
                className="rounded-lg border border-cyan-300/45 bg-cyan-500/20 px-3 py-2 text-xs font-semibold text-cyan-100"
              >
                Lancer Mission Flash 120
              </button>
              <button
                type="button"
                onClick={() => setSetupOpen((prev) => !prev)}
                className="rounded-lg border border-emerald-300/45 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-100"
              >
                Parametrage guide
              </button>
            </div>

            {setupOpen && (
              <div className="mt-3 rounded-xl border border-emerald-300/30 bg-slate-950/45 p-3 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-emerald-100">Etape 1 - Combien de societes as-tu ?</p>
                  <p className="text-[11px] text-slate-400">Objectif: preparer les circuits d envoi des justificatifs et NDF.</p>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={setupCompanyCount}
                    onChange={(event) => resizeSetupCompanies(Number(event.target.value || 1))}
                    className="mt-2 w-24 rounded-lg border border-white/15 bg-slate-900/80 px-2 py-1 text-sm text-white"
                  />
                </div>

                <div className="space-y-2">
                  {setupCompanies.map((company, index) => (
                    <div key={`setup-company-${index}`} className="rounded-lg border border-white/10 bg-slate-900/55 p-2">
                      <p className="text-[11px] uppercase tracking-wide text-slate-400">Societe {index + 1}</p>
                      <div className="mt-2 grid gap-2 md:grid-cols-3">
                        <input
                          value={company.name}
                          onChange={(event) => updateSetupCompany(index, 'name', event.target.value)}
                          placeholder="Nom de la societe"
                          className="rounded-lg border border-white/15 bg-slate-900/80 px-2 py-1.5 text-sm text-white"
                        />
                        <input
                          value={company.paymentEmail}
                          onChange={(event) => updateSetupCompany(index, 'paymentEmail', event.target.value)}
                          placeholder="Email justificatifs"
                          className="rounded-lg border border-white/15 bg-slate-900/80 px-2 py-1.5 text-sm text-white"
                        />
                        <input
                          value={company.ndfEmail}
                          onChange={(event) => updateSetupCompany(index, 'ndfEmail', event.target.value)}
                          placeholder="Email NDF"
                          className="rounded-lg border border-white/15 bg-slate-900/80 px-2 py-1.5 text-sm text-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {setupError && <p className="text-xs text-rose-300">{setupError}</p>}
                {setupSuccess && <p className="text-xs text-emerald-300">{setupSuccess}</p>}

                <button
                  type="button"
                  onClick={runSetupWizard}
                  disabled={setupSaving}
                  className="rounded-lg border border-emerald-300/45 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-100 disabled:opacity-50"
                >
                  {setupSaving ? 'Configuration...' : 'Appliquer le parametrage'}
                </button>
              </div>
            )}
          </section>
        )}

        {/* — Panneau Propositions IA — */}
        {propositionsOpen && (
          <section className="fixed inset-3 z-40 overflow-y-auto rounded-3xl border border-white/10 bg-slate-900/95 p-4 shadow-2xl backdrop-blur sm:inset-8 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-cyan-200/80">Assistant IA</p>
                <h2 className="mt-1 text-lg font-semibold text-white">Propositions d actions a valider</h2>
                <p className="mt-1 text-xs text-slate-300">
                  Generees automatiquement toutes les 2h de 8h a 18h et stockees.
                </p>
                {proposalsGeneratedAt && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Derniere generation : {new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(proposalsGeneratedAt))}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPropositionsOpen(false)}
                  className="rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={openUpdateCodeModal}
                  disabled={updateCodeLoading || proposalsLoading}
                  className="rounded-xl border border-indigo-300/35 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/20 disabled:opacity-50"
                >
                  {updateCodeLoading ? 'Generation...' : '🔄 Mettre a jour'}
                </button>
                <button
                  type="button"
                  onClick={validateAllProposals}
                  disabled={proposals.length === 0 || validatingAllProposals || proposalsLoading}
                  className="rounded-xl border border-emerald-300/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  {validatingAllProposals ? 'Validation...' : 'Valider tout'}
                </button>
              </div>
            </div>

            {proposalsSummary && (
              <p className="mt-3 rounded-xl border border-cyan-300/20 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
                {proposalsSummary}
              </p>
            )}
            {proposalsError && (
              <p className="mt-3 rounded-xl border border-rose-300/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {proposalsError}
              </p>
            )}

            {proposalsLoading ? (
              <p className="mt-4 text-sm text-slate-300">Chargement des propositions...</p>
            ) : proposals.length === 0 ? (
              <p className="mt-4 text-sm text-slate-400">
                Aucune proposition en attente. Utilise "Mettre a jour" pour en generer.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {proposals.map((proposal) => {
                  const isValidating = validatingProposalId === proposal.id;
                  return (
                    <div key={proposal.id} className="rounded-2xl border border-white/10 bg-slate-950/45 p-3">
                      <div className="min-w-0">
                        <div className="mb-1 flex items-center gap-2">
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${suggestionPriorityPill(proposal.priority)}`}>
                            {proposal.priority}
                          </span>
                          <span className="truncate text-xs text-slate-400">{proposal.sender || 'Expediteur'}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-100">{proposal.action}</p>
                        <p className="mt-1 text-xs text-slate-400">{proposal.why}</p>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {proposal.email_message_id && (
                          <button
                            type="button"
                            onClick={() => openSourceEvent(proposal.email_message_id, proposal.source_type || 'email')}
                            className="rounded-lg border border-slate-300/20 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-300/40 hover:text-slate-100"
                            title="Voir l evenement source"
                          >
                            Origine 🔍
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openProposalActionModal(proposal, 'correct')}
                          className="rounded-lg border border-indigo-300/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-100 transition hover:bg-indigo-500/20"
                        >
                          Corriger
                        </button>
                        <button
                          type="button"
                          onClick={() => openProposalActionModal(proposal, 'cancel')}
                          className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-100 transition hover:bg-rose-500/20"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={() => openProposalActionModal(proposal, 'classify')}
                          className="rounded-lg border border-amber-300/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-500/20"
                        >
                          Classer
                        </button>
                        <button
                          type="button"
                          onClick={() => validateProposal(proposal)}
                          disabled={!proposal.email_message_id || isValidating}
                          className="rounded-lg border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/20 disabled:opacity-50"
                        >
                          {isValidating ? 'Creation...' : 'Valider'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {assistantModalOpen && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 p-2 sm:p-5" onClick={closeAssistantModal}>
            <div
              className="relative mx-auto flex h-[95dvh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-cyan-200/20 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 shadow-[0_40px_120px_-40px_rgba(34,211,238,0.55)] sm:h-[95vh]"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-200/75">Assistant IA</p>
                  <h2 className="text-base font-semibold text-white">Discuter avec {assistantName}</h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAssistantSidebarOpen((prev) => !prev)}
                    className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-100 lg:hidden"
                  >
                    {assistantSidebarOpen ? 'Masquer conversations' : 'Conversations'}
                  </button>
                  <button
                    type="button"
                    onClick={startNewConversation}
                    className="rounded-xl border border-emerald-300/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25"
                  >
                    Nouvelle discussion
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !assistantVoiceConversationMode;
                      setAssistantVoiceConversationMode(next);
                      if (!next) {
                        stopVoiceInput();
                      } else if (!assistantListening) {
                        startVoiceInput();
                      }
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      assistantVoiceConversationMode
                        ? 'border-cyan-300/40 bg-cyan-500/20 text-cyan-100'
                        : 'border-cyan-300/25 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                    }`}
                  >
                    {assistantVoiceConversationMode ? 'Oral actif' : 'Conversation orale'}
                  </button>
                  <button
                    type="button"
                    onClick={closeAssistantModal}
                    className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
                  >
                    Fermer
                  </button>
                </div>
              </header>

              <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[320px_1fr]">
                <aside className={`${assistantSidebarOpen ? 'block' : 'hidden'} min-h-0 border-b border-white/10 bg-slate-950/35 p-3 lg:block lg:border-b-0 lg:border-r`}>
                  <label className="mb-3 inline-flex w-full items-center gap-2 rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={assistantAllowInternet}
                      onChange={(event) => setAssistantAllowInternet(event.target.checked)}
                      className="h-3.5 w-3.5 accent-cyan-400"
                    />
                    Autoriser recherche internet
                  </label>

                  {assistantVoices.length > 0 && (
                    <label className="mb-3 block rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
                      <span className="mb-1 block text-[11px] uppercase tracking-wide text-slate-400">Voix de {assistantName}</span>
                      <select
                        value={assistantVoiceName}
                        onChange={(event) => setAssistantVoiceName(event.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-300"
                      >
                        {assistantVoices.map((voice) => (
                          <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                            {voice.name} ({voice.lang}){voice.default ? ' - defaut' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[11px] uppercase tracking-wide text-slate-400">Conversations</p>
                    <span className="text-[11px] text-slate-500">{assistantConversations.length}</span>
                  </div>

                  <div className="max-h-[28vh] space-y-1 overflow-y-auto lg:max-h-[62vh]">
                    {assistantConversations.length === 0 ? (
                      <p className="rounded-xl border border-white/10 bg-slate-900/40 p-3 text-xs text-slate-400">
                        Aucune conversation pour le moment.
                      </p>
                    ) : (
                      assistantConversations.map((conversation) => (
                        <button
                          key={conversation.id}
                          type="button"
                          onClick={() => openConversation(conversation)}
                          className={`w-full rounded-xl border p-2.5 text-left transition ${
                            assistantConversationId === conversation.id
                              ? 'border-cyan-300/35 bg-cyan-500/12'
                              : 'border-white/10 bg-slate-900/45 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-slate-100">{conversation.title || 'Discussion'}</p>
                            <span className="text-[10px] text-slate-500">{formatRelativeDate(conversation.last_message_at)}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">{conversation.summary || 'Sans resume'}</p>
                        </button>
                      ))
                    )}
                  </div>
                </aside>

                <section className={`${assistantSidebarOpen ? 'hidden' : 'flex'} min-h-0 flex-col lg:flex`}>
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-950/20 px-4 py-4">
                    {assistantMessages.length === 0 ? (
                      <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-white/10 bg-slate-900/45 p-5 text-center">
                        <p className="text-sm font-semibold text-cyan-100">Commence une discussion avec Noa</p>
                        <p className="mt-2 text-xs text-slate-400">
                          1. Choisis une conversation a gauche ou cree-en une nouvelle.
                          2. Pose ta question en bas.
                          3. Utilise le micro si tu preferes parler.
                        </p>
                      </div>
                    ) : (
                      assistantMessages.map((message, index) => {
                        const previous = index > 0 ? assistantMessages[index - 1] : null;
                        const dayKey = new Date(message.created_at).toDateString();
                        const previousDayKey = previous ? new Date(previous.created_at).toDateString() : null;
                        const showDaySeparator = !previous || dayKey !== previousDayKey;

                        return (
                          <div key={message.id}>
                            {showDaySeparator && (
                              <div className="my-2 flex items-center gap-2">
                                <div className="h-px flex-1 bg-white/10" />
                                <p className="text-[10px] uppercase tracking-wide text-slate-500">
                                  {formatChatDayLabel(message.created_at)}
                                </p>
                                <div className="h-px flex-1 bg-white/10" />
                              </div>
                            )}
                            <div
                              className={`max-w-[92%] rounded-2xl border px-3 py-2.5 text-sm ${
                                message.role === 'assistant'
                                  ? 'mr-auto border-cyan-300/25 bg-cyan-500/10 text-cyan-50'
                                  : 'ml-auto border-white/10 bg-slate-800/95 text-slate-100'
                              }`}
                            >
                              <p className="mb-1 text-[10px] uppercase tracking-wide opacity-70">
                                {message.role === 'assistant' ? assistantName : userLabel}
                              </p>
                              <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                              {message.role === 'assistant' && (
                                <button
                                  type="button"
                                  onClick={() => speakText(message.content)}
                                  className="mt-2 rounded-lg border border-cyan-300/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-100 transition hover:bg-cyan-500/20"
                                >
                                  Lire
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}

                    {assistantConversationId && assistantMessages.length > 0 && !assistantShowFeedback && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={closeConversation}
                          disabled={assistantFinalizing || selectedConversation?.status === 'closed'}
                          className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-100 transition hover:bg-cyan-500/20 disabled:opacity-60"
                        >
                          {assistantFinalizing ? 'Cloture...' : 'Fin de conversation'}
                        </button>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  <div className="border-t border-white/10 bg-slate-900/90 px-4 py-3">
                    {assistantConversationId && assistantShowFeedback && (
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => rateConversation(true)}
                          disabled={assistantRatingLoading}
                          className="rounded-lg border border-emerald-300/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-100 disabled:opacity-60"
                        >
                          Pouce haut (memoriser)
                        </button>
                        <button
                          type="button"
                          onClick={() => rateConversation(false)}
                          disabled={assistantRatingLoading}
                          className="rounded-lg border border-rose-300/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-100 disabled:opacity-60"
                        >
                          Pouce bas (ne pas memoriser)
                        </button>
                      </div>
                    )}

                    {assistantFlowStatus && <p className="mb-2 text-xs text-emerald-300">{assistantFlowStatus}</p>}
                    {assistantRatingLoading && assistantSaveProgress > 0 && (
                      <div className="mb-2">
                        <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-400 transition-all duration-200"
                            style={{ width: `${assistantSaveProgress}%` }}
                          />
                        </div>
                        <p className="mt-1 text-[11px] text-emerald-200">Enregistrement du resume... {assistantSaveProgress}%</p>
                      </div>
                    )}

                    {!assistantShowFeedback && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {assistantQuickPrompts.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => setAssistantQuestion(prompt)}
                            className="rounded-full border border-white/15 bg-slate-800/65 px-3 py-1 text-[11px] text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={assistantQuestion}
                        onChange={(event) => setAssistantQuestion(event.target.value)}
                        placeholder={displayName}
                        disabled={assistantShowFeedback}
                        className="min-h-12 flex-1 rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-white outline-none focus:border-cyan-300"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={assistantListening ? stopVoiceInput : startVoiceInput}
                          disabled={assistantShowFeedback || assistantVoiceConversationMode}
                          className={`min-h-12 rounded-xl px-3 text-xs font-semibold ${
                            assistantListening
                              ? 'bg-rose-500 text-white'
                              : 'border border-cyan-300/30 bg-slate-800 text-cyan-100'
                          }`}
                        >
                          {assistantVoiceConversationMode ? 'Oral actif' : assistantListening ? 'Stop' : 'Parler'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { void askAssistant(); }}
                          disabled={assistantLoading || assistantShowFeedback || !assistantQuestion.trim()}
                          className="min-h-12 rounded-xl bg-cyan-400 px-4 text-sm font-semibold text-slate-950 disabled:opacity-50"
                        >
                          {assistantLoading ? 'Analyse...' : 'Envoyer'}
                        </button>
                      </div>
                    </div>
                    {assistantError && <p className="mt-2 text-xs text-rose-300">{assistantError}</p>}
                  </div>
                </section>
              </div>

              {assistantSummaryModalOpen && assistantSummaryPreview && (
                <div className="pointer-events-none absolute inset-0 flex items-start justify-center bg-black/45 p-4">
                  <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-emerald-300/30 bg-slate-900 p-4 shadow-xl">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-emerald-100">Synthese conversation</p>
                        <p className="mt-1 text-[11px] text-slate-400">Grandes idees uniquement</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAssistantSummaryModalOpen(false)}
                        className="rounded-md border border-white/15 px-2 py-1 text-xs text-slate-200"
                      >
                        X
                      </button>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap text-sm text-slate-100">{assistantSummaryPreview}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* — Modale Guide : animation de presentation — */}
        {guideOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setGuideOpen(false)}>
            <div
              className="relative w-full max-w-2xl rounded-3xl border border-indigo-300/20 bg-gradient-to-br from-slate-900 via-indigo-950/60 to-slate-900 p-6 shadow-[0_40px_80px_-30px_rgba(99,102,241,0.5)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-indigo-300/80">Presentation interactive</p>
                  <h2 className="mt-1 text-xl font-bold text-white">Guide Control Center</h2>
                </div>
                <button type="button" onClick={() => setGuideOpen(false)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                  Fermer
                </button>
              </div>
              {guideLoading ? (
                <div className="space-y-3 py-6">
                  <div className="flex items-center justify-center gap-3">
                    <div className="h-2 w-2 animate-bounce rounded-full bg-indigo-400 [animation-delay:-0.3s]" />
                    <div className="h-2 w-2 animate-bounce rounded-full bg-indigo-400 [animation-delay:-0.15s]" />
                    <div className="h-2 w-2 animate-bounce rounded-full bg-indigo-400" />
                  </div>
                  <p className="text-center text-sm text-slate-300">Preparation de la presentation...</p>
                </div>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">{guideText}</p>
                </div>
              )}
              {!guideLoading && guideText && (
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => speakText(guideText)}
                    className="rounded-lg border border-indigo-300/30 bg-indigo-500/10 px-3 py-1.5 text-xs text-indigo-100 hover:bg-indigo-500/20"
                  >
                    Ecouter
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* — Modale code IA pour mise a jour — */}
        {updateCodeOpen && (
          <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
              <p className="text-xs uppercase tracking-[0.2em] text-cyan-200/80">Code securite</p>
              <h2 className="mt-1 text-lg font-bold text-white">Mise a jour des propositions</h2>
              <p className="mt-2 text-sm text-slate-300">
                Saisis ton code de securite configure dans Parametres &gt; Mon IA.
              </p>
              <input
                type="tel"
                value={updateCodeInput}
                onChange={(e) => setUpdateCodeInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                placeholder="Entrez votre code"
                maxLength={10}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                enterKeyHint="done"
                className="w-full rounded-xl border border-white/15 bg-slate-800 px-4 py-3 text-center text-xl font-mono tracking-[0.3em] text-white outline-none focus:border-cyan-300"
                autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter') confirmUpdateCode(); }}
              />
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setUpdateCodeOpen(false)}
                  className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={confirmUpdateCode}
                  disabled={updateCodeInput.trim().length < 4}
                  className="flex-1 rounded-xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  Confirmer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* — Modale feedback proposition — */}
        {proposalActionOpen && proposalActionTarget && (
          <div className="fixed inset-0 z-[66] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => !proposalActionLoading && setProposalActionOpen(false)}>
            <div
              className="w-full max-w-xl rounded-3xl border border-white/10 bg-slate-900 p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-xs uppercase tracking-[0.2em] text-cyan-200/80">Retour utilisateur</p>
              <h2 className="mt-1 text-lg font-bold text-white">
                {proposalActionType === 'correct' ? 'Corriger la proposition' : proposalActionType === 'cancel' ? 'Annuler la proposition' : 'Classer la demande'}
              </h2>
              <p className="mt-2 text-sm text-slate-300">Ton commentaire est obligatoire et sert a ajuster le prompt IA.</p>

              <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                <p className="text-xs text-slate-400">Action proposee</p>
                <p className="mt-1 text-sm text-slate-100">{proposalActionTarget.action}</p>
              </div>

              {proposalActionType === 'correct' && (
                <div className="mt-3 space-y-1.5">
                  <label className="text-xs font-medium uppercase tracking-wide text-slate-400">Action corrigee</label>
                  <input
                    value={proposalActionCorrected}
                    onChange={(e) => setProposalActionCorrected(e.target.value)}
                    placeholder="Ex: Repondre avec proposition de rendez-vous jeudi 14h"
                    className="min-h-11 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
                  />
                </div>
              )}

              <div className="mt-3 space-y-1.5">
                <label className="text-xs font-medium uppercase tracking-wide text-slate-400">Commentaire (obligatoire)</label>
                <textarea
                  value={proposalActionComment}
                  onChange={(e) => setProposalActionComment(e.target.value)}
                  rows={4}
                  placeholder="Explique l erreur IA pour ameliorer les prochaines propositions..."
                  className="w-full resize-y rounded-xl border border-white/10 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400/60"
                />
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setProposalActionOpen(false)}
                  disabled={proposalActionLoading}
                  className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={submitProposalActionFeedback}
                  disabled={proposalActionLoading || proposalActionComment.trim().length < 6 || (proposalActionType === 'correct' && !proposalActionCorrected.trim())}
                  className="flex-1 rounded-xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  {proposalActionLoading ? 'Enregistrement...' : 'Confirmer'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* — Modale evenement source d'une proposition — */}
        {sourceEventOpen && (
          <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setSourceEventOpen(false)}>
            <div
              className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-900 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Email source</p>
                  <h2 className="mt-1 text-lg font-semibold text-white">Origine de la proposition</h2>
                </div>
                <button type="button" onClick={() => setSourceEventOpen(false)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                  Fermer
                </button>
              </div>
              {sourceEventLoading ? (
                <p className="text-sm text-slate-300">Chargement de l email source...</p>
              ) : !sourceEventData ? (
                <p className="text-sm text-slate-400">Email source introuvable.</p>
              ) : (
                <div className="space-y-3">
                  {sourceEventMarkers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {sourceEventMarkers.map((marker) => (
                        <span
                          key={marker.id}
                          className="inline-flex rounded-full border border-cyan-300/30 bg-cyan-500/12 px-2.5 py-1 text-[11px] font-medium text-cyan-100"
                          title={marker.action_comment || marker.action_label}
                        >
                          {marker.action_label}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
                    <p className="text-sm font-semibold text-white">{sourceEventData.subject || '(sans objet)'}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      De : {sourceEventData.sender_name || sourceEventData.sender_email || '—'} · {sourceEventData.received_at ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(sourceEventData.received_at)) : ''}
                    </p>
                    {(sourceEventData.status || typeof sourceEventData.archived === 'boolean') && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Statut source: {sourceEventData.status || (sourceEventData.archived ? 'traitee' : 'active')}
                      </p>
                    )}
                  </div>
                  {sourceEventData.ai_summary && (
                    <div className="rounded-xl border border-indigo-300/15 bg-indigo-500/5 p-3">
                      <p className="text-[11px] uppercase tracking-wide text-indigo-300">Resume IA</p>
                      <p className="mt-1 text-sm text-slate-200">{sourceEventData.ai_summary}</p>
                    </div>
                  )}
                  {sourceEventData.body_text && (
                    <div className="max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/60 p-3">
                      <p className="text-[11px] uppercase tracking-wide text-slate-500">Contenu</p>
                      <p className="mt-1 whitespace-pre-wrap text-xs text-slate-300">{sourceEventData.body_text.slice(0, 1200)}{sourceEventData.body_text.length > 1200 ? '...' : ''}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

// Both planes have the same foreground alphabet: identical silhouette,
 // rounded joins, stroke widths, bevel and gradient, at every scale.
function homeLetterGlyph(letter:HomeLetterLayout,key:"primary"|"surname",plane?:HomePlane,secondaryInitial?:string) {
  return (
    <g key={key} data-letter={key} data-secondary-initial={secondaryInitial} style={homeGlyphMotionStyle(plane)} strokeLinejoin="round" strokeLinecap="round">
      {letter.outline ? <>
        <path d={letter.outline} fillRule="evenodd" fill="url(#home-identity-fill)" stroke="url(#home-identity-gradient)" strokeWidth="2" />
        <path d={letter.outline} fillRule="evenodd" fill="url(#home-identity-bevel)" stroke="url(#home-identity-gradient)" strokeWidth="6" strokeOpacity=".12" />
      </> : <>
        <path d={roundedHomeStroke(letter.strokePath)} fill="none" stroke="url(#home-identity-gradient)" strokeWidth={HOME_STROKE_WIDTH} />
        <path d={roundedHomeStroke(letter.strokePath)} fill="none" stroke="url(#home-identity-fill)" strokeWidth={HOME_STROKE_WIDTH - 4} />
        <path d={roundedHomeStroke(letter.strokePath)} fill="none" stroke="url(#home-identity-bevel)" strokeWidth={HOME_STROKE_WIDTH - 8} />
      </>}
    </g>
  );
}

function homeGlyphMotionStyle(plane?:HomePlane):CSSProperties {
  return {transform: plane ? `translate(${plane.x}px,${plane.y}px) scale(${plane.scale})` : "translate(0px,0px) scale(1)"};
}

function sceneTransform(x:number,y:number,scale=1) {
  return `translate(${x}px,${y}px) scale(${scale})`;
}

function HomeSceneTile({id,label,tile,plane,initialScale,letter,accent,href,count=0,onAction,dragging=false}:{
  id:string;label:string;tile:HomeTile;plane?:HomePlane;initialScale:number;
  letter:"primary"|"surname";accent:string;href?:string;count?:number;onAction?:()=>void;dragging?:boolean;
}) {
  const {x,y,scale}=homeScenePlacement(tile,plane,initialScale);
  const w=tile.w,h=tile.h;
  const fontSize=Math.min(10, (w-6)/(Math.max(1,label.length)*.56));
  const iconSize=13;
  const content=<>
    <svg x={-w/2} y={-h/2} width={w} height={h} viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.sceneTileSurface} aria-hidden="true">
      <defs><linearGradient id={`tile-fill-${id}`} x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stopColor="var(--tile-top)"/><stop offset="100%" stopColor="var(--tile-bottom)"/></linearGradient></defs>
      <path d={TILE_PATHS[tile.shape]} fill={`url(#tile-fill-${id})`} className={styles.moduleSurface} vectorEffect="non-scaling-stroke"/>
    </svg>
    <HomeIcon name={id} placement={{x:-iconSize/2,y:-h/2+6,width:iconSize,height:iconSize}}/>
    <text className={styles.sceneTileLabel} x={0} y={h/2-7} textAnchor="middle" fontSize={fontSize}>{label}</text>
    <rect className={styles.sceneHit} x={-w/2} y={-h/2} width={w} height={h} rx={6} fill="transparent"/>
  </>;
  return <g className={styles.sceneTile} data-letter={letter} data-home-tile={id} data-dragging={dragging}
    transform={`translate(${x} ${y}) scale(${scale})`}
    style={{transform:sceneTransform(x,y,scale),"--module-accent":accent} as CSSProperties}>
    {href ? <Link className={styles.sceneAction} href={href} tabIndex={0} aria-label={label}>{content}</Link>
      : <g className={styles.sceneAction} role="button" tabIndex={0} aria-label={label} onClick={onAction} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onAction?.();}}}>{content}</g>}
    {count>0 && <Link href={`/dashboard/notifications?module=${id}`} className={styles.sceneBadge} tabIndex={0} aria-label={`${label} : ${count} notifications non lues`}>
      <rect x={w/2-17} y={-h/2-5} width={20} height={15} rx={7} fill={accent} stroke="#111620" strokeWidth={1.5}/>
      <text x={w/2-7} y={-h/2+5.5} textAnchor="middle" fontSize={8} fontWeight={750} fill="#172131">{count>99?"99+":count}</text>
    </Link>}
  </g>;
}

function HomeSceneAdd({tile,target,open,onAction}:{tile:HomeTile;target?:[number,number];open:boolean;onAction:()=>void}) {
  const x=target?.[0]??tile.x+tile.w/2,y=target?.[1]??tile.y+tile.h/2,r=HOME_ADD_DIAMETER/2;
  return <g className={styles.sceneAdd} role="button" tabIndex={0} aria-label="Ajouter — ajout rapide" aria-expanded={open}
    transform={`translate(${x} ${y})`} style={{transform:sceneTransform(x,y)}}
    onClick={onAction} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onAction();}}}>
    <circle r={r} fill="url(#home-scene-orb-fill)" stroke="url(#home-identity-gradient)" strokeWidth={1} className={styles.sceneOrb}/>
    <circle r={r-2} fill="url(#home-scene-orb-light)" pointerEvents="none"/>
    <HomeIcon name="plus" placement={{x:-14,y:-14,width:28,height:28}}/>
  </g>;
}

function homeSearchMatches(label: string, query: string): boolean {
  const normalize = (value:string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  return normalize(label).includes(normalize(query.trim()));
}

function HomeIcon({ name, placement }: { name: string; placement?:{x:number;y:number;width:number;height:number} }) {
  const paths: Record<string, string> = {
    plus: "M12 5v14 M5 12h14",
    home: "M3 10l9-7 9 7v11h-7v-7h-4v7H3z",
    tools: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M15 15l6 6",
    pro: "M3 8h18v12H3z M8 8V5h8v3 M3 12h18",
    "task-pro": "M3 8h18v12H3z M8 8V5h8v3 M3 12h18",
    perso: "M12 21s-8-4.5-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 11c0 5.5-8 10-8 10z",
    "task-perso": "M12 21s-8-4.5-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 11c0 5.5-8 10-8 10z",
    memoire: "M4 5h6a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H4z M20 5h-4a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h4z",
    expenses: "M4 7h16v13H4z M4 10h16 M15 15h3 M7 4h10",
    planning: "M4 6h16v14H4z M8 3v6 M16 3v6 M4 10h16 M8 14h2 M14 14h2",
    courrier: "M3 6h18v12H3z M3 7l9 7 9-7",
    emails: "M3 6h18v12H3z M3 7l9 7 9-7 M16 4h3",
    reunions: "M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z M6 12a6 6 0 0 0 12 0 M12 18v3 M9 21h6",
    reunion: "M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z M6 12a6 6 0 0 0 12 0 M12 18v3 M9 21h6",
    english: "M4 5h16v12H9l-5 3z M8 9h8 M8 12h6",
    assistant: "M4 5h16v12H9l-5 3z M8 10h8 M8 13h5",
    vocal: "M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z M6 12a6 6 0 0 0 12 0 M12 18v3",
    guide: "M5 4h14v16H5z M9 8l6 4-6 4z",
    propositions: "M12 3l1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5z M19 16v5 M16.5 18.5h5",
    budget: "M4 20h16 M4 17V5 M8 16v-4 M12 16V9 M16 16V5 M20 16v-7",
    notifications: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4",
    settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6L7 7 M17 17l1.4 1.4 M18.4 5.6L17 7 M7 17l-1.4 1.4",
  };
  return (
    <svg {...placement} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

function priorityWeight(priority: 'urgent' | 'high' | 'normal' | 'low'): number {
  if (priority === 'urgent') return 4;
  if (priority === 'high') return 3;
  if (priority === 'normal') return 2;
  return 1;
}

// Alias utilisé pour les propositions stockées en DB
function proposalPriorityWeight(priority: string): number {
  if (priority === 'urgent') return 4;
  if (priority === 'high') return 3;
  if (priority === 'normal') return 2;
  return 1;
}

function suggestionPriorityPill(priority: 'urgent' | 'high' | 'normal' | 'low'): string {
  if (priority === 'urgent') return 'border-rose-300/45 bg-rose-500/20 text-rose-100';
  if (priority === 'high') return 'border-amber-300/45 bg-amber-500/20 text-amber-100';
  if (priority === 'normal') return 'border-cyan-300/40 bg-cyan-500/20 text-cyan-100';
  return 'border-slate-300/35 bg-slate-500/20 text-slate-200';
}

function uniqueNormalizedEmails(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const raw = String(value || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(raw);
  }

  return result;
}

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
