import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { MEMORY_TEMPLATES } from '@/lib/memoryTemplates';

export async function listAvailableTypes(userId: string) {
  const supabase = getSupabaseAdminClient();

  const { data: sections, error: sectionsError } = await supabase
    .from('memory_sections')
    .select('id, user_id, template_id, section_name, description, is_custom, is_community, created_at')
    .or(`user_id.eq.${userId},is_community.eq.true`)
    .order('created_at', { ascending: true });

  if (sectionsError) {
    throw sectionsError;
  }

  const sectionIds = (sections || []).map((section) => section.id);
  const { data: fields, error: fieldsError } = await supabase
    .from('memory_fields')
    .select('id, section_id, field_label, field_type, field_order, is_required, is_searchable, options')
    .in('section_id', sectionIds.length ? sectionIds : ['00000000-0000-0000-0000-000000000000'])
    .order('field_order', { ascending: true });

  if (fieldsError) {
    throw fieldsError;
  }

  const fieldsBySection = new Map<string, any[]>();
  for (const field of fields || []) {
    const list = fieldsBySection.get(field.section_id) || [];
    list.push(field);
    fieldsBySection.set(field.section_id, list);
  }

  const templateEntries = Object.values(MEMORY_TEMPLATES).map((template) => {
    const existing = (sections || []).find((section) => section.template_id === template.id && section.user_id === userId);
    return {
      id: existing?.id || `template:${template.id}`,
      sectionId: existing?.id || null,
      ownerUserId: existing?.user_id || null,
      templateId: template.id,
      name: template.name,
      description: template.description,
      isCommunity: false,
      source: 'template',
      fields: existing
        ? (fieldsBySection.get(existing.id) || []).map((field) => ({
            id: field.id,
            label: field.field_label,
            type: field.field_type,
            order: field.field_order,
            required: field.is_required,
            searchable: field.is_searchable,
            options: field.options || null,
          }))
        : template.fields.map((field, index) => ({
            id: `template-field:${template.id}:${index}`,
            label: field.label,
            type: field.field_type,
            order: index,
            required: Boolean(field.is_required),
            searchable: Boolean(field.is_searchable),
            options: field.options || null,
          })),
    };
  });

  const customEntries = (sections || [])
    .filter((section) => !section.template_id || !MEMORY_TEMPLATES[section.template_id])
    .map((section) => ({
      id: section.id,
      sectionId: section.id,
      ownerUserId: section.user_id,
      templateId: section.template_id || 'other',
      name: section.section_name,
      description: section.description || '',
      isCommunity: Boolean(section.is_community),
      source: section.is_community ? 'community' : 'private',
      fields: (fieldsBySection.get(section.id) || []).map((field) => ({
        id: field.id,
        label: field.field_label,
        type: field.field_type,
        order: field.field_order,
        required: field.is_required,
        searchable: field.is_searchable,
        options: field.options || null,
      })),
    }));

  return [...templateEntries, ...customEntries];
}

