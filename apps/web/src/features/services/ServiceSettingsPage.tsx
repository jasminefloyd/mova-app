import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, ErrorState, ScreenHeader, TextArea, TextField, Toggle } from '../../components';
import { useNavigate, useSearchParams } from 'react-router';
import { operatorUrl } from '../../app/operator-url';
import { useArtistBusiness } from '../settings/useArtistBusiness';

type ServiceRow = { id: string; name: string; category: string; description: string; duration_minutes: number; buffer_minutes: number; base_price_minor: number; status: 'draft' | 'active' | 'inactive'; deposit_type: 'none' | 'fixed' | 'percent'; deposit_value: number; location_assignment_mode: 'all' | 'selected' };
type LocationRow={id:string;name:string;booking_mode:'instant'|'request';payment_collector:'artist'|'salon'};
type LocationOverride={service_id:string;location_id:string;price_minor_override:number|null;duration_minutes_override:number|null};
type ServiceLook={id:string;media_path:string;is_published:boolean;image_url:string;service_ids:string[]};
type ServiceForm = Omit<ServiceRow, 'id'> & { id?: string; price: string; deposit: string; locationOverrides: Record<string,{enabled:boolean;price:string;duration:string}> };
const blank: ServiceForm = { name: '', category: '', description: '', duration_minutes: 60, buffer_minutes: 0, base_price_minor: 0, status: 'active', deposit_type: 'none', deposit_value: 0, location_assignment_mode: 'all', price: '', deposit: '', locationOverrides:{} };

export type ServiceEditorEmbed = {
  /** Locations ticked when the form opens (onboarding pre-selects the locations from step 4). */
  preselectLocationIds: string[];
  onSaved: () => void;
  onCancel?: () => void;
};

