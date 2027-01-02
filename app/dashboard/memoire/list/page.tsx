'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { getAuthHeaders } from '@/lib/auth/clientSession';
import { useI18n } from '@/components/providers/LanguageProvider';
import { MEMORY_TEMPLATES, type FieldTemplate } from '@/lib/memoryTemplates';
import { getPrimaryMemoryPhotoUrl, parseMemoryPhotoUrls } from '@/lib/memoryPhotoValue';

import {readMemoryCode,rememberMemoryCode,clearMemoryCode} from '@/lib/memory/clientUnlock';
import {mergeMissingFields} from '@/lib/memory/rescan';

type AvailableType={id:string;templateId:string;name:string;fields:{id:string;label:string;type:FieldTemplate['field_type'];options:string[]|null}[]};
type RescanResult={categoryId:string;categoryName:string;suggestedTemplateId:string;fields:AvailableType['fields'];photoCount:number;parsed:{title:string;summary:string;structured_data:{template_fields:Record<string,string>;keywords:string[]}};rawText:string};
const categoryStyle:Record<string,string>={wines:'rose',spirits:'amber',restaurants:'orange',places:'teal',hotels:'teal',books:'violet',movies:'indigo',cars:'blue',contacts:'sky',ideas:'yellow',learnings:'emerald',other:'slate'};
const categoryColor:Record<string,string>={rose:'#f4a6b8',amber:'#f6c982',orange:'#f2b29a',teal:'#75d9cf',violet:'#cab4ff',indigo:'#a4baff',blue:'#85b5ff',sky:'#8ed8fa',yellow:'#f8df98',emerald:'#91dfb6',slate:'#aec0d2'};
const accentFor=(id:string)=>categoryColor[categoryStyle[id]||'slate'];
const iconFor=(id:string)=>MEMORY_TEMPLATES[id]?.icon||'✦';

type Memory = {
  id: string;
  title: string;
  type: string;
  content: string | null;
  structured_data: Record<string, unknown>;
  source_image?: string | null;
  rating: number | null;
  created_at: string;
};

type MemoryRelation = {
  id: string;
  relationType: string;
  relatedMemory: {
    id: string;
    title: string;
    type: string;
    rating: number | null;
  };
};

type TemplateFieldValues = Record<string, string>;

type ThemeProfile = {
  tokenSet: Set<string>;
  frequency: number;
};

type EnrichedMemory = Memory & {
  theme: string;
  categoryId: string;
  categoryLabel: string;
  scanDetail: string;
  thumbnail: string | null;
  searchableText: string;
  relevanceScore: number;
  effectiveRating: number;
  wineYear: string;
  wineColor: string;
  movieWatchStatusLabel: string | null;
};

type MemoryCategory = {
  id: string;
  labels: {
    fr: string;
    en: string;
    es: string;
  };
};

const MEMORY_CATEGORIES: MemoryCategory[] = [
  { id: 'wines', labels: { fr: 'Mes Vins', en: 'My Wines', es: 'Mis Vinos' } },
  { id: 'spirits', labels: { fr: 'Mes Spiritueux', en: 'My Spirits', es: 'Mis Destilados' } },
  { id: 'restaurants', labels: { fr: 'Mes Restaurants', en: 'My Restaurants', es: 'Mis Restaurantes' } },
  { id: 'places', labels: { fr: 'Mes Lieux', en: 'My Places', es: 'Mis Lugares' } },
  { id: 'books', labels: { fr: 'Mes Livres', en: 'My Books', es: 'Mis Libros' } },
  { id: 'movies', labels: { fr: 'Mes Films', en: 'My Movies', es: 'Mis Peliculas' } },
  { id: 'cars', labels: { fr: 'Mes Voitures', en: 'My Cars', es: 'Mis Coches' } },
  { id: 'contacts', labels: { fr: 'Mes Contacts', en: 'My Contacts', es: 'Mis Contactos' } },
  { id: 'ideas', labels: { fr: 'Mes Idees', en: 'My Ideas', es: 'Mis Ideas' } },
  { id: 'learnings', labels: { fr: 'Mes Apprentissages', en: 'My Learnings', es: 'Mis Aprendizajes' } },
  { id: 'other', labels: { fr: 'Autres', en: 'Others', es: 'Otros' } },
];

const CATEGORY_BY_ID = new Map(MEMORY_CATEGORIES.map((entry) => [entry.id, entry]));

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  wines: ['wine', 'vin', 'bordeaux', 'champagne', 'domaine', 'degustation'],
  spirits: ['whisky', 'rhum', 'gin', 'vodka', 'tequila', 'spirit'],
  restaurants: ['restaurant', 'cuisine', 'menu', 'plat', 'food'],
  places: ['lieu', 'place', 'ville', 'pays', 'travel', 'trip'],
  books: ['livre', 'book', 'auteur', 'author', 'lecture'],
  movies: ['film', 'movie', 'serie', 'series', 'realisateur', 'director'],
  cars: ['car', 'voiture', 'modele', 'motorisation', 'marque auto'],
  contacts: ['contact', 'carte de visite', 'business card', 'societe', 'email', 'telephone'],
  ideas: ['idea', 'idee', 'concept', 'business'],
  learnings: ['learning', 'apprentissage', 'lecon', 'lesson', 'formation'],
};

const DETECTED_THEME_LABELS: Record<string, { fr: string; en: string; es: string }> = {
  wine_label: { fr: 'Vin', en: 'Wine', es: 'Vino' },
  invoice: { fr: 'Facture', en: 'Invoice', es: 'Factura' },
  receipt: { fr: 'Ticket', en: 'Receipt', es: 'Recibo' },
  business_card: { fr: 'Carte de visite', en: 'Business card', es: 'Tarjeta' },
  document: { fr: 'Document', en: 'Document', es: 'Documento' },
  product: { fr: 'Produit', en: 'Product', es: 'Producto' },
  note: { fr: 'Note', en: 'Note', es: 'Nota' },
  unknown: { fr: 'General', en: 'General', es: 'General' },
};

const MOVIE_WATCH_STATUS_LABELS: Record<'fr' | 'en' | 'es', { watched: string; toWatch: string }> = {
  fr: { watched: 'Film vu', toWatch: 'Film a voir' },
  en: { watched: 'Watched', toWatch: 'To watch' },
  es: { watched: 'Ya visto', toWatch: 'Por ver' },
};

function safeString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

function toNumericRating(value: unknown): number {
  const numeric = Number(String(value || '').replace(',', '.').trim());
  if (!Number.isFinite(numeric)) return 0;
  const rounded = Math.round(numeric);
  if (rounded < 1 || rounded > 5) return 0;
  return rounded;
}

function getTemplateField(structured: Record<string, unknown>, key: string): string {
  const nested =
    structured.template_fields && typeof structured.template_fields === 'object'
      ? (structured.template_fields as Record<string, unknown>)
      : {};

  const nestedValue = safeString(nested[key]).trim();
  if (nestedValue) return nestedValue;
  return safeString(structured[key]).trim();
}

