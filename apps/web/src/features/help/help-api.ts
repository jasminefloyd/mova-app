// Mova Help data calls. Articles come from the database (migration 0144); answers from the help-chat
// function (phase 2). Every call is scoped to the stylist's business and checked on the server.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Block } from '../website/guides/guide-types';
import { publicEnv } from '../../lib/env';

export type ArticleCard = { id: string; slug: string; title: string; summary: string; topic: string; app_path: string | null };
export type HelpHome = { suggested: ArticleCard[]; topics: Array<{ topic: string; label: string; count: number }>; popular: ArticleCard[] };
export type HelpArticle = ArticleCard & { body: Block[]; topic_label: string; updated_at: string; related: ArticleCard[] };
export type HelpTopicList = { topic: string; label: string; articles: ArticleCard[] };

export class HelpError extends Error {
  constructor(readonly code: string) { super(code); }
}

async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new HelpError(/ARTICLE_NOT_FOUND/.test(error.message) ? 'ARTICLE_NOT_FOUND' : /NOT_A_MEMBER/.test(error.message) ? 'NOT_A_MEMBER' : 'FAILED');
  return data as T;
}

export const helpHome = (client: SupabaseClient, businessId: string, screen: string) =>
  rpc<HelpHome>(client, 'mova_help_home', { p_business_id: businessId, p_screen: screen });
export const helpSearch = (client: SupabaseClient, businessId: string, query: string, screen: string) =>
  rpc<{ results: ArticleCard[] }>(client, 'mova_help_search', { p_business_id: businessId, p_query: query, p_screen: screen });
export const helpTopic = (client: SupabaseClient, businessId: string, topic: string) =>
  rpc<HelpTopicList>(client, 'mova_help_topic', { p_business_id: businessId, p_topic: topic });
export const helpArticle = (client: SupabaseClient, businessId: string, slug: string, screen: string) =>
  rpc<HelpArticle>(client, 'mova_help_article', { p_business_id: businessId, p_slug: slug, p_screen: screen });
export const helpTrack = (client: SupabaseClient, businessId: string, kind: 'article_feedback' | 'take_me_there', articleId: string, helpful: boolean | null, screen: string) =>
  rpc<null>(client, 'mova_help_track', { p_business_id: businessId, p_kind: kind, p_article_id: articleId, p_helpful: helpful, p_screen: screen });

/* ---------- Phase 2: answers ---------- */

export type ChatSource = { slug: string; title: string; app_path: string | null };
export type ChatSnippet = { kind: 'image'; url: string; alt: string; caption?: string };
export type ChatAnswer = {
  conversation_id: string;
  message_id: string;
  status: 'answered' | 'unsure' | 'handoff_suggested';
  text: string;
  steps: string[];
  sources: ChatSource[];
  app_path: string | null;
  snippet: ChatSnippet | null;
  used_account: boolean;
};
export type ChatAvailability = { enabled: boolean };

async function callChat<T>(client: SupabaseClient, businessId: string, body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await client.auth.getSession();
  const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/help-chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, 'x-mova-artist-business-id': businessId },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null) as { data?: T; error?: { code?: string } } | null;
  if (response.status === 429) throw new HelpError('LIMITED');
  if (!response.ok || !json?.data) throw new HelpError(json?.error?.code ?? 'FAILED');
  return json.data;
}

export const chatAvailability = (client: SupabaseClient, businessId: string) =>
  callChat<ChatAvailability>(client, businessId, { action: 'status' });
export const askHelp = (client: SupabaseClient, businessId: string, input: { conversationId: string | null; question: string; screen: string; locale: string }) =>
  callChat<ChatAnswer>(client, businessId, { action: 'ask', conversation_id: input.conversationId, question: input.question, screen: input.screen, locale: input.locale });
export const rateAnswer = (client: SupabaseClient, businessId: string, messageId: string, helpful: boolean) =>
  callChat<{ ok: true }>(client, businessId, { action: 'rate', message_id: messageId, helpful });
export const handOff = (client: SupabaseClient, businessId: string, input: { conversationId: string; summary: string; includeConversation: boolean; screenshotPath: string | null; screen: string; appVersion: string; locale: string }) =>
  callChat<{ support_message_id: string; reply_to: string | null }>(client, businessId, {
    action: 'handoff', conversation_id: input.conversationId, summary: input.summary, include_conversation: input.includeConversation,
    screenshot_path: input.screenshotPath, screen: input.screen, app_version: input.appVersion, locale: input.locale,
  });

/** Screenshot for a hand-off: the same private upload Send feedback uses. Returns the stored path. */
export async function uploadHandoffScreenshot(client: SupabaseClient, businessId: string, file: File): Promise<string> {
  const { data: { session } } = await client.auth.getSession();
  const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/support-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, 'x-mova-artist-business-id': businessId },
    body: JSON.stringify({ action: 'upload-url', content_type: file.type, size: file.size }),
  });
  const json = await response.json().catch(() => null) as { data?: { bucket?: string; path?: string; token?: string } } | null;
  const target = json?.data;
  if (!response.ok || target?.bucket !== 'mova_support_screenshots' || typeof target.path !== 'string' || typeof target.token !== 'string') throw new HelpError('UPLOAD_FAILED');
  const { error } = await client.storage.from(target.bucket).uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
  if (error) throw new HelpError('UPLOAD_FAILED');
  return target.path;
}

export const helpUiEvent = (client: SupabaseClient, businessId: string, kind: 'walkthrough_start' | 'walkthrough_done' | 'tip_open' | 'tip_dismiss', ref: string, screen: string) =>
  rpc<null>(client, 'mova_help_ui_event', { p_business_id: businessId, p_kind: kind, p_ref: ref, p_screen: screen });

/** "Talk to a person" before any answer: a question to the Support inbox through Send feedback. */
export async function sendQuestion(client: SupabaseClient, businessId: string, input: { message: string; screenshotPath: string | null; screen: string; appVersion: string; locale: string }) {
  const { data: { session } } = await client.auth.getSession();
  const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/support-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, 'x-mova-artist-business-id': businessId },
    body: JSON.stringify({ action: 'submit', type: 'question', message: input.message, screenshot_path: input.screenshotPath, screen: input.screen, app_version: input.appVersion, locale: input.locale }),
  });
  const json = await response.json().catch(() => null) as { data?: { reply_to?: string | null } } | null;
  if (response.status === 429) throw new HelpError('LIMITED');
  if (!response.ok || !json?.data) throw new HelpError('FAILED');
  return { reply_to: json.data.reply_to ?? null };
}
