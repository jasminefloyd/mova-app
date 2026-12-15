import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, ErrorState, ScreenHeader, Toggle } from '../../components';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { operatorUrl } from '../../app/operator-url';
import { publicEnv } from '../../lib/env';

type Methods = { cash_enabled: boolean; other_enabled: boolean };
type Settings = Methods & { zelle_available: boolean; platform_fee_bps: number | null; salon_locations: string[] };
type StripeConnection = { account_type: string | null; status: string; charges_enabled: boolean; payouts_enabled: boolean; details_submitted: boolean } | null;
type Payouts = { bank_last4: string | null; bank_name: string | null; interval: 'manual' | 'daily' | 'weekly' | 'monthly' | null; weekly_anchor: string | null; monthly_anchor: number | null } | null;
export type StripeState = 'not_connected' | 'pending' | 'restricted' | 'active';

const defaults: Settings = { cash_enabled: true, other_enabled: true, zelle_available: false, platform_fee_bps: null, salon_locations: [] };

/** Maps a row of mova_stripe_connections to the four states shown on 16a/16b. */
export function stripeState(connection: StripeConnection): StripeState {
  switch (connection?.status) {
    case 'pending': return 'pending';
    case 'restricted': return 'restricted';
    case 'active': return connection.charges_enabled ? 'active' : 'pending';
    default: return 'not_connected';
  }
}

export function formatFeePercent(bps: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(bps / 10000);
}

const titleCase = (value: string) => value.toLocaleLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());

/** Payout schedule label for board 16b; the schedule is read from Stripe and never edited in Mova. */
type Translate = (key: string, options?: Record<string, unknown>) => string;
export function scheduleLabel(payouts: Payouts, t: Translate, locale: string) {
  switch (payouts?.interval) {
    case 'daily': return t('money.schedule.daily');
    case 'manual': return t('money.schedule.manual');
    case 'monthly': return payouts.monthly_anchor ? t('money.schedule.monthly', { day: payouts.monthly_anchor }) : t('money.managedInStripe');
    case 'weekly': {
      const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const index = days.indexOf(payouts.weekly_anchor ?? '');
      if (index < 0) return t('money.managedInStripe');
      const day = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + index)));
      return t('money.schedule.weekly', { day });
    }
    default: return t('money.managedInStripe');
  }
}

export type PaymentSettingsEmbed = {
  /** Onboarding step 6: saves any change to the manual methods, then continues. */
  onContinue: () => Promise<void>;
  /** Return to onboarding locations to review which salons collect payments. */
  onEditLocations?: () => void;
  continueLabel: string;
};

