import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, ScreenHeader } from '../../components';
import { operatorUrl } from '../../app/operator-url';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { GoogleActionError, invokeGoogle } from './googleApi';
import './google.css';

export function GoogleConnectPage() {
  const [params] = useSearchParams();
  return <GoogleConnectScreen purpose={params.get('purpose') === 'business' ? 'business' : 'calendar'} />;
}

export function GoogleConnectScreen({ purpose, notice }: { purpose: 'business' | 'calendar'; notice?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const backPath = purpose === 'business' ? 'settings/connections' : 'settings/connections/google-calendar';
  const { client, businessId } = useArtistBusiness();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => params.get('google') === 'connect_error' ? t('google.account.connectError') : '');

  const connect = async () => {
    if (!client || !businessId) return;
    setBusy(true);
    setError('');
    // Opened before the request so browsers allow it; the sign-in address is set once Mova has it.
    const signIn = window.open('', '_blank');
    try {
      const result = await invokeGoogle<{ authorizationUrl: string }>(client, businessId, 'calendar-google-connect', { action: 'begin', purpose });
      if (signIn) signIn.location.href = result.authorizationUrl;
      else window.location.assign(result.authorizationUrl);
      setBusy(false);
    } catch (cause) {
      signIn?.close();
      setError(cause instanceof GoogleActionError && cause.code === 'GOOGLE_CALENDAR_NOT_CONFIGURED' ? t('google.connect.unavailable') : t('google.connect.startError'));
      setBusy(false);
    }
  };

  const points = purpose === 'calendar' ? [{ key: 'calendar', icon: '▦' }] : [
    { key: 'listing', icon: '⌂' },
    { key: 'reviews', icon: '★' },
  ];

  return <main className="mova-page mova-google-page mova-google-connect">
    <ScreenHeader onBack={() => navigate(operatorUrl(businessId, backPath))} backLabel={t(purpose === 'business' ? 'connections.back' : 'google.back')} />
    <div className="mova-google-connect__intro">
      <h1>{t('google.connect.title')}</h1>
      <p>{t(purpose === 'calendar' ? 'google.connect.calendarIntro' : 'google.connect.intro')}</p>
    </div>
    <section aria-label={t('google.connect.title')} className="mova-google-card mova-google-connect__points">
      {points.map((point) => <div key={point.key} className="mova-google-connect__point">
        <span className="mova-google-connect__icon" aria-hidden="true">{point.icon}</span>
        <span><strong>{t(`google.connect.${point.key}Title`)}</strong><span>{t(`google.connect.${point.key}Body`)}</span></span>
      </div>)}
    </section>
    <p className="mova-google-connect__privacy">{t('google.connect.privacy')}</p>
    {notice && <p role="status" className="mova-google-message">{notice}</p>}
    {error && <p role="alert" className="mova-google-message is-error">{error}</p>}
    <div className="mova-google-connect__footer">
      <Button loading={busy} disabled={busy || !client} onClick={() => void connect()}>{t('google.connect.continue')}</Button>
      <span>{t('google.connect.opensNewWindow')}</span>
    </div>
  </main>;
}

export default GoogleConnectPage;
