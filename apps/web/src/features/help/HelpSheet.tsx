import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, EmptyState, ErrorState, Sheet, Skeleton, Toggle } from '../../components';
import { GuideBlocks } from '../website/guides/GuideBlocks';
import { appVersion } from '../../lib/env';
import {
  askHelp, handOff, helpArticle, helpHome, helpSearch, helpTopic, helpTrack, rateAnswer, sendQuestion, uploadHandoffScreenshot,
  HelpError, type ArticleCard, type ChatAnswer,
} from './help-api';
import { HELP_TOPICS, safeHelpAppPath } from './help-catalog';
import { walkthroughForArticle, type Walkthrough } from './walkthroughs';
import './help.css';

export type HelpView =
  | { kind: 'home' }
  | { kind: 'results'; query: string }
  | { kind: 'topic'; topic: string }
  | { kind: 'article'; slug: string }
  | { kind: 'chat' }
  | { kind: 'handoff' }
  | { kind: 'sent'; email: string | null };

export type ChatTurn = { role: 'stylist'; text: string } | { role: 'assistant'; answer: ChatAnswer; rated?: boolean };

type Props = {
  open: boolean;
  onClose: () => void;
  client: SupabaseClient | null;
  businessId: string | null;
  screen: string;
  chatEnabled: boolean;
  view: HelpView;
  history: HelpView[];
  go: (view: HelpView) => void;
  back: () => void;
  reset: () => void;
  turns: ChatTurn[];
  setTurns: (update: (turns: ChatTurn[]) => ChatTurn[]) => void;
  conversationId: string | null;
  setConversationId: (id: string | null) => void;
  onTakeMeThere: (appPath: string, articleId: string | null) => void;
  onShowMe: (tour: Walkthrough) => void;
};

const SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const SCREENSHOT_MAX = 5 * 1024 * 1024;

export function HelpSheet(props: Props) {
  const { t } = useTranslation();
  const { view, history } = props;
  const title = view.kind === 'handoff' ? t('help.handoff.title') : view.kind === 'sent' ? t('help.handoff.sentTitle') : t('help.title');
  return <Sheet open={props.open} title={title} closeLabel={t('help.close')} onClose={props.onClose}>
    <div className="mova-help">
      {history.length > 0 && view.kind !== 'sent' ? <button type="button" className="mova-help__back" onClick={props.back}>‹ {t('help.back')}</button> : null}
      {view.kind === 'home' ? <HomeView {...props} /> : null}
      {view.kind === 'results' ? <ResultsView {...props} query={view.query} /> : null}
      {view.kind === 'topic' ? <TopicView {...props} topic={view.topic} /> : null}
      {view.kind === 'article' ? <ArticleView {...props} slug={view.slug} /> : null}
      {view.kind === 'chat' ? <ChatView {...props} /> : null}
      {view.kind === 'handoff' ? <HandoffView {...props} /> : null}
      {view.kind === 'sent' ? <SentView {...props} email={view.email} /> : null}
    </div>
  </Sheet>;
}

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

function ArticleList({ items, onOpen }: { items: ArticleCard[]; onOpen: (slug: string) => void }) {
  return <ul className="mova-help__list">
    {items.map((item) => <li key={item.id}><button type="button" className="mova-help__row" onClick={() => onOpen(item.slug)}>
      <strong>{item.title}</strong>{item.summary ? <span>{item.summary}</span> : null}
    </button></li>)}
  </ul>;
}

function AskBox({ chatEnabled, onSubmit, initial = '' }: { chatEnabled: boolean; onSubmit: (text: string) => void; initial?: string }) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  const submit = (event: FormEvent) => { event.preventDefault(); const value = text.trim(); if (value.length >= 2) { onSubmit(value); setText(''); } };
  return <form className="mova-help__ask" onSubmit={submit} role="search">
    <label className="mova-visually-hidden" htmlFor="mova-help-ask">{chatEnabled ? t('help.askLabel') : t('help.searchPlaceholder')}</label>
    <input id="mova-help-ask" className="mova-input" type="search" enterKeyHint="send" maxLength={1000} value={text} onChange={(event) => setText(event.currentTarget.value)} placeholder={chatEnabled ? t('help.askPlaceholder') : t('help.searchPlaceholder')} />
    <button type="submit" className="mova-help__send" aria-label={t('help.send')} disabled={text.trim().length < 2}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    </button>
  </form>;
}