export function PaymentSettingsPage({ embedded }: { embedded?: PaymentSettingsEmbed } = {}) {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { client, businessId, loading: identityLoading } = useArtistBusiness();
  const [settings, setSettings] = useState<Settings>(defaults);
  const [savedMethods, setSavedMethods] = useState<Methods>(defaults);
  const [stripeAvailable, setStripeAvailable] = useState(false);
  const [stripeSandbox, setStripeSandbox] = useState(false);
  const [connection, setConnection] = useState<StripeConnection>(null);
  const [payouts, setPayouts] = useState<Payouts>(null);
  const [dashboardUrl, setDashboardUrl] = useState<string | null>(null);
  const [stripeBusy, setStripeBusy] = useState(false);
  const [stripeError, setStripeError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [needsMethod, setNeedsMethod] = useState(false);

  const headers = useCallback(async () => {
    if (!client) return null;
    const { data: { session } } = await client.auth.getSession();
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, 'x-mova-artist-business-id': businessId ?? '' };
  }, [client, businessId]);

  const load = useCallback(async () => {
    const h = await headers();
    if (!h) return;
    setLoading(true); setLoadError(false);
    try {
      const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/payment-settings`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'get' }) });
      const body = await response.json();
      if (!response.ok || body.error || typeof body.data?.cash_enabled !== 'boolean' || typeof body.data?.other_enabled !== 'boolean') throw new Error();
      const next: Settings = { ...defaults, ...body.data, salon_locations: Array.isArray(body.data.salon_locations) ? body.data.salon_locations : [] };
      setSettings(next);
      setSavedMethods({ cash_enabled: next.cash_enabled, other_enabled: next.other_enabled });
    } catch { setLoadError(true); } finally { setLoading(false); }
  }, [headers]);
  useEffect(() => { void load(); }, [load]);

  const loadStripe = useCallback(async () => {
    const h = await headers();
    if (!h) return;
    try {
      const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/stripe-connect-onboard`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'status' }) });
      const body = await response.json().catch(() => null);
      // While Stripe is switched off for this environment the card stays "Not set up" without an error.
      if (!response.ok && (body?.data?.code === 'STRIPE_TEST_MODE_DISABLED' || body?.data?.code === 'STRIPE_TEST_CONFIGURATION_MISSING')) return;
      if (!response.ok) throw new Error();
      setStripeAvailable(body.data?.available === true);
      setStripeSandbox(body.data?.test_mode === true);
      setConnection(body.data?.connected ?? null);
      setPayouts(body.data?.payouts ?? null);
      setDashboardUrl(typeof body.data?.dashboard_url === 'string' && body.data.dashboard_url.startsWith('https://') ? body.data.dashboard_url : null);
    } catch { setStripeError(true); }
  }, [headers]);
  useEffect(() => { void loadStripe(); }, [loadStripe]);

  const dirty = settings.cash_enabled !== savedMethods.cash_enabled || settings.other_enabled !== savedMethods.other_enabled;
  const setMethod = (key: keyof Methods, value: boolean) => { setSaved(false); setSettings((old) => ({ ...old, [key]: value })); };

  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    if (saveInFlight.current) return false;
    saveInFlight.current = true;
    setSaving(true); setSaveError(false); setSaved(false);
    try {
      const h = await headers();
      if (!h) throw new Error();
      const methods = { cash_enabled: settings.cash_enabled, other_enabled: settings.other_enabled };
      const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/payment-settings`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'save', ...methods }) });
      const { data, error } = await response.json();
      if (!response.ok || error || data?.cash_enabled !== methods.cash_enabled || data?.other_enabled !== methods.other_enabled) throw new Error();
      setSavedMethods({ cash_enabled: data.cash_enabled, other_enabled: data.other_enabled });
      setSaved(true);
      return true;
    } catch { setSaveError(true); return false; } finally { saveInFlight.current = false; setSaving(false); }
  };

  const connectStripe = async () => {
    const h = await headers();
    if (!h) return;
    setStripeBusy(true); setStripeError(false);
    try {
      const response = await fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/stripe-connect-onboard`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'start', return_path: embedded ? '/onboarding/payments' : window.location.pathname }) });
      const body = await response.json();
      if (!response.ok || typeof body.data?.authorization_url !== 'string') throw new Error();
      window.location.assign(body.data.authorization_url);
    } catch { setStripeError(true); setStripeBusy(false); }
  };

  const state = stripeState(connection);
  const continueSetup = async () => {
    if (!embedded) return;
    setNeedsMethod(false);
    // At least one way to get paid: Stripe, a recorded method, or a salon that collects for you.
    if (state !== 'active' && !settings.cash_enabled && !settings.other_enabled && settings.salon_locations.length === 0) { setNeedsMethod(true); return; }
    setContinuing(true);
    try { if (await save()) await embedded.onContinue(); } finally { setContinuing(false); }
  };
  const fee = useMemo(() => settings.platform_fee_bps == null ? null : formatFeePercent(settings.platform_fee_bps, i18n.language), [settings.platform_fee_bps, i18n.language]);
  const feeNote = (rest: string) => fee && <p className="mova-payment-settings__fee"><strong>{t('money.feeNoteStrong', { percent: fee })}</strong>{rest}</p>;
  const salonNames = settings.salon_locations.length
    ? new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(settings.salon_locations)
    : '';

  const stripeAction = (label: string) => stripeAvailable
    ? <Button type="button" loading={stripeBusy} onClick={() => void connectStripe()}>{label}</Button>
    : <><Button type="button" disabled>{label}</Button><small>{t('money.stripeSetupUnavailable')}</small></>;

  const Root = embedded ? 'div' : 'main';
  return <Root className={`mova-payment-settings${embedded ? ' mova-payment-settings--embedded' : ' mova-page'}`}>
    {!embedded && <ScreenHeader title={t('money.paymentSettingsTitle')} onBack={() => navigate(operatorUrl(businessId, 'settings'))} backLabel={t('settings.close')} />}
    {identityLoading || loading ? <p role="status" aria-busy="true">{t('money.loading')}</p>
      : loadError ? <ErrorState title={t('money.settingsError')} retryLabel={t('money.retry')} onRetry={() => void load()} />
      : <>
        {!embedded && <div className="mova-payment-settings__head"><h1>{t('money.howYouGetPaid')}</h1><p>{t('money.paymentSettingsIntro')}</p></div>}

        <Card className="mova-payment-settings__stripe">
          <div className="mova-payment-settings__card-head">
            <h2 id="payment-online-heading">{t('money.onlinePayments')}</h2>
            <span className={`mova-payment-settings__pill is-${state}`} data-testid="stripe-state">{t(`money.stripeState.${state}`)}</span>
          </div>
          {stripeSandbox && <p className="mova-payment-settings__test">{t('money.stripeTestModeLabel')}</p>}

          {state === 'not_connected' && <>
            <p>{t('money.stripeDescription')}</p>
            <ul className="mova-payment-settings__benefits">
              <li>{t('money.stripeBenefitDeposit')}</li><li>{t('money.stripeBenefitPayLink')}</li><li>{t('money.stripeBenefitWallets')}</li>
            </ul>
            {feeNote(t('money.feeNoteSetup'))}
            {stripeAction(t('money.connectStripe'))}
            <small>{t('money.stripeIdNote')}</small>
          </>}

          {state === 'pending' && <>
            <p className="mova-payment-settings__notice">{t('money.stripePendingNote')}</p>
            <dl className="mova-payment-settings__facts">
              <dt>{t('money.cardPayments')}</dt><dd>{t('money.notYet')}</dd>
              <dt>{t('money.payoutsToBank')}</dt><dd>{t('money.notYet')}</dd>
            </dl>
            {stripeAction(t('money.continueStripe'))}
          </>}

          {state === 'restricted' && <>
            <p className="mova-payment-settings__notice is-alert" role="alert"><strong>{t('money.restrictedStrong')}</strong> {t('money.restrictedRest')}</p>
            {stripeAction(t('money.fixInStripe'))}
          </>}

          {state === 'active' && <>
            <dl className="mova-payment-settings__facts">
              <dt>{t('money.cardPayments')}</dt><dd>{t('money.statusOn')}</dd>
              <dt>{t('money.payoutsTo')}</dt><dd data-testid="payout-bank">{!connection?.payouts_enabled ? t('money.statusPaused') : payouts?.bank_last4 ? t('money.bankEnding', { bank: payouts.bank_name ? titleCase(payouts.bank_name) : t('money.bankGeneric'), last4: payouts.bank_last4 }) : t('money.managedInStripe')}</dd>
              <dt>{t('money.payoutSchedule')}</dt><dd data-testid="payout-schedule">{scheduleLabel(payouts, t as unknown as Translate, i18n.language)}</dd>
            </dl>
            {feeNote(t('money.feeNoteActive'))}
            <div className="mova-payment-settings__links">
              {!embedded && <a className="mova-button mova-button--secondary" href={operatorUrl(businessId, 'money')}>{t('money.seePayouts')}</a>}
              {dashboardUrl && <a className="mova-button mova-button--secondary" href={dashboardUrl} target="_blank" rel="noreferrer">{t('money.openStripe')}</a>}
            </div>
            <small>{t('money.stripeManagedNote')}</small>
          </>}
          {stripeError && <p role="alert">{t('money.stripeConnectError')}</p>}
        </Card>

        <Card className="mova-payment-settings__manual">
          <h2>{t('money.recordedPayments')}</h2>
          <p>{t('money.recordedOnlyDisclaimer')}</p>
          <Toggle label={t('money.methods.cash')} description={t('money.cashHint')} checked={settings.cash_enabled} disabled={saving} onChange={(value) => setMethod('cash_enabled', value)} />
          {/* Zelle: hidden until owner decision A-16 (zelle_available is always false today). */}
          <Toggle label={t('money.methods.other')} description={t('money.otherHint')} checked={settings.other_enabled} disabled={saving} onChange={(value) => setMethod('other_enabled', value)} />
        </Card>

        {salonNames && <aside className="mova-payment-settings__salon">
          <p><strong>{t('money.salonCollectsFor', { names: salonNames })}</strong> {t('money.salonCollectsRest')}</p>
          {embedded
            ? <button type="button" className="mova-payment-settings__location-link" onClick={embedded.onEditLocations}>{t('money.changeInLocations')}</button>
            : <a href={operatorUrl(businessId, 'settings/locations')}>{t('money.changeInLocations')}</a>}
        </aside>}

        {saved && <p role="status" className="mova-visually-hidden">{t('money.settingsSaved')}</p>}
        {needsMethod && <p role="alert">{t('money.onboardingNeedsMethod')}</p>}
        <footer className="mova-payment-settings__actions">
          {saveError && <p role="alert">{t('money.settingsSaveError')}</p>}
          {embedded
            ? <Button type="button" loading={saving || continuing} onClick={() => void continueSetup()}>{embedded.continueLabel}</Button>
            : <Button type="button" loading={saving} disabled={!dirty} onClick={() => void save()}>{saved && !dirty ? t('money.savedShort') : t('money.savePaymentSettings')}</Button>}
        </footer>
      </>}
  </Root>;
}

export default PaymentSettingsPage;
