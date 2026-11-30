import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, IconButton } from '../../components';
import { PUBLIC_PROFILE_LOCALE as locale } from '../../app/locale';
import { publicEnv } from '../../lib/env';

type Time = { starts_at: string; time_zone: string; location_id: string; location_name: string; booking_mode: 'instant' | 'request' };
type Service = { id: string; name: string };
type Reply = { reply: string; needs_you?: boolean; service_id?: string; service_choices?: Service[]; action?: 'book' | 'service'; times?: Time[] };
type Line = { id: string; from: 'client' | 'assistant' | 'stylist'; text: string; reply?: Reply };

function threadId(handle: string) {
  const key = 'mova_web_chat_thread:' + handle;
  try {
    const saved = window.sessionStorage.getItem(key);
    if (saved) return saved;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(key, created);
    return created;
  } catch { return crypto.randomUUID(); }
}

async function chatRequest<T>(artistHandle: string, thread: string, data: Record<string, unknown>, signal?: AbortSignal) {
  const response = await fetch(publicEnv.VITE_SUPABASE_URL + '/functions/v1/concierge-web-chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: publicEnv.VITE_SUPABASE_ANON_KEY ?? '' },
    body: JSON.stringify({ artist_handle: artistHandle, thread_id: thread, locale, ...data }),
    signal: signal ?? null,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.data) throw new Error('CHAT_FAILED');
  return body.data as T;
}