function HomeView({ client, businessId, screen, chatEnabled, go, setTurns, setConversationId }: Props) {
  const { t } = useTranslation();
  const online = useOnline();
  const home = useQuery({
    queryKey: ['help', 'home', businessId, screen],
    queryFn: () => helpHome(client!, businessId!, screen),
    enabled: Boolean(client && businessId && online),
    staleTime: 60_000,
  });
  const ask = (text: string) => {
    if (chatEnabled) { setTurns(() => [{ role: 'stylist', text }]); setConversationId(null); go({ kind: 'chat' }); }
    else go({ kind: 'results', query: text });
  };
  return <div className="mova-help__stack">
    <p className="mova-help__lede">{t(chatEnabled ? 'help.subtitleAi' : 'help.subtitle')}</p>
    <h3 className="mova-help__greeting">{t('help.greeting')}</h3>
    <AskBox chatEnabled={chatEnabled} onSubmit={ask} />
    {!online ? <p className="mova-help__note" role="status">{t('help.offline')}</p> : null}
    {home.isPending && online ? <div aria-label={t('help.loading')}><Skeleton height={48} /><Skeleton height={48} /><Skeleton height={48} /></div> : null}
    {home.isError ? <ErrorState title={t('help.error')} retryLabel={t('help.retry')} onRetry={() => void home.refetch()} /> : null}
    {home.data ? <>
      {home.data.suggested.length > 0 ? <section className="mova-help__section">
        <h4 className="mova-help__label">{t('help.aboutScreen', { screen: t(`help.screens.${screen}`, { defaultValue: screen }) })}</h4>
        <ArticleList items={home.data.suggested} onOpen={(slug) => go({ kind: 'article', slug })} />
      </section> : null}
      {home.data.topics.length > 0 ? <section className="mova-help__section">
        <h4 className="mova-help__label">{t('help.browse')}</h4>
        <div className="mova-help__topics">
          {home.data.topics.map((item) => <button key={item.topic} type="button" className="mova-help__topic" onClick={() => go({ kind: 'topic', topic: item.topic })}>
            <strong>{t(`help.topics.${item.topic}`, { defaultValue: item.label })}</strong><span>{t('help.articlesCount', { count: item.count })}</span>
          </button>)}
        </div>
      </section> : <EmptyState title={t('help.empty')} />}
      {home.data.popular.length > 0 ? <section className="mova-help__section">
        <h4 className="mova-help__label">{t('help.popular')}</h4>
        <ArticleList items={home.data.popular} onOpen={(slug) => go({ kind: 'article', slug })} />
      </section> : null}
    </> : null}
    <button type="button" className="mova-help__person" onClick={() => go({ kind: 'handoff' })}>{t('help.talkToPerson')}</button>
  </div>;
}

function ResultsView({ client, businessId, screen, chatEnabled, go, query, setTurns, setConversationId }: Props & { query: string }) {
  const { t } = useTranslation();
  const results = useQuery({ queryKey: ['help', 'search', businessId, query], queryFn: () => helpSearch(client!, businessId!, query, screen), enabled: Boolean(client && businessId), staleTime: 60_000 });
  const ask = (text: string) => {
    if (chatEnabled) { setTurns(() => [{ role: 'stylist', text }]); setConversationId(null); go({ kind: 'chat' }); }
    else go({ kind: 'results', query: text });
  };
  return <div className="mova-help__stack">
    <AskBox chatEnabled={chatEnabled} onSubmit={ask} />
    <h3 className="mova-help__title">{t('help.resultsFor', { query })}</h3>
    {results.isPending ? <Skeleton height={48} /> : null}
    {results.isError ? <ErrorState title={t('help.error')} retryLabel={t('help.retry')} onRetry={() => void results.refetch()} /> : null}
    {results.data && results.data.results.length === 0 ? <p className="mova-help__note">{t('help.noResults', { query })}</p> : null}
    {results.data ? <ArticleList items={results.data.results} onOpen={(slug) => go({ kind: 'article', slug })} /> : null}
    <button type="button" className="mova-help__person" onClick={() => go({ kind: 'handoff' })}>{t('help.talkToPerson')}</button>
  </div>;
}

