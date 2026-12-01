import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, ErrorState, Icon, IconButton, ScreenHeader, Sheet, Toggle } from '../../components';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { useNavigate } from 'react-router';
import { operatorUrl } from '../../app/operator-url';
import { locationColorIndex, locationColors } from './location-colors';

type Location = { id: string; name: string; location_type: string; booking_mode: string; payment_collector: string; time_zone: string; display_color_index: number; is_active: boolean };
type HoursRow = { weekday: number; opens_at: string; closes_at: string };
type LocationActiveResult = { is_active: boolean; open_bookings: number };

function zoneLabel(timeZone: string, locale: string) {
  try { return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value ?? timeZone; }
  catch { return timeZone; }
}
const clockLabel = (value: string, locale: string) => {
  const [hour = 0, minute = 0] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, hour, minute));
};

export function LocationsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { client, businessId, loading: identityLoading } = useArtistBusiness();
  const [locations, setLocations] = useState<Location[]>([]);
  const [hours, setHours] = useState<Record<string, HoursRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusLocation, setStatusLocation] = useState<Location | null>(null);
  const [openBookingCount, setOpenBookingCount] = useState<number | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [colorLocation, setColorLocation] = useState<Location | null>(null);
  const [colorBusy, setColorBusy] = useState(false);
  const [colorError, setColorError] = useState(false);

  const saveColor = async (index: number) => {
    if (!client || !businessId || !colorLocation || colorBusy) return;
    if (index === locationColorIndex(colorLocation.display_color_index)) {
      setColorLocation(null);
      return;
    }
    setColorBusy(true);
    setColorError(false);
    try {
      const { error } = await client.from('mova_locations')
        .update({ display_color_index: index })
        .eq('artist_business_id', businessId)
        .eq('id', colorLocation.id)
        .select('id')
        .single();
      if (error) throw error;
      setLocations((current) => current.map((location) => location.id === colorLocation.id
        ? { ...location, display_color_index: index }
        : location));
      setColorLocation(null);
    } catch {
      setColorError(true);
    } finally {
      setColorBusy(false);
    }
  };

  const load = async () => {
    if (!client || !businessId) return;
    setLoading(true); setError(false);
    const { data, error: queryError } = await client.from('mova_locations')
      .select('id,name,location_type,booking_mode,payment_collector,time_zone,display_color_index,is_active')
      .eq('artist_business_id', businessId).order('created_at');
    if (queryError) { setError(true); setLoading(false); return; }
    const rows = (data ?? []) as Location[];
    const hourResults = await Promise.all(rows.map(async (location) => {
      const result = await client.from('mova_location_hours').select('weekday,opens_at,closes_at').eq('location_id', location.id).eq('artist_business_id', businessId);
      if (result.error) throw result.error;
      return [location.id, (result.data ?? []) as HoursRow[]] as const;
    })).catch(() => null);
    if (!hourResults) { setError(true); setLoading(false); return; }
    setLocations(rows);
    setHours(Object.fromEntries(hourResults));
    setExpandedId((current) => current && rows.some((row) => row.id === current) ? current : rows[0]?.id ?? null);
    setLoading(false);
  };

  useEffect(() => { void load(); }, [client, businessId]);
  const openLocation = (id?: string) => {
    const base = 'settings/locations/new';
    const query = id ? `?location_id=${encodeURIComponent(id)}` : '';
    navigate(operatorUrl(businessId, `${base}${query}`));
  };

  const openStatusSheet = (location: Location) => {
    setStatusLocation(location);
    setOpenBookingCount(null);
    setStatusError(false);
    if (!location.is_active || !client || !businessId) return;
    setStatusBusy(true);
    void client.from('mova_appointments').select('id', { count: 'exact', head: true })
      .eq('artist_business_id', businessId).eq('location_id', location.id)
      .in('status', ['pending_payment', 'pending_artist', 'confirmed'])
      .then(({ count, error: countError }) => {
        if (countError) setStatusError(true);
        else setOpenBookingCount(count ?? 0);
        setStatusBusy(false);
      });
  };

  const refreshOpenBookings = async () => {
    if (!client || !businessId || !statusLocation) return;
    setStatusBusy(true);
    setStatusError(false);
    const { count, error: countError } = await client.from('mova_appointments').select('id', { count: 'exact', head: true })
      .eq('artist_business_id', businessId).eq('location_id', statusLocation.id)
      .in('status', ['pending_payment', 'pending_artist', 'confirmed']);
    if (countError) setStatusError(true);
    else setOpenBookingCount(count ?? 0);
    setStatusBusy(false);
  };

  const setLocationActive = async () => {
    if (!client || !businessId || !statusLocation || statusBusy) return;
    setStatusBusy(true);
    setStatusError(false);
    const { data, error: updateError } = await client.rpc('mova_set_location_active', {
      p_artist_business_id: businessId,
      p_location_id: statusLocation.id,
      p_is_active: !statusLocation.is_active,
    });
    if (updateError) {
      setStatusError(true);
      setStatusBusy(false);
      return;
    }
    const result = data as LocationActiveResult;
    setLocations((current) => current.map((location) => location.id === statusLocation.id
      ? { ...location, is_active: result.is_active }
      : location));
    if (statusLocation.is_active && result.open_bookings > 0) {
      setOpenBookingCount(result.open_bookings);
      setStatusBusy(false);
      return;
    }
    setStatusLocation(null);
    setStatusBusy(false);
  };

  if (identityLoading || loading) return <main className="mova-page"><p role="status" aria-busy="true">{t('locations.loading')}</p></main>;
  if (!businessId) return <main className="mova-page"><ErrorState title={t('locations.identityError')} retryLabel={t('locations.retry')} onRetry={() => window.location.reload()} /></main>;
  return <main className="mova-page mova-location-settings">
    <ScreenHeader onBack={() => navigate(operatorUrl(businessId, 'settings'))} trailing={<IconButton label={t('locations.add')} icon="plus" onClick={() => openLocation()} />} />
    <h1>{t('locations.title')}</h1>
    {error && <ErrorState title={t('locations.error')} retryLabel={t('locations.retry')} onRetry={() => void load()} />}
    {!error && locations.length === 0 && <EmptyState title={t('locations.empty')} action={<Button onClick={() => openLocation()}>{t('locations.add')}</Button>} />}
    <div className="mova-location-list">{locations.map((location) => {
      const days = [...(hours[location.id] ?? [])].sort((a, b) => a.weekday - b.weekday);
      const color = locationColorIndex(location.display_color_index);
      const expanded = expandedId === location.id;
      const collectorLabel = location.payment_collector === 'artist'
        ? t('locations.cardCollector.artist')
        : location.payment_collector === 'salon'
          ? t('locations.cardCollector.salon')
          : t('locations.cardCollector.unknown');
      return <Card className={`mova-location-card${expanded ? ' is-featured' : ''}`} key={location.id}>
        <header className="mova-location-card__heading">
          <button
            type="button"
            className="mova-location-card__color"
            data-location-color={color}
            aria-haspopup="dialog"
            aria-label={t('locations.color.change', { name: location.name, color: t(`locations.color.names.${locationColors[color]}`) })}
            onClick={() => { setColorError(false); setColorLocation(location); }}
          ><span className="mova-location-card__dot" aria-hidden="true" /></button>
          <h2><button type="button" className="mova-location-card__toggle" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : location.id)}>{location.name}</button></h2>
          <div className="mova-location-card__booking">
            <Toggle
              label={t('locations.bookingSwitch')}
              aria-label={t('locations.bookingSwitchFor', { name: location.name })}
              aria-haspopup="dialog"
              checked={location.is_active}
              onChange={() => openStatusSheet(location)}
            />
          </div>
        </header>
        <p className="mova-location-card__type">{t(`locations.types.${location.location_type}`)} · {zoneLabel(location.time_zone, i18n.language)}</p>
        <div className="mova-location-card__chips"><span className={location.booking_mode === 'request' ? 'is-request' : ''}>{t(`locations.cardMode.${location.booking_mode}`)}</span><span>{collectorLabel}</span></div>
        {expanded && <>
          <div className="mova-location-card__hours">{days.map((row) => <p key={row.weekday}><span>{t(`locations.weekdaysShort.${row.weekday}`)}</span><strong>{clockLabel(row.opens_at, i18n.language)} – {clockLabel(row.closes_at, i18n.language)}</strong></p>)}</div>
          <div className="mova-location-card__actions">
            <Button type="button" variant="secondary" onClick={() => openLocation(location.id)}>{t('screens.locations.editHours')}</Button>
          </div>
        </>}
      </Card>;
    })}</div>
    <Sheet
      open={Boolean(colorLocation)}
      title={t('locations.color.title')}
      closeLabel={t('settings.cancel')}
      onClose={() => { if (!colorBusy) setColorLocation(null); }}
    >
      {colorLocation && <>
        <div className="mova-location-palette" role="group" aria-label={colorLocation.name} aria-busy={colorBusy}>
          {locationColors.map((name, index) => {
            const selected = index === locationColorIndex(colorLocation.display_color_index);
            const label = t(`locations.color.names.${name}`);
            return <button
              key={name}
              type="button"
              className="mova-location-palette__swatch"
              data-location-color={index}
              aria-label={label}
              aria-pressed={selected}
              title={label}
              disabled={colorBusy}
              onClick={() => void saveColor(index)}
            >{selected && <span><Icon name="check" size={16} /></span>}</button>;
          })}
        </div>
        {colorBusy && <p role="status">{t('locations.color.saving')}</p>}
        {colorError && <p role="alert">{t('locations.color.error')}</p>}
      </>}
    </Sheet>
    <Sheet open={Boolean(statusLocation)} title={statusLocation?.is_active ? t('locations.disableTitle') : t('locations.enableTitle')} closeLabel={t('settings.cancel')} onClose={() => { if (!statusBusy) setStatusLocation(null); }}>
      <div className="mova-form-stack mova-location-status-sheet">
        {statusLocation?.is_active ? <>
          <p>{t('locations.disableIntro', { name: statusLocation.name })}</p>
          {statusError && <p role="alert">{t('locations.statusError')}</p>}
          {openBookingCount === null ? <>{!statusError&&<p role="status" aria-busy="true">{t('locations.checkingBookings')}</p>}{statusError&&<Button type="button" variant="secondary" loading={statusBusy} onClick={() => void refreshOpenBookings()}>{t('settings.retry')}</Button>}</> : openBookingCount > 0 ? <>
            <p role="status">{t('locations.openBookings', { count: openBookingCount })}</p>
            <p>{t('locations.closeBookingsBeforeDisable')}</p>
            <Button type="button" variant="secondary" onClick={() => { setStatusLocation(null); navigate(operatorUrl(businessId, 'calendar')); }}>{t('locations.openCalendar')}</Button>
            <Button type="button" variant="ghost" loading={statusBusy} onClick={() => void refreshOpenBookings()}>{t('locations.recheckBookings')}</Button>
          </> : <>
            <p>{t('locations.noOpenBookings')}</p>
            <Button type="button" variant="destructive" loading={statusBusy} onClick={() => void setLocationActive()}>{t('locations.confirmDisable')}</Button>
          </>}
        </> : <>
          <p>{t('locations.enableIntro', { name: statusLocation?.name ?? '' })}</p>
          {statusError && <p role="alert">{t('locations.statusError')}</p>}
          <Button type="button" loading={statusBusy} onClick={() => void setLocationActive()}>{t('locations.confirmEnable')}</Button>
        </>}
      </div>
    </Sheet>
  </main>;
}

export default LocationsPage;