function getEffectiveRating(memory: Memory): number {
  if ((memory.rating || 0) > 0) return Number(memory.rating || 0);

  const structured = memory.structured_data || {};
  const candidates = [
    getTemplateField(structured, 'note_personnelle'),
    getTemplateField(structured, 'impact'),
    getTemplateField(structured, 'potentiel_business'),
    getTemplateField(structured, 'rating'),
  ];

  for (const candidate of candidates) {
    const parsed = toNumericRating(candidate);
    if (parsed > 0) return parsed;
  }

  return 0;
}

function getWineYear(memory: Memory): string {
  const structured = memory.structured_data || {};
  const candidates = [
    getTemplateField(structured, 'annee'),
    getTemplateField(structured, 'year'),
    safeString(structured.vintage).trim(),
  ];

  for (const candidate of candidates) {
    const match = candidate.match(/\b(19\d{2}|20\d{2})\b/);
    if (match) return match[1];
  }

  return '-';
}

function getWineColor(memory: Memory): string {
  const structured = memory.structured_data || {};
  const candidates = [
    getTemplateField(structured, 'type'),
    getTemplateField(structured, 'couleur'),
    safeString(structured.color).trim(),
  ];

  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase();
    if (normalized.includes('rouge') || normalized.includes('red')) return 'Rouge';
    if (normalized.includes('blanc') || normalized.includes('white')) return 'Blanc';
    if (normalized.includes('rose') || normalized.includes('rosé') || normalized.includes('pink')) return 'Rose';
    if (normalized.includes('champagne') || normalized.includes('sparkling')) return 'Champagne';
    if (candidate.trim()) return candidate.trim();
  }

  return '-';
}

function getMovieWatchStatusLabel(args: {
  categoryId: string;
  effectiveRating: number;
  language: 'fr' | 'en' | 'es';
}): string | null {
  const { categoryId, effectiveRating, language } = args;
  if (categoryId !== 'movies') return null;

  const labels = MOVIE_WATCH_STATUS_LABELS[language] || MOVIE_WATCH_STATUS_LABELS.fr;
  return effectiveRating > 0 ? labels.watched : labels.toWatch;
}

function toFieldKey(label: string): string {
  return label
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '_');
}

function getTemplateFieldsFromMemory(memory: Memory, templateId: string): TemplateFieldValues {
  const structured = memory.structured_data || {};
  const nested =
    structured.template_fields && typeof structured.template_fields === 'object'
      ? (structured.template_fields as Record<string, unknown>)
      : {};
  const template = MEMORY_TEMPLATES[templateId];
  if (!template) return {};

  const result: TemplateFieldValues = {};
  for (const field of template.fields) {
    const key = toFieldKey(field.label);
    const nestedValue = safeString(nested[key]);
    const directValue = safeString((structured as Record<string, unknown>)[key]);
    result[key] = nestedValue || directValue || '';
  }

  return result;
}