export function WebChat({ artistHandle, stylistName, services }: { artistHandle: string; stylistName: string; services: Service[] }) {
  const { t } = useTranslation('common', { lng: locale });
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const thread = useRef<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const preferredService = services.find(service => /^silk press$/i.test(service.name)) ?? services[0];
  const profilePath = '/a/' + encodeURIComponent(artistHandle);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (!open) { if (panel.open) panel.close(); return; }
    if (!panel.open) panel.showModal();
    const viewport = window.visualViewport;
    const resize = () => {
      if (!viewport) return;
      panel.style.setProperty('--chat-visible-height', viewport.height + 'px');
      panel.style.setProperty('--chat-bottom-inset', Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 'px');
    };
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
    };
  }, [open]);

  useEffect(() => { if (open && log.current) log.current.scrollTop = log.current.scrollHeight; }, [lines, busy, open]);

  useEffect(() => {
    if (!open) return;
    const id = thread.current ??= threadId(artistHandle);
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const body = await chatRequest<{ messages?: Array<{ id: string; body: string }> }>(artistHandle, id, { action: 'stylist-replies' }, controller.signal);
        const replies = Array.isArray(body.messages) ? body.messages.filter(row => typeof row?.id === 'string' && typeof row.body === 'string') : [];
        if (!controller.signal.aborted && replies.length) setLines(current => {
          const seen = new Set(current.map(line => line.id));
          const fresh = replies.filter(reply => !seen.has(reply.id));
          return fresh.length ? [...current, ...fresh.map(reply => ({ id: reply.id, from: 'stylist' as const, text: reply.body }))] : current;
        });
      } catch { /* The conversation stays usable if a background refresh fails. */ }
      finally { checking = false; }
    };
    void check();
    const interval = window.setInterval(() => void check(), 5000);
    return () => { window.clearInterval(interval); controller.abort(); };
  }, [artistHandle, open]);

  async function send(value: string, serviceId?: string) {
    const text = value.trim();
    if (!text || inFlight.current) return;
    inFlight.current = true;
    const lineId = crypto.randomUUID();
    setBusy(true); setError(false); setMessage('');
    setLines(current => [...current, { id: lineId, from: 'client', text }]);
    try {
      const id = thread.current ??= threadId(artistHandle);
      const body = await chatRequest<Reply>(artistHandle, id, { message: text, ...(serviceId ? { service_id: serviceId } : {}) });
      if (typeof body.reply !== 'string') throw new Error('CHAT_FAILED');
      setLines(current => [...current, { id: crypto.randomUUID(), from: 'assistant', text: body.reply, reply: body }]);
    } catch {
      setLines(current => current.filter(line => line.id !== lineId));
      setMessage(current => current || text);
      setError(true);
    } finally { inFlight.current = false; setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(message);
  }

  function bookingLink(serviceId: string, time?: Time) {
    const query = new URLSearchParams({ service_id: serviceId });
    if (time) {
      query.set('location_id', time.location_id);
      query.set('starts_at', time.starts_at);
    }
    return profilePath + '/book?' + query;
  }

  function timeLabel(time: Time) {
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: time.time_zone,
    }).format(new Date(time.starts_at));
  }

  const suggestions = [
    t('concierge.chat.availablePrompt'),
    preferredService ? t('concierge.chat.pricePrompt', { service: preferredService.name }) : t('concierge.chat.menuPrompt'),
    t('concierge.chat.parkingPrompt'),
  ];
  const title = t('concierge.chat.title', { name: stylistName });

  return <>
    <Button type="button" variant="secondary" leadingIcon="message" className="mova-web-chat__launch"
      aria-label={t('concierge.chat.open', { name: stylistName })} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('concierge.chat.ask')}
    </Button>
    <dialog ref={dialog} className="mova-web-chat" aria-label={title} onClose={() => setOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="mova-web-chat__panel">
        <header className="mova-web-chat__head">
          <div><h2>{title}</h2><p>{t('concierge.chat.subtitle')}</p></div>
          <IconButton label={t('concierge.chat.close')} onClick={() => setOpen(false)} />
        </header>
        <div className="mova-web-chat__log" role="log" aria-live="polite" aria-label={t('concierge.chat.messages')} ref={log}>
          {lines.length === 0 && <div className="mova-web-chat__welcome">
            <p>{t('concierge.chat.intro')}</p>
            <div className="mova-web-chat__choices">{suggestions.map(suggestion =>
              <Button key={suggestion} type="button" variant="secondary" disabled={busy} onClick={() => void send(suggestion)}>{suggestion}</Button>
            )}</div>
            <small>{t('concierge.chat.visibility', { name: stylistName })}</small>
          </div>}
          {lines.map(line => <div key={line.id} className={'mova-web-chat__line is-' + line.from}>
            {line.from !== 'client' && <span>{line.from === 'stylist' ? stylistName : t('concierge.chat.assistant')}</span>}
            {!line.reply?.needs_you && <div className="mova-web-chat__bubble">{line.text}</div>}
            {line.reply?.needs_you && <div className="mova-web-chat__handoff" role="status">
              <strong>{t('concierge.chat.handoff', { name: stylistName })}</strong><small>{t('concierge.chat.handoffDetail')}</small>
            </div>}
            {line.reply?.service_choices?.length ? <div className="mova-web-chat__choices">{line.reply.service_choices.map(service =>
              <Button key={service.id} type="button" variant="secondary" disabled={busy} onClick={() => void send(service.name, service.id)}>{service.name}</Button>
            )}</div> : null}
            {line.reply?.service_id && (() => {
              const { times, action } = line.reply;
              const service = line.reply.service_id;
              if (!service) return null;
              return <>
                {times?.length ? <div className="mova-web-chat__times">{times.slice(0, 3).map(time =>
                  <Link key={time.location_id + time.starts_at} to={bookingLink(service, time)} className="mova-web-chat__time" onClick={() => setOpen(false)}>
                    <strong>{timeLabel(time)}</strong><small>{time.location_name}</small>
                    <small>{t(time.booking_mode === 'request' ? 'booking.requestNeeded' : 'booking.instantConfirmation')}</small>
                  </Link>
                )}</div> : null}
                {action === 'book' && <Link to={bookingLink(service)} onClick={() => setOpen(false)}>{t('concierge.chat.seeTimes')}</Link>}
                {action === 'service' && <Link to={profilePath + '?tab=services#service-' + encodeURIComponent(service)} onClick={() => setOpen(false)}>{t('concierge.chat.viewService')}</Link>}
              </>;
            })()}
          </div>)}
          {busy && <p className="mova-web-chat__typing" role="status">{t('concierge.chat.typing')}</p>}
        </div>
        {error && <p role="alert" className="mova-web-chat__error">{t('concierge.chatUnavailable')}</p>}
        <form className="mova-web-chat__form" onSubmit={submit}>
          <input aria-label={t('concierge.chat.placeholder')} placeholder={t('concierge.chat.placeholder')} value={message} maxLength={1000} onChange={event => setMessage(event.currentTarget.value)} />
          <Button type="submit" disabled={busy || !message.trim()}>{t('concierge.send')}</Button>
        </form>
      </section>
    </dialog>
  </>;
}
