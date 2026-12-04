// Support Articles editor state: the record the database sends, the editor's draft, and the save payload.
import type { Block } from '../blog/blog-model';
import { HELP_TOPICS, type HelpTopic } from '../../help/help-catalog';

export type SupportStatus = 'draft' | 'published';

export type SupportDraft = {
  id: string | null;
  slug: string;
  title: string;
  summary: string;
  topic: HelpTopic;
  screens: string[];
  keywords: string;
  appPath: string;
  sortOrder: number;
  body: Block[];
  status: SupportStatus;
  reviewedAt: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
};

export type SupportFieldErrors = Partial<Record<'title' | 'slug' | 'summary' | 'keywords' | 'body', string>>;

export function emptySupportDraft(): SupportDraft {
  return { id: null, slug: '', title: '', summary: '', topic: 'getting_started', screens: [], keywords: '', appPath: '', sortOrder: 100, body: [], status: 'draft', reviewedAt: null, publishedAt: null, updatedAt: null };
}

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const strs = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

export function supportDraftFromRecord(record: Record<string, unknown>): SupportDraft {
  const topic = HELP_TOPICS.some((item) => item.key === record.topic) ? (record.topic as HelpTopic) : 'getting_started';
  return {
    id: str(record.id) || null,
    slug: str(record.slug),
    title: str(record.title),
    summary: str(record.summary),
    topic,
    screens: strs(record.screens),
    keywords: strs(record.keywords).join(', '),
    appPath: str(record.app_path),
    sortOrder: typeof record.sort_order === 'number' ? record.sort_order : 100,
    body: Array.isArray(record.body) ? (record.body as Block[]) : [],
    status: record.status === 'published' ? 'published' : 'draft',
    reviewedAt: str(record.reviewed_at) || null,
    publishedAt: str(record.published_at) || null,
    updatedAt: str(record.updated_at) || null,
  };
}

export function parseKeywords(text: string): { keywords: string[]; error: boolean } {
  const keywords = [...new Set(text.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean))];
  return { keywords, error: keywords.length > 20 || keywords.some((item) => item.length > 60) };
}

export function supportPayload(draft: SupportDraft) {
  return {
    slug: draft.slug.trim().toLowerCase(),
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    topic: draft.topic,
    screens: draft.screens,
    keywords: parseKeywords(draft.keywords).keywords,
    app_path: draft.appPath === '' ? null : draft.appPath,
    sort_order: draft.sortOrder,
    body: draft.body,
  };
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function supportDraftErrors(draft: SupportDraft, publishing: boolean): SupportFieldErrors {
  const errors: SupportFieldErrors = {};
  const slug = draft.slug.trim().toLowerCase();
  if (!draft.title.trim() || draft.title.length > 120) errors.title = 'Add a title (up to 120 characters).';
  if (!SLUG.test(slug) || slug.length < 3 || slug.length > 120) errors.slug = 'Use lowercase letters, numbers and hyphens (3 to 120 characters).';
  if (draft.summary.length > 240) errors.summary = 'Keep the summary to 240 characters.';
  if (parseKeywords(draft.keywords).error) errors.keywords = 'Use up to 20 search words, each up to 60 characters.';
  if (publishing && draft.body.length === 0) errors.body = 'Write the article before publishing it.';
  return errors;
}

/** Stylists who search will see this first, so "how-to-…" stays readable. */
export function supportSlugify(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
}

/** True when nobody has checked the article against the app in the last 90 days. */
export function needsReview(reviewedAt: string | null, now = new Date()): boolean {
  if (!reviewedAt) return true;
  return now.getTime() - new Date(reviewedAt).getTime() > 90 * 24 * 60 * 60 * 1000;
}