function TopicView({ client, businessId, go, topic }: Props & { topic: string }) {
  const { t } = useTranslation();
  const list = useQuery({ queryKey: ['help', 'topic', businessId, topic], queryFn: () => helpTopic(client!, businessId!, topic), enabled: Boolean(client && businessId), staleTime: 60_000 });
  const label = HELP_TOPICS.some((item) => item.key === topic) ? t(`help.topics.${topic}`) : topic;
  return <div className="mova-help__stack">
    <h3 className="mova-help__title">{label}</h3>
    {list.isPending ? <Skeleton height={48} /> : null}
    {list.isError ? <ErrorState title={t('help.error')} retryLabel={t('help.retry')} onRetry={() => void list.refetch()} /> : null}
    {list.data ? <ArticleList items={list.data.articles} onOpen={(slug) => go({ kind: 'article', slug })} /> : null}
  </div>;
}

function Helpful({ onVote }: { onVote: (helpful: boolean) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [voted, setVoted] = useState<boolean | null>(null);
  if (voted !== null) return <p className="mova-help__note" role="status">{t('help.thanksFeedback')}</p>;
  const vote = (helpful: boolean) => { setVoted(helpful); void onVote(helpful).catch(() => undefined); };
  return <div className="mova-help__helpful">
    <span>{t('help.helpfulQuestion')}</span>
    <button type="button" className="mova-help__thumb" aria-label={t('help.helpfulYes')} onClick={() => vote(true)}><Thumb /></button>
    <button type="button" className="mova-help__thumb" aria-label={t('help.helpfulNo')} onClick={() => vote(false)}><Thumb down /></button>
  </div>;
}

function Thumb({ down = false }: { down?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={down ? { transform: 'rotate(180deg)' } : undefined}><path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.3 20H7" /></svg>;
}

function ArticleView({ client, businessId, screen, go, slug, onTakeMeThere, onShowMe }: Props & { slug: string }) {
  const { t, i18n } = useTranslation();
  const article = useQuery({ queryKey: ['help', 'article', businessId, slug], queryFn: () => helpArticle(client!, businessId!, slug, screen), enabled: Boolean(client && businessId), staleTime: 60_000, retry: false });
  if (article.isPending) return <div className="mova-help__stack" aria-label={t('help.loading')}><Skeleton height={28} /><Skeleton height={120} /></div>;
  if (article.isError || !article.data) return <ErrorState title={t('help.error')} retryLabel={t('help.retry')} onRetry={() => void article.refetch()} />;
  const a = article.data;
  const path = safeHelpAppPath(a.app_path);
  const tour = walkthroughForArticle(a.slug);
  return <article className="mova-help__stack mova-help__article">
    <p className="mova-help__label">{t(`help.topics.${a.topic}`, { defaultValue: a.topic_label })}</p>
    <h3 className="mova-help__title">{a.title}</h3>
    <div className="mova-help__body"><GuideBlocks blocks={a.body} /></div>
    {path !== null || tour ? <div className="mova-help__actions">
      {path !== null ? <Button type="button" onClick={() => onTakeMeThere(path, a.id)}>{t('help.takeMeThere')}</Button> : null}
      {tour ? <Button type="button" variant="secondary" onClick={() => onShowMe(tour)}>{t('help.showMe')}</Button> : null}
    </div> : null}
    <p className="mova-help__meta">{t('help.updated', { date: new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(a.updated_at)) })}</p>
    <Helpful onVote={(helpful) => helpTrack(client!, businessId!, 'article_feedback', a.id, helpful, screen)} />
    {a.related.length > 0 ? <section className="mova-help__section">
      <h4 className="mova-help__label">{t('help.related')}</h4>
      <ArticleList items={a.related} onOpen={(next) => go({ kind: 'article', slug: next })} />
    </section> : null}
    <button type="button" className="mova-help__person" onClick={() => go({ kind: 'handoff' })}>{t('help.talkToPerson')}</button>
  </article>;
}

function AnswerCard({ answer, rated, onRate, onOpen, onTakeMeThere, onShowMe, onPerson }: {
  answer: ChatAnswer; rated: boolean; onRate: (helpful: boolean) => Promise<unknown>; onOpen: (slug: string) => void;
  onTakeMeThere: (path: string) => void; onShowMe: (tour: Walkthrough) => void; onPerson: () => void;
}) {
  const { t } = useTranslation();
  const path = safeHelpAppPath(answer.app_path);
  const tour = answer.status === 'answered' ? walkthroughForArticle(answer.sources[0]?.slug) : null;
  return <div className="mova-help__answer">
    <span className="mova-help__mark" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg></span>
    <div className="mova-help__answer-body">
      {answer.used_account ? <span className="mova-help__checked">{t('help.checkedAccount')}</span> : null}
      {answer.status === 'unsure' ? <strong>{t('help.unsureTitle')}</strong> : null}
      <p>{answer.text}</p>
      {answer.steps.length > 0 ? <ol className="mova-help__steps">{answer.steps.map((step, index) => <li key={index}><span aria-hidden="true">{index + 1}</span><span>{step}</span></li>)}</ol> : null}
      {answer.snippet ? <figure className="mova-help__snippet">
        <figcaption>{t('help.snippetLabel')}</figcaption>
        <img src={answer.snippet.url} alt={answer.snippet.alt} loading="lazy" />
        {answer.snippet.caption ? <p>{answer.snippet.caption}</p> : null}
      </figure> : null}
      {path !== null || tour ? <div className="mova-help__actions">
        {path !== null ? <Button type="button" variant="compact" onClick={() => onTakeMeThere(path)}>{t('help.takeMeThere')}</Button> : null}
        {tour ? <Button type="button" variant="compact" className="mova-help__secondary" onClick={() => onShowMe(tour)}>{t('help.showMe')}</Button> : null}
      </div> : null}
      {answer.sources.length > 0 ? <p className="mova-help__sources">{t('help.fromGuide')} {answer.sources.map((source, index) => <span key={source.slug}>{index ? ', ' : ''}<button type="button" onClick={() => onOpen(source.slug)}>{source.title}</button></span>)}</p> : null}
      {answer.status === 'unsure' ? <>
        <p className="mova-help__note">{t('help.unsureBody')}</p>
        <Button type="button" onClick={onPerson}>{t('help.talkToPerson')}</Button>
      </> : rated ? <p className="mova-help__note" role="status">{t('help.thanksFeedback')}</p> : <Helpful onVote={onRate} />}
    </div>
  </div>;
}

function ChatView(props: Props) {
  const { t, i18n } = useTranslation();
  const { client, businessId, screen, turns, setTurns, conversationId, setConversationId, go, onTakeMeThere, onShowMe } = props;
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const ask = async (question: string) => {
    if (!client || !businessId) return;
    setPending(true); setProblem(null);
    try {
      const answer = await askHelp(client, businessId, { conversationId, question, screen, locale: i18n.language === 'es-US' ? 'es-US' : 'en-US' });
      setConversationId(answer.conversation_id);
      setTurns((current) => [...current, { role: 'assistant', answer }]);
    } catch (error) {
      const code = error instanceof HelpError ? error.code : 'FAILED';
      setProblem(code === 'HELP_OFF' ? 'answersOff' : code === 'LIMITED' || code === 'HELP_RATE_LIMITED' ? 'limited' : 'answerError');
    } finally { setPending(false); }
  };

  // The first question arrives with the view; later ones come from the composer.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    const last = turns[turns.length - 1];
    if (last?.role === 'stylist') void ask(last.text);
  }, []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [turns.length, pending]);

  const followUp = (text: string) => { setTurns((current) => [...current, { role: 'stylist', text }]); void ask(text); };
  const lastQuestion = [...turns].reverse().find((turn) => turn.role === 'stylist');
  return <div className="mova-help__chat">
    <div className="mova-help__thread" aria-live="polite">
      {turns.map((turn, index) => turn.role === 'stylist'
        ? <p key={index} className="mova-help__me">{turn.text}</p>
        : <AnswerCard key={index} answer={turn.answer} rated={Boolean(turn.rated)}
          onRate={async (helpful) => { await rateAnswer(client!, businessId!, turn.answer.message_id, helpful); setTurns((current) => current.map((item, i) => (i === index && item.role === 'assistant' ? { ...item, rated: true } : item))); }}
          onOpen={(slug) => go({ kind: 'article', slug })}
          onTakeMeThere={(path) => onTakeMeThere(path, null)}
          onShowMe={onShowMe}
          onPerson={() => go({ kind: 'handoff' })} />)}
      {pending ? <p className="mova-help__thinking" role="status">{t('help.thinking')}</p> : null}
      {problem ? <div className="mova-help__problem" role="alert">
        <p>{t(`help.${problem}`)}</p>
        {lastQuestion ? <Button type="button" variant="secondary" onClick={() => go({ kind: 'results', query: lastQuestion.text })}>{t('help.searchPlaceholder')}</Button> : null}
      </div> : null}
      <div ref={end} />
    </div>
    <AskBox chatEnabled onSubmit={followUp} />
    <button type="button" className="mova-help__person" onClick={() => go({ kind: 'handoff' })}>{t('help.talkToPerson')}</button>
  </div>;
}

