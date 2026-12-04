import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button, HelpLauncherContext } from '../../components';
import { operatorUrl } from '../../app/operator-url';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { chatAvailability, helpTrack, helpUiEvent } from './help-api';
import { helpScreenFor } from './help-catalog';
import { HelpSheet, type ChatTurn, type HelpView } from './HelpSheet';
import { markTipSeen, readSeenTips, tipFor, type ScreenTip, type Walkthrough } from './walkthroughs';

/**
 * Mova Help for the stylist app: the help button in every screen header opens a sheet with help for the screen
 * the stylist is on. Articles always work; answers (phase 2) appear when the `mova_help` switch is on.
 * Also runs "Show me" walkthroughs and one-time screen tips (phase 3).
 */
export function HelpProvider({ children }: PropsWithChildren) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { businessId: routeBusinessId = '' } = useParams();
  const { client, businessId } = useArtistBusiness();
  const currentScreen = helpScreenFor(location.pathname, routeBusinessId);

  const [open, setOpen] = useState(false);
  const [screen, setScreen] = useState(currentScreen);
  const [view, setView] = useState<HelpView>({ kind: 'home' });
  const [history, setHistory] = useState<HelpView[]>([]);
  const [turns, setTurnsState] = useState<ChatTurn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [tour, setTour] = useState<{ walkthrough: Walkthrough; index: number } | null>(null);
  const [tip, setTip] = useState<ScreenTip | null>(null);

  const availability = useQuery({
    queryKey: ['help', 'chat-status', businessId],
    queryFn: () => chatAvailability(client!, businessId!),
    enabled: Boolean(open && client && businessId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const chatEnabled = availability.data?.enabled === true;

  const openHelp = useCallback((start: HelpView = { kind: 'home' }) => {
    setScreen(currentScreen);
    setView(start);
    setHistory(start.kind === 'home' ? [] : [{ kind: 'home' }]);
    setTip(null);
    setOpen(true);
  }, [currentScreen]);
  const launcher = useMemo(() => ({ open: () => openHelp(), label: t('help.open') }), [openHelp, t]);

  const go = (next: HelpView) => { setHistory((items) => [...items, view]); setView(next); };
  const back = () => { setHistory((items) => { const previous = items[items.length - 1]; if (previous) setView(previous); return items.slice(0, -1); }); };
  const reset = () => { setTurnsState([]); setConversationId(null); setHistory([]); setView({ kind: 'home' }); };

  const takeMeThere = (appPath: string, articleId: string | null) => {
    if (client && businessId && articleId) void helpTrack(client, businessId, 'take_me_there', articleId, null, screen).catch(() => undefined);
    setOpen(false);
    navigate(operatorUrl(routeBusinessId, appPath));
  };
  const showMe = (walkthrough: Walkthrough) => {
    if (client && businessId) void helpUiEvent(client, businessId, 'walkthrough_start', walkthrough.id, screen).catch(() => undefined);
    setOpen(false);
    navigate(operatorUrl(routeBusinessId, walkthrough.appPath));
    setTour({ walkthrough, index: 0 });
  };
  const finishTour = (completed: boolean) => {
    if (completed && tour && client && businessId) void helpUiEvent(client, businessId, 'walkthrough_done', tour.walkthrough.id, currentScreen).catch(() => undefined);
    setTour(null);
  };

  // A screen tip, once per tip, a moment after a stylist first lands on a busy screen.
  useEffect(() => {
    setTip(null);
    if (open || tour) return;
    const next = tipFor(currentScreen, readSeenTips());
    if (!next) return;
    const timer = window.setTimeout(() => setTip(next), 1500);
    return () => window.clearTimeout(timer);
  }, [currentScreen, open, tour]);
  const closeTip = (opened: boolean) => {
    if (!tip) return;
    markTipSeen(tip.id);
    if (client && businessId) void helpUiEvent(client, businessId, opened ? 'tip_open' : 'tip_dismiss', tip.id, currentScreen).catch(() => undefined);
    const slug = tip.articleSlug;
    setTip(null);
    if (opened) openHelp({ kind: 'article', slug });
  };

  return <HelpLauncherContext.Provider value={launcher}>
    {children}
    <HelpSheet open={open} onClose={() => setOpen(false)} client={client} businessId={businessId} screen={screen} chatEnabled={chatEnabled}
      view={view} history={history} go={go} back={back} reset={reset}
      turns={turns} setTurns={(update) => setTurnsState(update)} conversationId={conversationId} setConversationId={setConversationId}
      onTakeMeThere={takeMeThere} onShowMe={showMe} />
    {tour ? <WalkthroughOverlay walkthrough={tour.walkthrough} index={tour.index} onIndex={(index) => setTour({ ...tour, index })} onFinish={finishTour} /> : null}
    {tip && !open && !tour ? <aside className="mova-help-tip" aria-label={t(tip.titleKey)}>
      <span className="mova-help__mark" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg></span>
      <div>
        <strong>{t(tip.titleKey)}</strong>
        <p>{t(tip.bodyKey)}</p>
        <div className="mova-help__actions">
          <Button type="button" variant="compact" onClick={() => closeTip(true)}>{t('help.tips.ask')}</Button>
          <Button type="button" variant="ghost" onClick={() => closeTip(false)}>{t('help.tips.dismiss')}</Button>
        </div>
      </div>
    </aside> : null}
  </HelpLauncherContext.Provider>;
}

type Rect = { top: number; left: number; width: number; height: number };

/** Highlights the real control for each step. Waits briefly for the screen to render it; without it, the step still shows. */
function WalkthroughOverlay({ walkthrough, index, onIndex, onFinish }: { walkthrough: Walkthrough; index: number; onIndex: (index: number) => void; onFinish: (completed: boolean) => void }) {
  const { t } = useTranslation();
  const step = walkthrough.steps[index]!;
  const [rect, setRect] = useState<Rect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setRect(null);
    if (!step.target) return;
    let tries = 0;
    let frame = 0;
    const find = () => {
      const element = document.querySelector(step.target!);
      if (element instanceof HTMLElement) {
        element.scrollIntoView?.({ block: 'center' });
        const box = element.getBoundingClientRect();
        setRect({ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 });
        return;
      }
      if (tries++ < 20) frame = window.setTimeout(find, 150);
    };
    find();
    return () => window.clearTimeout(frame);
  }, [step.target]);
  useEffect(() => { card.current?.focus(); }, [index]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onFinish(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFinish]);
  const last = index === walkthrough.steps.length - 1;
  const cardAtTop = rect ? rect.top > window.innerHeight * 0.55 : false;
  return <div className="mova-walkthrough">
    {rect ? <div className="mova-walkthrough__spot" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} aria-hidden="true" /> : <div className="mova-walkthrough__dim" aria-hidden="true" />}
    <div ref={card} tabIndex={-1} className={`mova-walkthrough__card${cardAtTop ? ' is-top' : ''}`} role="dialog" aria-label={t('help.walkthrough.label')} aria-live="polite">
      <div className="mova-walkthrough__row">
        <span className="mova-walkthrough__step">{t('help.walkthrough.step', { current: index + 1, total: walkthrough.steps.length })}</span>
        <button type="button" className="mova-walkthrough__exit" onClick={() => onFinish(false)}>{t('help.walkthrough.exit')}</button>
      </div>
      <strong>{t(step.titleKey)}</strong>
      <p>{t(step.bodyKey)}</p>
      <div className="mova-walkthrough__row">
        <span className="mova-walkthrough__dots" aria-hidden="true">{walkthrough.steps.map((_, i) => <i key={i} className={i === index ? 'is-on' : ''} />)}</span>
        <span className="mova-walkthrough__buttons">
          <button type="button" className="mova-walkthrough__btn" disabled={index === 0} onClick={() => onIndex(index - 1)}>{t('help.walkthrough.back')}</button>
          <button type="button" className="mova-walkthrough__btn is-primary" onClick={() => (last ? onFinish(true) : onIndex(index + 1))}>{last ? t('help.walkthrough.done') : t('help.walkthrough.next')}</button>
        </span>
      </div>
    </div>
  </div>;
}