function renderTemplateFieldInput(args: {
  field: FieldTemplate;
  value: string;
  onChange: (next: string) => void;
}): React.ReactNode {
  const { field, value, onChange } = args;

  if (field.field_type === 'textarea') {
    return (
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
      />
    );
  }

  if (field.field_type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
    return (
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
      >
        <option value="">--</option>
        {field.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }

  if (field.field_type === 'rating') {
    return (
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
      >
        <option value="">--</option>
        {[1, 2, 3, 4, 5].map((entry) => (
          <option key={entry} value={String(entry)}>
            {entry}
          </option>
        ))}
      </select>
    );
  }

  const typeMap: Record<string, string> = {
    number: 'number',
    date: 'date',
    email: 'email',
    phone: 'tel',
    url: 'url',
  };

  const inputType = typeMap[field.field_type] || 'text';

  return (
    <input
      type={inputType}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
    />
  );
}

function truncate(value: string, max = 160): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max).trim()}...`;
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3)
    .slice(0, 120);
}

function getTheme(memory: Memory, language: 'fr' | 'en' | 'es'): string {
  const structured = memory.structured_data || {};
  const explicitTheme = safeString(structured.theme || structured.category || structured.topic).trim();
  if (explicitTheme) return explicitTheme;

  const detectedType = safeString(structured.detected_type).trim().toLowerCase();
  if (detectedType && DETECTED_THEME_LABELS[detectedType]) {
    return DETECTED_THEME_LABELS[detectedType][language];
  }

  const type = memory.type?.trim();
  if (type) {
    return type
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  return 'General';
}

function getCategoryLabel(categoryId: string, language: 'fr' | 'en' | 'es'): string {
  return CATEGORY_BY_ID.get(categoryId)?.labels?.[language] || MEMORY_TEMPLATES[categoryId]?.name || CATEGORY_BY_ID.get('other')?.labels?.[language] || 'Autres';
}

function detectCategoryId(memory: Memory): string {
  const structured = memory.structured_data || {};

  const explicitCategory = safeString(structured.category_id || structured.template_id)
    .trim()
    .toLowerCase();
  if (explicitCategory && (CATEGORY_BY_ID.has(explicitCategory)||MEMORY_TEMPLATES[explicitCategory])) {
    return explicitCategory;
  }

  const explicitTheme = safeString(structured.theme || structured.category || structured.topic)
    .trim()
    .toLowerCase();

  const detectedType = safeString(structured.detected_type)
    .trim()
    .toLowerCase();

  if (detectedType === 'wine_label') return 'wines';
  if (detectedType === 'invoice' || detectedType === 'receipt') return 'learnings';
  if (detectedType === 'business_card') return 'contacts';

  const raw = [
    memory.type || '',
    memory.title || '',
    memory.content || '',
    explicitTheme,
    detectedType,
  ]
    .join(' ')
    .toLowerCase();

  for (const [categoryId, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some((keyword) => raw.includes(keyword))) {
      return categoryId;
    }
  }

  return 'other';
}

function getScanDetail(memory: Memory): string {
  const structured = memory.structured_data || {};
  const fromStructured = [
    safeString(structured.summary),
    safeString(structured.description),
    safeString(structured.raw_ocr_text),
  ]
    .find((entry) => entry.trim().length > 0)
    ?.trim();

  if (fromStructured) {
    return truncate(fromStructured.replace(/\s+/g, ' '), 180);
  }

  const content = safeString(memory.content).trim();
  if (content) {
    return truncate(content.replace(/\s+/g, ' '), 180);
  }

  return '';
}

function getThumbnail(memory: Memory): string | null {
  const source = getPrimaryMemoryPhotoUrl(safeString(memory.source_image).trim());
  if (!source) return null;

  const isDataImage = source.startsWith('data:image/');
  const isUrlImage = source.startsWith('http://') || source.startsWith('https://');
  return isDataImage || isUrlImage ? source : null;
}

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function MemoryListPage() {
  const MODAL_ANIMATION_MS = 180;
  const { t, language } = useI18n();
  const locale = language === 'en' ? 'en-US' : language === 'es' ? 'es-ES' : 'fr-FR';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Memory[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [relations, setRelations] = useState<MemoryRelation[]>([]);
  const [activeTheme, setActiveTheme] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'board'>('cards');
  const [validationCode, setValidationCode] = useState(readMemoryCode);
  const [availableTypes,setAvailableTypes]=useState<AvailableType[]>([]);
  const [editTypeId,setEditTypeId]=useState('');
  const [rescanning,setRescanning]=useState(false);
  const rescanLock=useRef(false);
  const [rescanResult,setRescanResult]=useState<RescanResult|null>(null);
  const [rescanError,setRescanError]=useState('');
  const [rescanNotice,setRescanNotice]=useState('');
  const [movingMemoryId, setMovingMemoryId] = useState<string | null>(null);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTheme, setEditTheme] = useState('');
  const [editTemplateId, setEditTemplateId] = useState<string>('other');
  const [editTemplateFields, setEditTemplateFields] = useState<TemplateFieldValues>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);
  const [previewPhotoSrc, setPreviewPhotoSrc] = useState<string | null>(null);
  const [previewPhotoTitle, setPreviewPhotoTitle] = useState<string>('');
  const [isDetailModalClosing, setIsDetailModalClosing] = useState(false);
  const [isEditModalClosing, setIsEditModalClosing] = useState(false);
  const [isPhotoModalClosing, setIsPhotoModalClosing] = useState(false);
  const detailModalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editModalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoModalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draftItems = useMemo(() => {
    return items.map((memory) => {
      const theme = getTheme(memory, language);
      const typeId=safeString(memory.structured_data?.memory_type_id);
      const custom=availableTypes.find(x=>x.id===typeId&&x.templateId==='other');
      const categoryId = custom?.id||detectCategoryId(memory);
      const categoryLabel = custom?.name||getCategoryLabel(categoryId, language);
      const scanDetail = getScanDetail(memory);
      const thumbnail = getThumbnail(memory);
      const searchableText = [memory.title, memory.type, memory.content || '', theme, categoryLabel, scanDetail]
        .join(' ')
        .toLowerCase();
      const tokenSet = new Set(tokenize(searchableText));
      const effectiveRating = getEffectiveRating(memory);
      const wineYear = getWineYear(memory);
      const wineColor = getWineColor(memory);
      const movieWatchStatusLabel = getMovieWatchStatusLabel({
        categoryId,
        effectiveRating,
        language,
      });

      return {
        ...memory,
        theme,
        categoryId,
        categoryLabel,
        scanDetail,
        thumbnail,
        searchableText,
        tokenSet,
        effectiveRating,
        wineYear,
        wineColor,
        movieWatchStatusLabel,
      };
    });
  }, [items, language,availableTypes]);

  const themeProfiles = useMemo(() => {
    const buckets = new Map<string, Map<string, number>>();

    for (const item of draftItems) {
      const map = buckets.get(item.categoryLabel) || new Map<string, number>();
      for (const token of item.tokenSet) {
        map.set(token, (map.get(token) || 0) + 1);
      }
      buckets.set(item.categoryLabel, map);
    }

    const profiles = new Map<string, ThemeProfile>();
    for (const [theme, tokenMap] of buckets.entries()) {
      const sortedTokens = Array.from(tokenMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 24)
        .map(([token]) => token);

      profiles.set(theme, {
        tokenSet: new Set(sortedTokens),
        frequency: tokenMap.size,
      });
    }

    return profiles;
  }, [draftItems]);

  const enrichedItems = useMemo<EnrichedMemory[]>(() => {
    return draftItems.map((item) => {
      const profile = themeProfiles.get(item.categoryLabel);
      const overlap = profile
        ? Array.from(item.tokenSet).filter((token) => profile.tokenSet.has(token)).length
        : 0;
      const semanticDensity = profile ? overlap / Math.max(1, profile.tokenSet.size) : 0;
      const ratingBoost = item.effectiveRating / 5;
      const recencyBoost = Math.max(0, 1 - (Date.now() - new Date(item.created_at).getTime()) / (1000 * 60 * 60 * 24 * 45));

      const relevanceScore = Number((semanticDensity * 0.55 + ratingBoost * 0.25 + recencyBoost * 0.2).toFixed(3));

      return {
        ...item,
        relevanceScore,
      };
    });
  }, [draftItems, themeProfiles]);

  const themeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of enrichedItems) {
      counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1);
    }

    return Array.from(counts.entries())
      .map(([categoryId, count]) => ({
        categoryId,
        categoryLabel: enrichedItems.find(m=>m.categoryId===categoryId)?.categoryLabel||getCategoryLabel(categoryId, language),
        count,
      }))
      .sort((a, b) => b.count - a.count || a.categoryLabel.localeCompare(b.categoryLabel));
  }, [enrichedItems, language]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();

    const selected = enrichedItems.filter((item) => {
      if (activeTheme !== 'all' && item.categoryId !== activeTheme) return false;
      if (query && !item.searchableText.includes(query)) return false;
      return true;
    });

    return selected.sort((a, b) => b.relevanceScore - a.relevanceScore);
  }, [enrichedItems, activeTheme, search]);

  const boardThemes = useMemo(() => [...new Set([...themeCounts.map(x=>x.categoryId),...MEMORY_CATEGORIES.map(x=>x.id)])], [themeCounts]);

  const selectedMemory = useMemo(
    () => (selectedId ? enrichedItems.find((item) => item.id === selectedId) || null : null),
    [enrichedItems, selectedId]
  );

  const editMemory=items.find(m=>m.id===editingMemoryId);
  const editPhotos=parseMemoryPhotoUrls(editMemory?.source_image);
  const editType=availableTypes.find(x=>x.id===editTypeId)||availableTypes.find(x=>x.templateId===editTemplateId&&editTemplateId!=='other');
  const editFields:FieldTemplate[]=editType?editType.fields.map(f=>({label:f.label,field_type:f.type,options:f.options||undefined})):MEMORY_TEMPLATES[editTemplateId]?.fields||[];
  const knownKeys=new Set(editFields.map(f=>toFieldKey(f.label)));
  const extraFields=Object.keys(editTemplateFields).filter(k=>!knownKeys.has(k));
  const suggestedFields=rescanResult?.parsed.structured_data.template_fields||{};
  const suggestedChanges=Object.entries(suggestedFields).filter(([k,v])=>v.trim()&&editTemplateFields[k]?.trim()!==v.trim());
  const canRewrite=!!rescanResult&&(suggestedChanges.length>0||rescanResult.parsed.title!==editTitle||rescanResult.parsed.summary&&rescanResult.parsed.summary!==editContent);

  async function loadMemories() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/memory/cards?limit=300', {
        headers: await getAuthHeaders(false),
      });
      const json = await response.json();
      if (!response.ok) {
        setError(json?.error || t('memory.list.errors.load'));
        return;
      }

      const memoryItems = (json.memories || []) as Memory[];
      setItems(memoryItems);
    } catch {
      setError(t('memory.list.errors.network'));
    } finally {
      setLoading(false);
    }
  }

  async function loadRelations(memoryId: string) {
    try {
      const response = await fetch(`/api/memory/relations/${memoryId}`, {
        headers: await getAuthHeaders(false),
      });
      const json = await response.json();
      if (!response.ok) {
        setRelations([]);
        return;
      }
      setRelations((json.relations || []) as MemoryRelation[]);
    } catch {
      setRelations([]);
    }
  }

  async function setRating(memoryId: string, rating: number) {
    const response = await fetch(`/api/memory/cards/${memoryId}/rating`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ rating }),
    });

    if (!response.ok) return;
    await loadMemories();
    await loadRelations(memoryId);
  }

  async function moveMemoryToTheme(memoryId: string, targetThemeCategoryId: string) {
    const memory = items.find((entry) => entry.id === memoryId);
    if (!memory) return;
    const targetType=availableTypes.find(x=>x.id===targetThemeCategoryId||x.templateId===targetThemeCategoryId);
    const targetTemplate=targetType?.templateId||targetThemeCategoryId;

    if (!validationCode.trim()) {
      setError(t('memory.list.validationCodeRequiredToMove'));
      return;
    }

    setMovingMemoryId(memoryId);
    setError(null);

    try {
      const response = await fetch(`/api/memory/cards/${memoryId}`, {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          validationCode,
          structured_data: {
            ...(memory.structured_data || {}),
            theme: targetType?.name||getCategoryLabel(targetThemeCategoryId, language),
            category_id: targetTemplate,
            template_id: targetTemplate,
            memory_type_id:targetType?.id||null,memory_type_name:targetType?.name||null,
          },
        }),
      });

      const json = await response.json();
      if (!response.ok) {
        setError(json?.error || t('memory.list.moveError'));
        return;
      }

      setItems((current) =>
        current.map((entry) =>
          entry.id === memoryId
            ? {
                ...entry,
                structured_data: {
                  ...(entry.structured_data || {}),
                  theme: targetType?.name||getCategoryLabel(targetThemeCategoryId, language),
                  category_id: targetTemplate,
                  template_id: targetTemplate,memory_type_id:targetType?.id||null,memory_type_name:targetType?.name||null,
                },
              }
            : entry
        )
      );
    } catch {
      setError(t('memory.list.errors.network'));
    } finally {
      setMovingMemoryId(null);
    }
  }

  function openEdit(memory: EnrichedMemory) {
    if(rescanLock.current)return;
    if (editModalTimerRef.current) {
      clearTimeout(editModalTimerRef.current);
      editModalTimerRef.current = null;
    }
    setIsEditModalClosing(false);

    const structured = memory.structured_data || {};
    const rawTemplate=String(structured.template_id || structured.category_id || memory.categoryId || 'other');
    const templateId=MEMORY_TEMPLATES[rawTemplate]?rawTemplate:availableTypes.find(x=>x.id===safeString(structured.memory_type_id))?.templateId|| (MEMORY_TEMPLATES[memory.categoryId]?memory.categoryId:'other');

    setEditingMemoryId(memory.id);
    setEditTitle(memory.title || '');
    setEditContent(memory.content || '');
    setEditTheme(memory.categoryLabel || 'General');
    setEditTemplateId(templateId);
    setEditTypeId(safeString(structured.memory_type_id));
    const nested=structured.template_fields&&typeof structured.template_fields==='object'?structured.template_fields as Record<string,unknown>:{};
    const customFields=availableTypes.find(x=>x.id===safeString(structured.memory_type_id))?.fields||[];
    const direct=Object.fromEntries(customFields.map(f=>[toFieldKey(f.label),getTemplateField(structured,toFieldKey(f.label))]));
    const values=Object.fromEntries(Object.entries(nested).filter(([,v])=>typeof v==='string'||typeof v==='number').map(([k,v])=>[k,String(v)]));
    setEditTemplateFields({...getTemplateFieldsFromMemory(memory,templateId),...direct,...values});
    setRescanResult(null);setRescanError('');setRescanNotice('');
    setError(null);
  }

  function finalizeCloseEdit() {
    setEditingMemoryId(null);
    setEditTitle('');
    setEditContent('');
    setEditTheme('');
    setEditTemplateId('other');
    setEditTemplateFields({});
    setSavingEdit(false);setEditTypeId('');setRescanResult(null);setRescanError('');setRescanNotice('');
  }

  function closeEdit() {
    if (isEditModalClosing||rescanLock.current||savingEdit) return;
    setIsEditModalClosing(true);

    if (editModalTimerRef.current) {
      clearTimeout(editModalTimerRef.current);
    }

    editModalTimerRef.current = setTimeout(() => {
      finalizeCloseEdit();
      setIsEditModalClosing(false);
      editModalTimerRef.current = null;
    }, MODAL_ANIMATION_MS);
  }

  async function saveEdit() {
    if (!editingMemoryId||rescanLock.current) return;

    if (!validationCode.trim()) {
      setRescanError(t('memory.list.validationCodeRequiredToEdit'));
      return;
    }

    const memory = items.find((entry) => entry.id === editingMemoryId);
    if (!memory) return;

    const previousNested=memory.structured_data?.template_fields;
    const retained=previousNested&&typeof previousNested==='object'?Object.fromEntries(Object.entries(previousNested).filter(([k,v])=>!(k in editTemplateFields)&&typeof v!=='string'&&typeof v!=='number')):{};
    const cleanTemplateFields = {...retained,...Object.fromEntries(
      Object.entries(editTemplateFields)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => value.length > 0)
    )};

    setSavingEdit(true);
    setRescanError('');
    setError(null);

    try {
      const response = await fetch(`/api/memory/cards/${editingMemoryId}`, {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          validationCode,
          title: editTitle.trim(),
          content: editContent,
          structured_data: {
            ...(memory.structured_data || {}),
            theme: editTheme.trim() || 'General',
            category_id: editTemplateId,
            template_id: editTemplateId,
            template_fields: cleanTemplateFields,
            ...(rescanResult?{
              summary:editContent,
              keywords:[...new Set([...(Array.isArray(memory.structured_data?.keywords)?memory.structured_data.keywords.filter((x:unknown)=>typeof x==='string'):[]),...rescanResult.parsed.structured_data.keywords])].slice(0,40),
              ...(rescanResult.rawText?{raw_ocr_text:rescanResult.rawText}:{}),
            }:{}),
            ...(editType?{memory_type_id:editType.id,memory_type_name:editType.name}:editTypeId?{}:{memory_type_id:null,memory_type_name:null}),
          },
        }),
      });

      const json = await response.json();
      if (!response.ok) {
        setRescanError(json?.error || t('memory.list.editError'));
        return;
      }

      if(json.memory?.id===editingMemoryId){
        setItems(current=>current.map(entry=>entry.id===editingMemoryId?{...entry,...json.memory}:entry));
      }
      rememberMemoryCode(validationCode);
      closeEdit();
    } catch {
      setRescanError(t('memory.list.errors.network'));
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteMemory(memoryId: string) {
    if (!window.confirm(t('memory.list.deleteConfirm'))) {
      return;
    }

    setDeletingMemoryId(memoryId);
    setError(null);

    try {
      const response = await fetch(`/api/memory/cards/${memoryId}`, {
        method: 'DELETE',
        headers: await getAuthHeaders(false),
      });

      const json = await response.json();
      if (!response.ok) {
        setError(json?.error || t('memory.list.deleteError'));
        return;
      }

      setItems((current) => current.filter((entry) => entry.id !== memoryId));
      setRelations((current) => current.filter((entry) => entry.relatedMemory.id !== memoryId));
      if (selectedId === memoryId) {
        setSelectedId(null);
      }
    } catch {
      setError(t('memory.list.errors.network'));
    } finally {
      setDeletingMemoryId(null);
    }
  }

  function handleEditTemplateChange(nextTemplateId: string) {
    const next=availableTypes.find(x=>x.id===nextTemplateId);
    setEditTemplateId(next?.templateId||nextTemplateId);
    setEditTypeId(next?.id||'');
    if(next)setEditTheme(next.name);
    setRescanResult(null);setRescanNotice('');setRescanError('');
  }

  async function rescanEdit(){
    if(!editingMemoryId||rescanLock.current||savingEdit||!editPhotos.length)return;
    if(!validationCode.trim()){setRescanError('Saisis ton code de validation IA ci-dessous.');return;}
    rescanLock.current=true;setRescanning(true);setRescanError('');setRescanNotice('');setRescanResult(null);
    try{
      const response=await fetch('/api/memory/cards/'+encodeURIComponent(editingMemoryId)+'/rescan',{method:'POST',headers:await getAuthHeaders(),body:JSON.stringify({validationCode,categoryId:editType?.id||editTypeId||editTemplateId})});
      const result=await response.json();
      if(!response.ok){if(response.status===401)clearMemoryCode();throw Error(result.error||'Analyse impossible.');}
      const next=result as RescanResult;
      rememberMemoryCode(validationCode);
      setRescanResult(next);
      // A generic memory can adopt the detected field definitions while keeping existing data.
      if(editTemplateId==='other'&&!editTypeId&&!editType){
        setEditTemplateId(next.suggestedTemplateId);setEditTypeId(next.categoryId);setEditTheme(next.categoryName);
      }
      setAvailableTypes(current=>current.some(x=>x.id===next.categoryId)?current:[...current,{id:next.categoryId,templateId:next.suggestedTemplateId,name:next.categoryName,fields:next.fields}]);
      const fields=next.parsed.structured_data.template_fields;
      const filled=Object.entries(fields).filter(([k,v])=>v.trim()&&!editTemplateFields[k]?.trim()).length;
      setEditTemplateFields(current=>mergeMissingFields(current,fields));
      if(!editTitle.trim())setEditTitle(next.parsed.title);
      if(!editContent.trim())setEditContent(next.parsed.summary);
      setRescanNotice(next.photoCount+' photo(s) analysée(s) · '+filled+' champ(s) complété(s). Vérifie puis enregistre.');
    }catch(e){setRescanError(e instanceof Error?e.message:'Analyse impossible.');}
    finally{rescanLock.current=false;setRescanning(false);}
  }
  function applyRescanRewrite(){
    if(!rescanResult)return;
    setEditTemplateFields(current=>({...current,...suggestedFields}));
    if(rescanResult.parsed.title.trim())setEditTitle(rescanResult.parsed.title);
    if(rescanResult.parsed.summary.trim())setEditContent(rescanResult.parsed.summary);
    setRescanNotice('Proposition IA appliquée au brouillon. Vérifie puis enregistre.');
  }

  function openPhotoPreview(src: string, title: string) {
    if (photoModalTimerRef.current) {
      clearTimeout(photoModalTimerRef.current);
      photoModalTimerRef.current = null;
    }
    setIsPhotoModalClosing(false);
    setPreviewPhotoSrc(src);
    setPreviewPhotoTitle(title);
  }

  function closePhotoPreview() {
    if (isPhotoModalClosing) return;
    setIsPhotoModalClosing(true);

    if (photoModalTimerRef.current) {
      clearTimeout(photoModalTimerRef.current);
    }

    photoModalTimerRef.current = setTimeout(() => {
      setPreviewPhotoSrc(null);
      setPreviewPhotoTitle('');
      setIsPhotoModalClosing(false);
      photoModalTimerRef.current = null;
    }, MODAL_ANIMATION_MS);
  }

  function closeSelectedMemoryModal() {
    if (!selectedMemory || isDetailModalClosing) return;
    setIsDetailModalClosing(true);

    if (detailModalTimerRef.current) {
      clearTimeout(detailModalTimerRef.current);
    }

    detailModalTimerRef.current = setTimeout(() => {
      setSelectedId(null);
      setIsDetailModalClosing(false);
      detailModalTimerRef.current = null;
    }, MODAL_ANIMATION_MS);
  }

  useEffect(() => {
    loadMemories();
    void (async()=>{try{const r=await fetch('/api/memory/types',{headers:await getAuthHeaders(false)});const j=await r.json();if(r.ok)setAvailableTypes(j.types||[]);}catch{}})();
  }, []);

  useEffect(() => {
    if (!selectedMemory) {
      setRelations([]);
      return;
    }

    loadRelations(selectedMemory.id);
  }, [selectedMemory?.id]);

  useEffect(() => {
    if (!editingMemoryId && !previewPhotoSrc && !selectedMemory) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [editingMemoryId, previewPhotoSrc, selectedMemory]);

  useEffect(() => {
    if (!selectedMemory) return;
    setIsDetailModalClosing(false);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeSelectedMemoryModal();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMemory]);

  useEffect(() => {
    if (!previewPhotoSrc) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closePhotoPreview();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewPhotoSrc]);

  useEffect(() => {
    return () => {
      if (detailModalTimerRef.current) clearTimeout(detailModalTimerRef.current);
      if (editModalTimerRef.current) clearTimeout(editModalTimerRef.current);
      if (photoModalTimerRef.current) clearTimeout(photoModalTimerRef.current);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_right,_#1f3b4d_0%,_#0f172a_48%,_#020617_100%)] p-3 text-white sm:p-6">
      <div className="mx-auto max-w-7xl space-y-4 pb-20">
        <header className="rounded-3xl border border-cyan-300/15 bg-gradient-to-br from-[#182d3b] to-[#141e2e] p-4 shadow-lg sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{t('memory.list.title')}</h1>
              
            </div>
            <div className="flex gap-2">
              <Link
                href="/dashboard/memoire/scan"
                className="rounded-xl bg-emerald-300 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-200 sm:text-sm"
              >
                {t('memory.assistantScan')}
              </Link>
              <Link
                href="/dashboard/memoire"
                className="rounded-md border border-slate-600 px-3 py-1.5 text-xs font-medium hover:bg-slate-700 sm:text-sm"
              >
                {t('common.back')}
              </Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-5">
            <div><span className="text-3xl font-semibold tabular-nums text-emerald-200">{items.length}</span> <span className="text-xs text-slate-400">{t('memory.list.totalCards')}</span></div>
            <div><span className="text-xl font-semibold text-slate-200">{themeCounts.length}</span> <span className="text-xs text-slate-400">{t('memory.list.themesCount')}</span></div>
          </div>
        </header>

        <section className="rounded-2xl border border-slate-700 bg-slate-900/60 p-2.5 backdrop-blur sm:p-3">
          <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_220px_auto]">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('memory.list.searchPlaceholder')}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[13px] text-white outline-none focus:border-cyan-400"
            />
            <input
              type="password"
              value={validationCode}
              onChange={(event) => setValidationCode(event.target.value)}
              placeholder={t('memory.list.validationCodePlaceholder')}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[13px] text-white outline-none focus:border-cyan-400"
            />

            <div className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800/70 p-1">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`rounded px-3 py-1.5 text-[11px] font-semibold sm:text-xs ${
                  viewMode === 'cards'
                    ? 'bg-cyan-400 text-black'
                    : 'text-slate-200 hover:bg-slate-700'
                }`}
              >
                {t('memory.list.cardsView')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`rounded px-3 py-1.5 text-[11px] font-semibold sm:text-xs ${
                  viewMode === 'board'
                    ? 'bg-cyan-400 text-black'
                    : 'text-slate-200 hover:bg-slate-700'
                }`}
              >
                {t('memory.list.boardView')}
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2" aria-label="Catégories">
            <button type="button" aria-pressed={activeTheme==='all'} onClick={()=>setActiveTheme('all')} className={'rounded-full border px-3 py-2 text-xs '+(activeTheme==='all'?'border-emerald-300 bg-emerald-300/15 text-emerald-200':'border-white/10 text-slate-300')}>{t('memory.list.allThemes')} · {items.length}</button>
            {themeCounts.map(entry=><button type="button" key={entry.categoryId} aria-pressed={activeTheme===entry.categoryId} onClick={()=>setActiveTheme(activeTheme===entry.categoryId?'all':entry.categoryId)} className="flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs" style={{borderColor:activeTheme===entry.categoryId?accentFor(entry.categoryId):'#ffffff19',color:accentFor(entry.categoryId),background:activeTheme===entry.categoryId?accentFor(entry.categoryId)+'20':'transparent'}}><span aria-hidden>{iconFor(entry.categoryId)}</span><span>{entry.categoryLabel}</span><span className="opacity-70">{entry.count}</span></button>)}
          </div>
          {viewMode==='board'&&<p className="mt-2 text-xs text-slate-400">Déplace les fiches entre les catégories pour les classer.</p>}
        </section>

        {error && (
          <div className="rounded-lg border border-red-400/60 bg-red-500/10 p-3 text-sm text-red-100">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-6 text-sm text-slate-300">
            {t('common.loading')}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-6 text-sm text-slate-300">
            {t('memory.list.emptyFiltered')}
          </div>
        ) : viewMode === 'board' ? (
          <section className="overflow-auto rounded-2xl border border-slate-700 bg-slate-900/60 p-3 sm:p-4">
            <div className="flex min-w-max gap-4">
              {boardThemes.map((theme) => {
                const columnItems = filteredItems.filter((item) => item.categoryId === theme);
                return (
                  <div
                    key={theme}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const memoryId = event.dataTransfer.getData('text/memory-id');
                      if (memoryId) {
                        void moveMemoryToTheme(memoryId, theme);
                      }
                    }}
                    className="w-64 shrink-0 rounded-2xl border bg-[#122131] p-3" style={{borderColor:accentFor(theme)+'50'}}
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-sm font-semibold" style={{color:accentFor(theme)}}>{iconFor(theme)} {themeCounts.find(x=>x.categoryId===theme)?.categoryLabel||getCategoryLabel(theme, language)}</p>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">{columnItems.length}</span>
                    </div>

                    <div className="space-y-2">
                      {columnItems.map((memory) => (
                        <div
                          key={memory.id}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData('text/memory-id', memory.id);
                          }}
                          className="w-full rounded-lg border border-slate-700 bg-slate-800/70 p-2 text-left hover:border-cyan-400"
                        >
                          {memory.thumbnail&&<button type="button" onClick={()=>setSelectedId(memory.id)} className="mb-2 block h-28 w-full overflow-hidden rounded-lg bg-slate-950/60"><img src={memory.thumbnail} loading="lazy" alt={memory.title} className="h-full w-full object-contain"/></button>}
                          <div className="mb-2 flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedId(memory.id)}
                              className="line-clamp-2 text-left text-sm font-medium text-white"
                            >
                              {memory.title}
                            </button>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(memory)}
                                className="rounded border border-slate-600 p-1 text-slate-200 hover:bg-slate-700"
                                aria-label={t('memory.list.editAria')}
                                title={t('memory.list.editAria')}
                              >
                                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                                  <path d="M3 17.25V21h3.75l11-11-3.75-3.75-11 11zm17.71-10.04a1 1 0 0 0 0-1.42l-2.5-2.5a1 1 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 2-1.79z" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteMemory(memory.id)}
                                disabled={deletingMemoryId === memory.id}
                                className="rounded border border-red-500/60 p-1 text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                                aria-label={t('memory.list.deleteAria')}
                                title={t('memory.list.deleteAria')}
                              >
                                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                                  <path d="M6 7h12l-1 14H7L6 7zm3-3h6l1 2H8l1-2z" />
                                </svg>
                              </button>
                            </div>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-400">{memory.scanDetail}</p>
                          {memory.movieWatchStatusLabel && (
                            <p className="mt-1 inline-flex rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                              {memory.movieWatchStatusLabel}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-2 items-stretch gap-3 md:grid-cols-3 xl:grid-cols-4">
            {filteredItems.map(memory=>{
              const accent=accentFor(memory.categoryId);
              const photoCount=parseMemoryPhotoUrls(memory.source_image).length;
              return <article key={memory.id} draggable onDragStart={e=>e.dataTransfer.setData('text/memory-id',memory.id)}
                className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14202e] shadow-[0_8px_24px_rgba(0,0,0,.18)] transition hover:border-white/30">
                <button type="button" onClick={()=>setSelectedId(memory.id)} aria-label={memory.title} className="relative block aspect-[4/3] w-full overflow-hidden bg-[#101b29]">
                  {memory.thumbnail?<img src={memory.thumbnail} loading="lazy" decoding="async" alt={memory.title} className="h-full w-full object-contain"/>:
                    <div className="grid h-full place-items-center" style={{background:'radial-gradient(circle at 50% 40%,'+accent+'24,transparent 70%)'}}><span aria-hidden className="text-4xl">{iconFor(memory.categoryId)}</span></div>}
                  <span className="absolute left-2 top-2 max-w-[85%] truncate rounded-full bg-slate-950/85 px-2 py-1 text-[10px] font-medium" style={{color:accent}}>{memory.categoryLabel}</span>
                  {photoCount>0&&<span className="absolute bottom-2 right-2 rounded-full bg-slate-950/80 px-2 py-1 text-[10px] text-slate-100">▧ {photoCount}</span>}
                </button>
                <div className="flex flex-1 flex-col p-3">
                  <button type="button" onClick={()=>setSelectedId(memory.id)} className="min-w-0 text-left">
                    <h2 className="line-clamp-2 min-h-[2.4em] text-sm font-semibold leading-tight text-white sm:text-base">{memory.title}</h2>
                    {memory.categoryId==='wines'?<p className="mt-2 text-xs font-medium" style={{color:accent}}>{[memory.wineYear,memory.wineColor].filter(x=>x&&x!=='-').join(' · ')||'—'}</p>:
                      <p className="mt-2 line-clamp-2 min-h-[2.5em] text-xs leading-relaxed text-slate-400">{memory.movieWatchStatusLabel||memory.scanDetail||''}</p>}
                  </button>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-1 pt-3">
                    <div className="flex gap-0.5" aria-label="Note">
                      {[1,2,3,4,5].map(value=><button key={value} type="button" onClick={()=>void setRating(memory.id,value)} aria-label={t('memory.list.rateAria',{value})} className={'min-w-[14px] text-base leading-none '+(memory.effectiveRating>=value?'text-amber-300':'text-slate-600')}>★</button>)}
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={()=>openEdit(memory)} aria-label={t('memory.list.editAria')} title={t('memory.list.editAria')} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-slate-700"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4"><path d="M12 20H4v-4L16 4l4 4-12 12M14 6l4 4"/></svg></button>
                      <button type="button" onClick={()=>void deleteMemory(memory.id)} disabled={deletingMemoryId===memory.id} aria-label={t('memory.list.deleteAria')} title={t('memory.list.deleteAria')} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-rose-400/10 hover:text-rose-300 disabled:opacity-40"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7"/></svg></button>
                    </div>
                  </div>
                </div>
                <div className="h-[2px] w-full opacity-70" style={{background:accent}}/>
              </article>;
            })}
          </section>
        )}

        {movingMemoryId && (
          <div className="rounded-lg border border-cyan-400/60 bg-cyan-500/10 p-3 text-sm text-cyan-100">
            {t('memory.list.movingCard')}
          </div>
        )}

        {selectedMemory && (
          <div
            className={`fixed inset-0 z-40 overflow-y-auto p-4 transition-opacity duration-200 ${
              isDetailModalClosing ? 'bg-black/0 opacity-0' : 'bg-black/60 opacity-100'
            }`}
            onClick={closeSelectedMemoryModal}
          >
            <div
              className={`mx-auto my-2 w-full max-w-3xl rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl transition-all duration-200 sm:my-4 sm:p-5 ${
                isDetailModalClosing ? 'translate-y-2 scale-[0.985] opacity-0' : 'translate-y-0 scale-100 opacity-100'
              }`}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-cyan-300">{selectedMemory.categoryLabel}</p>
                  <h3 className="mt-1 text-xl font-semibold text-white">{selectedMemory.title}</h3>
                  <p className="mt-1 text-xs text-slate-400">{formatDate(selectedMemory.created_at, locale)}</p>
                  <p className="mt-1 text-xs text-emerald-300">
                    {t('memory.list.relevanceScore')}: {selectedMemory.relevanceScore.toFixed(3)}
                  </p>
                  {selectedMemory.movieWatchStatusLabel && (
                    <p className="mt-2 inline-flex rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                      {selectedMemory.movieWatchStatusLabel}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeSelectedMemoryModal}
                  className="min-h-9 rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-100 hover:bg-slate-700"
                  aria-label={t('common.cancel')}
                >
                  X
                </button>
              </div>

              <div className="mt-4 space-y-4">
                {parseMemoryPhotoUrls(selectedMemory.source_image).length>0&&<div className="grid grid-cols-3 gap-2">{parseMemoryPhotoUrls(selectedMemory.source_image).map((src,i)=><button type="button" key={i} onClick={()=>openPhotoPreview(src,selectedMemory.title)} className="aspect-square overflow-hidden rounded-xl border border-white/10 bg-slate-950"><img src={src} alt={'Photo '+(i+1)} className="h-full w-full object-contain"/></button>)}</div>}
                {selectedMemory.categoryId === 'wines' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">{t('memory.list.wineYear')}</p>
                      <p className="mt-1 text-base font-semibold text-white">{selectedMemory.wineYear}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">{t('memory.list.wineRating')}</p>
                      <p className="mt-1 text-base font-semibold text-amber-300">
                        {selectedMemory.effectiveRating > 0 ? `${selectedMemory.effectiveRating}/5` : '-'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">{t('memory.list.wineColor')}</p>
                      <p className="mt-1 text-base font-semibold text-white">{selectedMemory.wineColor}</p>
                    </div>
                  </div>
                )}

                {selectedMemory.scanDetail && selectedMemory.categoryId !== 'wines' && (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                    <p className="mb-1 text-xs uppercase tracking-wide text-slate-400">{t('memory.list.scannedDetail')}</p>
                    <p className="text-sm text-slate-200">{selectedMemory.scanDetail}</p>
                  </div>
                )}

                {selectedMemory.content && (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                    <p className="mb-1 text-xs uppercase tracking-wide text-slate-400">{t('memory.list.content')}</p>
                    <p className="max-h-56 overflow-y-auto whitespace-pre-wrap pr-1 text-sm text-slate-200">{selectedMemory.content}</p>
                  </div>
                )}

                <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                  <p className="mb-2 text-xs uppercase tracking-wide text-slate-400">{t('memory.list.related')}</p>
                  {relations.length === 0 ? (
                    <p className="text-sm text-slate-400">{t('memory.list.noRelated')}</p>
                  ) : (
                    <div className="space-y-2">
                      {relations.map((relation) => (
                        <div key={relation.id} className="rounded-md border border-slate-700 bg-slate-900 p-2">
                          <p className="text-[10px] uppercase tracking-wide text-cyan-300">{relation.relationType}</p>
                          <p className="text-sm text-white">{relation.relatedMemory.title}</p>
                          <p className="text-xs text-slate-400">{relation.relatedMemory.type}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {Object.entries((selectedMemory.structured_data?.template_fields||{}) as Record<string,unknown>).some(([,v])=>safeString(v).trim())&&<div className="grid grid-cols-2 gap-2">{Object.entries((selectedMemory.structured_data?.template_fields||{}) as Record<string,unknown>).filter(([,v])=>safeString(v).trim()&&!safeString(v).startsWith('data:image/')).map(([k,v])=><div key={k} className="min-w-0 rounded-xl border border-white/10 bg-white/5 p-3"><p className="text-xs text-slate-400">{k.replace(/_/g,' ')}</p><p className="mt-1 break-words text-sm text-slate-100">{safeString(v)}</p></div>)}</div>}
                <button type="button" onClick={()=>openEdit(selectedMemory)} className="w-full rounded-xl border border-emerald-300/40 bg-emerald-300/10 px-4 py-3 text-sm text-emerald-200">{t('memory.list.editAria')}</button>
                <details className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                  <summary className="cursor-pointer text-xs uppercase tracking-wide text-slate-300">
                    {t('memory.list.technicalData')}
                  </summary>
                  <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-xs text-slate-200">
                    {JSON.stringify(selectedMemory.structured_data || {}, null, 2)}
                  </pre>
                </details>
              </div>
            </div>
          </div>
        )}

        {editingMemoryId && (
          <div
            className={`fixed inset-0 z-50 overflow-y-auto p-4 transition-opacity duration-200 ${
              isEditModalClosing ? 'bg-black/0 opacity-0' : 'bg-black/60 opacity-100'
            }`}
            onClick={closeEdit}
          >
            <div
              className={`mx-auto my-2 w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-xl max-h-[90vh] overflow-y-auto transition-all duration-200 sm:my-6 sm:p-5 sm:max-h-[88vh] ${
                isEditModalClosing ? 'translate-y-2 scale-[0.985] opacity-0' : 'translate-y-0 scale-100 opacity-100'
              }`}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold text-white">{t('memory.list.editTitle')}</h2>
                <button type="button" onClick={()=>void rescanEdit()} disabled={rescanning||savingEdit||!editPhotos.length} className="rounded-full border border-emerald-300/50 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-200 disabled:opacity-40">{rescanning?'Analyse…':'✦ Re-scanner 100 %'}</button></div>
              {!!editPhotos.length&&<div className="mt-3 flex gap-2 overflow-x-auto">{editPhotos.map((src,i)=><button type="button" key={i} onClick={()=>openPhotoPreview(src,editTitle)} className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-600"><img src={src} alt={'Photo '+(i+1)} className="h-full w-full object-contain"/></button>)}</div>}
              <p className="mt-2 text-xs text-slate-400">{editPhotos.length?editPhotos.length+' photo(s) · Tous les champs manquants seront complétés si identifiables.':'Aucune photo à re-scanner.'}</p>
              {!validationCode.trim()&&!rescanError&&<input type="password" autoComplete="off" placeholder="Code de validation IA" aria-label="Code de validation IA" value={validationCode} onChange={e=>setValidationCode(e.target.value)} className="mt-2 w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"/>}
              {rescanning&&<div className="mt-3 flex items-center gap-2 text-sm text-emerald-200" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-200 border-t-transparent"/>Analyse des {editPhotos.length} photos…</div>}
              {rescanError&&<div role="alert" className="mt-3 rounded-xl border border-rose-400/30 bg-rose-950/30 p-3 text-xs text-rose-200">{rescanError}<input type="password" autoComplete="off" aria-label="Code de validation IA" value={validationCode} onChange={e=>setValidationCode(e.target.value)} className="mt-2 w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"/></div>}
              {rescanNotice&&<div role="status" className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{rescanNotice}
                {canRewrite&&<details className="mt-2 text-xs text-slate-200"><summary className="cursor-pointer">Voir les propositions de réécriture</summary><div className="mt-2 space-y-2">{rescanResult?.parsed.title!==editTitle&&<p><b>Titre :</b> {rescanResult?.parsed.title}</p>}{rescanResult?.parsed.summary&&rescanResult.parsed.summary!==editContent&&<p><b>Résumé :</b> {rescanResult.parsed.summary}</p>}{suggestedChanges.map(([k,v])=><p key={k}><b>{k.replace(/_/g,' ')} :</b> {v}</p>)}<button type="button" onClick={applyRescanRewrite} className="rounded-lg border border-emerald-300/50 px-3 py-2 text-emerald-200">Appliquer aussi les réécritures</button></div></details>}</div>}

              <fieldset disabled={rescanning||savingEdit} className="mt-4 space-y-3">
                <label className="block text-xs uppercase tracking-wide text-slate-400">
                  {t('memory.list.editFieldTitle')}
                  <input
                    value={editTitle}
                    onChange={(event) => setEditTitle(event.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                  />
                </label>

                <label className="block text-xs uppercase tracking-wide text-slate-400">
                  {t('memory.list.editFieldTheme')}
                  <input
                    value={editTheme}
                    onChange={(event) => setEditTheme(event.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                  />
                </label>

                <label className="block text-xs uppercase tracking-wide text-slate-400">
                  {t('memory.list.editFieldTemplate')}
                  <select
                    value={editTypeId||editTemplateId}
                    onChange={(event) => handleEditTemplateChange(event.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                  >
                    {(availableTypes.length?availableTypes.map(x=>[x.id,x] as const):Object.entries(MEMORY_TEMPLATES)).map(([id, template]) => (
                      <option key={id} value={id}>
                        {template.name}
                      </option>
                    ))}
                    {availableTypes.length>0&&!availableTypes.some(x=>x.id===(editTypeId||editTemplateId))&&(editTypeId||editTemplateId)!=='other'&&<option value={editTypeId||editTemplateId}>{editTheme||editTemplateId}</option>}
                    <option value="other">{t('memory.scan.templateOther')}</option>
                  </select>
                </label>

                <label className="block text-xs uppercase tracking-wide text-slate-400">
                  {t('memory.list.editFieldContent')}
                  <textarea
                    value={editContent}
                    onChange={(event) => setEditContent(event.target.value)}
                    rows={5}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                  />
                </label>

                {(editFields.length>0||extraFields.length>0) && (
                  <div className="rounded-md border border-slate-700 bg-slate-800/40 p-3">
                    <p className="mb-2 text-xs uppercase tracking-wide text-slate-300">
                      {t('memory.list.editTemplateFields')}
                    </p>

                    <div className="grid gap-3 md:grid-cols-2">
                      {editFields.map((field) => {
                        const fieldKey = toFieldKey(field.label);
                        const fieldValue = editTemplateFields[fieldKey] || '';

                        return (
                          <label key={fieldKey} className="block text-xs uppercase tracking-wide text-slate-400">
                            {field.label} {rescanResult&&suggestedFields[fieldKey]===fieldValue&&fieldValue&&<span className="ml-1 text-[10px] text-emerald-300">✦ IA</span>}
                            {renderTemplateFieldInput({
                              field,
                              value: fieldValue,
                              onChange: (next) =>
                                setEditTemplateFields((current) => ({
                                  ...current,
                                  [fieldKey]: next,
                                })),
                            })}
                          </label>
                        );
                      })}
                      {extraFields.map(k=><label key={k} className="block text-xs text-slate-400">{k.replace(/_/g,' ')}<input value={editTemplateFields[k]||''} onChange={e=>setEditTemplateFields(c=>({...c,[k]:e.target.value}))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"/></label>)}
                    </div>
                  </div>
                )}
              </fieldset>

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeEdit}
                  className="rounded-md border border-slate-600 px-3 py-2 text-sm text-slate-100 hover:bg-slate-700"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  disabled={savingEdit||rescanning}
                  className="rounded-md bg-cyan-400 px-3 py-2 text-sm font-semibold text-black disabled:opacity-60"
                >
                  {savingEdit ? t('notifications.saving') : t('common.save')}
                </button>
              </div>
            </div>
          </div>
        )}

        {previewPhotoSrc && (
          <div
            className={`fixed inset-0 z-[70] p-4 transition-opacity duration-200 ${
              isPhotoModalClosing ? 'bg-black/0 opacity-0' : 'bg-black/85 opacity-100'
            }`}
            onClick={closePhotoPreview}
          >
            <div className="mx-auto flex h-full max-w-5xl items-center justify-center">
              <div
                className={`relative w-full transition-all duration-200 ${
                  isPhotoModalClosing ? 'scale-[0.99] opacity-0' : 'scale-100 opacity-100'
                }`}
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={closePhotoPreview}
                  className="absolute right-0 top-0 z-10 rounded-md border border-slate-500 bg-slate-900/90 px-2 py-1 text-xs text-white hover:bg-slate-700"
                  aria-label={t('common.cancel')}
                >
                  X
                </button>
                <img
                  src={previewPhotoSrc}
                  alt={previewPhotoTitle || 'Memory photo'}
                  className="max-h-[88vh] w-full rounded-lg object-contain"
                />
                {previewPhotoTitle && (
                  <p className="mt-2 text-center text-sm text-slate-200">{previewPhotoTitle}</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