function HandoffView({ client, businessId, turns, conversationId, go }: Props) {
  const { t, i18n } = useTranslation();
  const firstQuestion = turns.find((turn) => turn.role === 'stylist');
  const [summary, setSummary] = useState(firstQuestion ? t('help.handoff.summaryStart', { question: firstQuestion.text }) : '');
  const [include, setInclude] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'failed' | 'limited' | null>(null);
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = '';
    const bad = Boolean(next && (!SCREENSHOT_TYPES.includes(next.type) || next.size > SCREENSHOT_MAX));
    setFileError(bad); setFile(bad ? null : next);
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!client || !businessId || summary.trim().length < 2) return;
    setBusy(true); setError(null);
    try {
      const screenshotPath = file ? await uploadHandoffScreenshot(client, businessId, file) : null;
      const locale = i18n.language === 'es-US' ? 'es-US' : 'en-US';
      const screenPath = window.location.pathname;
      const result = conversationId
        ? await handOff(client, businessId, { conversationId, summary: summary.trim(), includeConversation: include, screenshotPath, screen: screenPath, appVersion, locale })
        : await sendQuestion(client, businessId, { message: summary.trim(), screenshotPath, screen: screenPath, appVersion, locale });
      go({ kind: 'sent', email: result.reply_to });
    } catch (caught) {
      setError(caught instanceof HelpError && /LIMITED/.test(caught.code) ? 'limited' : 'failed');
    } finally { setBusy(false); }
  };
  return <form className="mova-help__stack" onSubmit={(event) => void send(event)}>
    <p className="mova-help__lede">{t('help.handoff.intro')}</p>
    <label className="mova-field">
      <span className="mova-field__label">{t('help.handoff.summaryLabel')}</span>
      <textarea className="mova-input mova-textarea" rows={5} maxLength={2000} required value={summary} onChange={(event) => setSummary(event.currentTarget.value)} />
    </label>
    {conversationId ? <Toggle label={t('help.handoff.includeConversation')} description={t('help.handoff.includeConversationHint')} checked={include} onChange={setInclude} /> : null}
    <label className="mova-button mova-button--secondary mova-help__file">
      {file ? t('help.handoff.screenshotAdded', { name: file.name }) : t('help.handoff.addScreenshot')}
      <input type="file" accept={SCREENSHOT_TYPES.join(',')} onChange={pick} />
    </label>
    {fileError ? <p role="alert">{t('help.handoff.screenshotInvalid')}</p> : null}
    <p className="mova-help__note">{t('help.handoff.noSecrets')}</p>
    <p className="mova-help__meta">{t('help.handoff.attachedNote')}</p>
    {error ? <p role="alert">{t(`help.handoff.${error}`)}</p> : null}
    <Button type="submit" loading={busy} disabled={summary.trim().length < 2}>{t('help.handoff.send')}</Button>
  </form>;
}

function SentView({ email, onClose, reset }: Props & { email: string | null }) {
  const { t } = useTranslation();
  return <div className="mova-help__stack mova-help__sent">
    <span className="mova-help__check" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg></span>
    <p role="status">{email ? t('help.handoff.sentBodyEmail', { email }) : t('help.handoff.sentBody')}</p>
    <Button type="button" onClick={onClose}>{t('help.handoff.backToMova')}</Button>
    <Button type="button" variant="secondary" onClick={reset}>{t('help.handoff.askSomethingElse')}</Button>
  </div>;
}