// Onboarding step 5 embeds the same Add a service form as Settings.
export function ServiceSettingsPage({ embedded }: { embedded?: ServiceEditorEmbed } = {}) {
  const navigate=useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('return_to') === '/onboarding/services' ? '/onboarding/services' : '';
  const { t } = useTranslation();
  const { client, businessId, loading: identityLoading } = useArtistBusiness();
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [locations,setLocations]=useState<LocationRow[]>([]);
  const [overrides,setOverrides]=useState<LocationOverride[]>([]);
  const [looks,setLooks]=useState<ServiceLook[]>([]);
  const [form, setForm] = useState<ServiceForm | null>(() => embedded || searchParams.get('new') === '1' ? blank : null);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [locationAssignmentError, setLocationAssignmentError] = useState(false);
  const [locationSaveError, setLocationSaveError] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const formElement = useRef<HTMLFormElement>(null);
  const navigateAfterSave = useRef(false);
  const newServiceId = useRef<string | null>(null);
  const savingService = useRef(false);
  const [validationKey, setValidationKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!client || !businessId) return;
    setReady(false);
    setError(false);
    const [{ data, error: queryError },{data:locationData,error:locationError},{data:lookData,error:lookError}] = await Promise.all([client.from('mova_services')
      .select('id, name, category, description, duration_minutes, buffer_minutes, base_price_minor, status, deposit_type, deposit_value, location_assignment_mode')
      .eq('artist_business_id', businessId).order('created_at'),client.from('mova_locations').select('id,name,booking_mode,payment_collector').eq('artist_business_id',businessId).eq('is_active',true).order('name'),client.from('mova_portfolio_items').select('id,media_path,is_published').eq('artist_business_id',businessId).order('sort_order')]);
    if (queryError||locationError||lookError) { setError(true); setReady(true); } else {
      const serviceRows=(data??[]) as ServiceRow[];const activeLocations=(locationData??[]) as LocationRow[];setServices(serviceRows);setLocations(activeLocations);
      const lookRows = await Promise.all((lookData ?? []).map(async (look) => {
        const [{ data: signed }, { data: linked }] = await Promise.all([
          client.storage.from('mova_portfolio_media').createSignedUrl(look.media_path, 300),
          client.from('mova_portfolio_service_links').select('service_id').eq('portfolio_item_id', look.id),
        ]);
        return { ...look, image_url: signed?.signedUrl ?? '', service_ids: linked?.map((item) => item.service_id) ?? [] } as ServiceLook;
      }));
      setLooks(lookRows);
      const preselect = embedded ? activeLocations.filter((item) => embedded.preselectLocationIds.includes(item.id)) : activeLocations.length === 1 ? activeLocations : [];
      if (preselect.length) setForm((current) => current && !current.id && Object.keys(current.locationOverrides).length === 0
        ? { ...current, locationOverrides: Object.fromEntries(preselect.map((item) => [item.id, { enabled: true, price: '', duration: '' }])) }
        : current);
      if(serviceRows.length){const {data:overrideData,error:overrideError}=await client.from('mova_service_locations').select('service_id,location_id,price_minor_override,duration_minutes_override').in('service_id',serviceRows.map((item)=>item.id));if(overrideError)setError(true);else setOverrides((overrideData??[]) as LocationOverride[]);}else setOverrides([]);
      setReady(true);
    }
  // The embed's pre-selection only applies to the first load, so it is deliberately not a dependency.
  }, [businessId, client]);

  useEffect(() => { void load(); }, [load]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const openLooksAfterSave = navigateAfterSave.current;
    navigateAfterSave.current = false;
    if (!client || !businessId || !form || savingService.current) return;
    setLocationAssignmentError(false);
    setLocationSaveError(false);
    setValidationKey(null);
    setError(false);
    const validateField = (key: string, name: string) => {
      setValidationKey(key);
      formElement.current?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.focus();
    };
    if (!form.name.trim()) return validateField('settings.serviceNameRequired', 'service-name');
    const priceMinor = parseMoney(form.price, true);
    if (priceMinor === null) return validateField('settings.servicePriceInvalid', 'service-price');
    const depositValue = form.deposit_type === 'none' ? 0 : parseMoney(form.deposit, form.deposit_type === 'fixed');
    if (depositValue === null || (form.deposit_type === 'percent' && (depositValue < 1 || depositValue > 10_000))) {
      return validateField('settings.serviceDepositInvalid', 'service-deposit');
    }

    const selectedLocations = Object.entries(form.locationOverrides).filter(([, value]) => value.enabled);
    if (locations.length && !selectedLocations.length) {
      setLocationAssignmentError(true);
      formElement.current?.querySelector<HTMLInputElement>('.mova-service-form__locations input[type="checkbox"]')?.focus();
      return;
    }
    const assignments = [];
    for (const [locationId, value] of selectedLocations) {
      const price = value.price.trim() ? parseMoney(value.price, true) : null;
      if (value.price.trim() && price === null) return validateField('settings.servicePriceInvalid', `location-price-${locationId}`);
      assignments.push({
        location_id: locationId,
        price_minor_override: price,
        duration_minutes_override: value.duration.trim() ? Number(value.duration) : null,
      });
    }

    const serviceId = form.id ?? (newServiceId.current ??= crypto.randomUUID());
    savingService.current = true;
    setLoading(true);
    try {
      const { data, error: saveError } = await client.rpc('mova_save_service', {
        p_business_id: businessId,
        p_service_id: serviceId,
        p_create: !form.id,
        p_service: {
          name: form.name.trim(),
          category: form.category.trim() || form.name.trim(),
          description: form.description.trim(),
          duration_minutes: form.duration_minutes,
          buffer_minutes: form.buffer_minutes,
          base_price_minor: priceMinor,
          status: form.status,
          deposit_type: form.deposit_type,
          deposit_value: depositValue,
        },
        p_locations: assignments,
      });
      if (saveError?.message === 'SERVICE_LOCATIONS_INVALID') {
        setLocationSaveError(true);
        return;
      }
      if (saveError || data !== serviceId) throw new Error('SERVICE_SAVE_FAILED');
      newServiceId.current = null;
      if (embedded) embedded.onSaved();
      else {
        setForm(null);
        await load();
        if (returnTo) navigate(returnTo);
      }
      if (openLooksAfterSave) navigate(operatorUrl(businessId, 'settings/portfolio'));
    } catch {
      setError(true);
    } finally {
      savingService.current = false;
      setLoading(false);
    }
  };

  const edit = async (service: ServiceRow) => {if(!client)return;const {data}=await client.from('mova_service_locations').select('location_id,price_minor_override,duration_minutes_override').eq('service_id',service.id);const locationOverrides=Object.fromEntries(locations.map((location)=>{const item=data?.find((entry)=>entry.location_id===location.id);return[location.id,{enabled:service.location_assignment_mode==='all'||Boolean(item),price:item?.price_minor_override==null?'':formatMoneyInput(item.price_minor_override),duration:item?.duration_minutes_override==null?'':String(item.duration_minutes_override)}];}));setForm({ ...service, locationOverrides, price: formatMoneyInput(service.base_price_minor), deposit: service.deposit_type === 'fixed' ? formatMoneyInput(service.deposit_value) : service.deposit_type === 'percent' ? String(service.deposit_value / 100) : '' });};
  const setStatus = async (service: ServiceRow) => {
    if (!client) return;
    const { error: updateError } = await client.from('mova_services').update({ status: service.status === 'active' ? 'inactive' : 'active' }).eq('id', service.id);
    if (updateError) setError(true); else await load();
  };
  const deactivateService = async (serviceId: string) => {
    if (!client || !businessId) return;
    setLoading(true); setError(false);
    const { error: updateError } = await client.from('mova_services').update({ status: 'inactive' }).eq('id', serviceId).eq('artist_business_id', businessId);
    if (updateError) setError(true);
    else { setConfirmDeactivate(false); setForm(null); await load(); }
    setLoading(false);
  };

  const startNewService = () => {
    newServiceId.current = null;
    setValidationKey(null);
    setLocationAssignmentError(false);
    setLocationSaveError(false);
    setError(false);
    setForm({ ...blank, locationOverrides: locations.length === 1
      ? { [locations[0]!.id]: { enabled: true, price: '', duration: '' } }
      : {} });
  };

  const serviceForm = (form: ServiceForm) => <Card className="mova-service-form"><form ref={formElement} className="mova-form-stack" onSubmit={(event) => void save(event)} onInvalid={() => {
        navigateAfterSave.current = false;
        setValidationKey('settings.serviceFieldsInvalid');
      }}>
      {embedded?.onCancel && <ScreenHeader onBack={embedded.onCancel} backLabel={t('settings.cancel')} />}
      <h1>{t(form.id ? 'settings.editService' : 'settings.addService')}</h1>
      <TextField label={t('settings.serviceName')} name="service-name" required maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.currentTarget.value })} />
      <TextArea label={t('settings.serviceDescription')} maxLength={140} value={form.description} onChange={(event) => setForm({ ...form, description: event.currentTarget.value })} />
      <div className="mova-service-numbers mova-service-form__numbers"><TextField label={t('settings.durationShort')} type="number" min="5" max="1440" step="1" required value={form.duration_minutes} onChange={(event) => setForm({ ...form, duration_minutes: Number(event.currentTarget.value) })} /><TextField label={t('settings.bufferLabel')} type="number" min="0" max="1440" step="1" required value={form.buffer_minutes} onChange={(event) => setForm({ ...form, buffer_minutes: Number(event.currentTarget.value) })} /><TextField label={t('settings.priceShort')} name="service-price" required inputMode="decimal" value={form.price} onChange={(event) => setForm({ ...form, price: event.currentTarget.value })} /></div>
      <section className="mova-service-form__deposit"><Toggle label={t('settings.depositToggle')} checked={form.deposit_type !== 'none'} onChange={(value)=>setForm({...form,deposit_type:value?'fixed':'none',deposit:value?form.deposit:''})}/>
        {form.deposit_type !== 'none' && <div className="mova-service-form__deposit-fields"><div role="group" aria-label={t('settings.depositKind')} className="mova-service-form__deposit-kind"><button type="button" aria-pressed={form.deposit_type==='fixed'} onClick={()=>setForm({...form,deposit_type:'fixed'})}>$</button><button type="button" aria-pressed={form.deposit_type==='percent'} onClick={()=>setForm({...form,deposit_type:'percent'})}>%</button></div><TextField label={form.deposit_type === 'fixed' ? t('settings.depositAmount') : t('settings.depositPercent')} name="service-deposit" required inputMode="decimal" value={form.deposit} onChange={(event) => setForm({ ...form, deposit: event.currentTarget.value })} /></div>}
        <p>{t('settings.depositLocationNote')}</p>
      </section>
      <section className="mova-service-form__locations"><h2>{t('settings.locationOverrides')}</h2><p>{t('settings.locationAssignmentHint')}</p><div className="mova-service-form__location-list">{locations.map((location)=>{const value=form.locationOverrides[location.id]??{enabled:false,price:'',duration:''};const depositAmount=form.deposit_type==='fixed'?parseMoney(form.deposit,true):form.deposit_type==='percent'?Math.round((parseMoney(value.price,true)??parseMoney(form.price,true)??0)*(parseMoney(form.deposit)??0)/10000):0;const paymentLine=location.payment_collector==='salon'||form.deposit_type==='none'?t('settings.noDeposit'):`${t('settings.deposit')} ${formatMoney(depositAmount??0)}`;return <div className="mova-service-form__location" key={location.id}><label><input type="checkbox" checked={value.enabled} onChange={(event)=>{setLocationAssignmentError(false);setForm({...form,locationOverrides:{...form.locationOverrides,[location.id]:{...value,enabled:event.target.checked}}});}}/><span><strong>{location.name}</strong><small>{value.enabled?`${t(location.payment_collector==='artist'?'settings.youCollect':'settings.salonCollects')} · ${t(location.booking_mode==='instant'?'settings.instantBookingShort':'settings.requestToBookShort')} · ${paymentLine}`:t('settings.locationNotAssigned')}</small></span></label>{value.enabled&&<div className="mova-form-grid"><TextField label={t('settings.overridePrice')} name={`location-price-${location.id}`} inputMode="decimal" value={value.price} onChange={(event)=>setForm({...form,locationOverrides:{...form.locationOverrides,[location.id]:{...value,price:event.target.value}}})}/><TextField label={t('settings.overrideDuration')} type="number" min="5" max="1440" value={value.duration} onChange={(event)=>setForm({...form,locationOverrides:{...form.locationOverrides,[location.id]:{...value,duration:event.target.value}}})}/></div>}</div>;})}</div>{locations.length===0&&<p>{t('settings.locationOverridesLater')}</p>}</section>
      <section className="mova-service-form__looks"><h2>{t('settings.looksForService')}</h2><p>{t('settings.looksForServiceHint')}</p>
        <div className="mova-service-form__look-thumbs">{looks.filter((look) => look.service_ids.includes(form.id ?? '')).slice(0, 4).map((look) => look.image_url ? <img key={look.id} src={look.image_url} alt="" /> : <span key={look.id} />)}{looks.filter((look) => look.service_ids.includes(form.id ?? '')).length === 0 && <p>{t('settings.noLooksLinked')}</p>}</div>
        <button className="mova-scheduling__inline-link" type="button" onClick={() => { navigateAfterSave.current = true; formElement.current?.requestSubmit(); }}>{t('settings.addOrEditLooks')}</button>
      </section>
      <Toggle label={t('settings.bookable')} description={t('settings.bookableDescription')} checked={form.status==='active'} onChange={(value)=>setForm({...form,status:value?'active':'inactive'})}/>
      {form.id && <section className="mova-service-form__delete"><button type="button" onClick={() => setConfirmDeactivate(true)} disabled={loading}>{t('settings.deleteService')}</button><p>{t('settings.deleteServiceNote')}</p>{confirmDeactivate && <div><Button type="button" variant="secondary" onClick={() => setConfirmDeactivate(false)}>{t('settings.cancel')}</Button><Button type="button" variant="destructive" loading={loading} onClick={() => void deactivateService(form.id!)}>{t('settings.confirmDeleteService')}</Button></div>}</section>}
      <footer className={`mova-service-form__actions${embedded && !embedded.onCancel ? ' is-single' : ''}`}>
        {(validationKey || locationSaveError || locationAssignmentError || error) && <p className="mova-field__error mova-service-form__feedback" role="alert">{t(validationKey ?? (locationSaveError ? 'settings.locationSaveError' : locationAssignmentError ? 'settings.locationAssignmentRequired' : 'settings.serviceSaveFailed'))}</p>}
        {(!embedded || embedded.onCancel) && <Button disabled={loading} type="button" variant="secondary" onClick={() => embedded ? embedded.onCancel?.() : returnTo ? navigate(returnTo) : setForm(null)}>{t('settings.cancel')}</Button>}<Button type="submit" loading={loading}>{t('settings.saveService')}</Button></footer>
    </form></Card>;
  const Root = embedded ? 'div' : 'main';
  if (identityLoading) return <Root className="mova-page"><p role="status">{t('settings.loading')}</p></Root>;
  if (!client || !businessId) return <Root className="mova-page"><ErrorState title={t('settings.identityError')} retryLabel={t('settings.retry')} onRetry={() => void load()} /></Root>;
  if (!ready) return <Root className="mova-page"><p role="status">{t('settings.loading')}</p></Root>;
  if (embedded) return <Root className="mova-services-page mova-services-page--embedded is-editing">{form && serviceForm(form)}</Root>;
  return <main className={`mova-page mova-settings-page mova-services-page${form ? ' is-editing' : ''}`}>
    <ScreenHeader {...(form ? {} : { title: t('navigation.settings') })} onBack={()=>form ? returnTo ? navigate(returnTo) : setForm(null) : navigate(returnTo || operatorUrl(businessId,'settings'))}
      {...(form ? { trailing: <Button type="button" variant="secondary" onClick={()=>navigate(operatorUrl(businessId,'settings/profile/preview'))}>{t('settings.preview')}</Button> } : {})}/>
    <p className="mova-services-page__description">{t('settings.serviceSubtitle')}</p>
    {!form && <header className="mova-services-page__header"><h1>{t('settings.services')}</h1><Button leadingIcon="plus" onClick={startNewService}>{t('settings.addAction')}</Button></header>}
    {error && !form && <ErrorState title={t('settings.saveError')} retryLabel={t('settings.retry')} onRetry={() => void load()} />}
    {services.length === 0 && !form && <EmptyState title={t('settings.noServices')} detail={t('settings.noServicesDetail')} />}
    {!form && <ul className="mova-service-list">{services.map((service) => {
      const serviceOverrides=overrides.filter((entry)=>entry.service_id===service.id);
      const customOverrides=serviceOverrides.filter((entry)=>entry.price_minor_override!==null||entry.duration_minutes_override!==null);
      const overrideLocationNames=customOverrides.map((entry)=>locations.find((location)=>location.id===entry.location_id)?.name).filter((value):value is string=>Boolean(value));
      return <li key={service.id}>
      <div className="mova-service-list__top"><span><strong>{service.name}</strong><small>{service.description || service.category}</small></span><strong>{formatMoney(service.base_price_minor)}</strong></div>
      <span>{service.duration_minutes} {t('settings.minutes')} · {service.buffer_minutes} {t('settings.bufferShort')}</span>
      <div className="mova-service-list__deposit"><span>{t('settings.depositLabel')}</span><strong>{service.deposit_type === 'none' ? t('settings.noDeposit') : service.deposit_type === 'fixed' ? formatMoney(service.deposit_value) : `${service.deposit_value / 100}%`}</strong></div>
      {locations.length>0&&<div className="mova-service-list__pricing"><strong>{t('settings.locationPricing')}</strong><span>{service.location_assignment_mode==='all'?t('settings.baseAtLocations',{count:locations.length}):`${serviceOverrides.length} ${t('settings.locationsAssigned')}${overrideLocationNames.length?` · ${overrideLocationNames.join(', ')} ${t('settings.overridesApplied')}`:''}`}</span></div>}
      <div className="mova-service-list__footer"><span>{t('settings.bookingPage')}</span><strong>{t(`settings.status.${service.status}`)}</strong></div>
      <div className="mova-photo-actions"><Button variant="secondary" onClick={() => edit(service)}>{t('settings.edit')}</Button><Button variant="ghost" onClick={() => void setStatus(service)}>{service.status === 'active' ? t('settings.deactivate') : t('settings.activate')}</Button></div>
    </li>;})}</ul>}
    {form ? serviceForm(form) : services.length===0 ? <Button onClick={startNewService}>{t('settings.addService')}</Button> : null}
  </main>;
}

function parseMoney(value: string, currency = false): number | null {
  const input = currency ? value.trim().replace(/^\$\s*/, '') : value.trim();
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input);
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number(`${match[2] ?? ''}00`.slice(0, 2));
  return Number.isSafeInteger(amount) && amount <= 2_147_483_647 ? amount : null;
}
function formatMoney(amount: number) { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(amount / 100); }
function formatMoneyInput(amount: number) { return (amount / 100).toFixed(2); }
