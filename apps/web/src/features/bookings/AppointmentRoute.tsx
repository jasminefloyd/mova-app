import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, DefinitionList, ErrorState, HonestyBanner, Icon, IconButton, ScreenHeader, Sheet, StatusChip, TimeSlot } from '../../components';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { operatorUrl } from '../../app/operator-url';
import { OfflineBanner, OfflineFieldset } from '../../pwa/OfflineBanner';
import { useOnlineStatus } from '../../pwa/useOnlineStatus';
import { displayId, displayIdLabel, parseDisplayId } from '../../lib/display-ids';
import { textsEnabled } from '../../lib/env';
import { invokeGoogle, type CalendarStatus } from '../google/googleApi';
import { locationColorIndex } from '../locations/location-colors';

type Booking = { id:string; appointment_number:number; client_id:string|null; status:string; starts_at:string; ends_at:string; service_id:string; service_name_snapshot:string; client_name:string; client_locale?:'en-US'|'es-US'; request_expires_at?:string|null; alternate_starts_at?:string|null; artist_suggested_starts_at?:string|null; client_note?:string|null; portfolio_item_id?:string|null; deposit_due_minor:number; service_price_minor:number; balance_due_minor:number; location_id:string; booking_mode?:string; payment_collector?:string; reschedule_requested_starts_at:string|null; reschedule_requested_ends_at:string|null };
type Note = {id:string;body:string;category:string};
type BeforeNotes = {notes:Note[];for_next_time:string[]};
type Slot = {starts_at:string;local_date:string};
type NextAppointment = {client_name:string;service_name_snapshot:string;starts_at:string;time_zone:string;location_name:string};
type RefundablePayment={id:string;checkout_kind?:string|null;method:string;collector:string;status:string;amount_minor:number;provider:string|null;provider_payment_id:string|null;created_at:string};
type RefundRecord={id:string;payment_id:string;amount_minor:number;status:'pending'|'succeeded'|'failed';provider_refund_id:string|null;created_at:string};

export function AppointmentRoute(){
  const {appointmentId=''}=useParams(); const appointmentNumber=parseDisplayId('AID',appointmentId); const navigate=useNavigate(); const {t,i18n}=useTranslation(); const {client,businessId,loading}=useArtistBusiness();
  const [booking,setBooking]=useState<Booking|null>(null); const [location,setLocation]=useState<{name:string;time_zone:string;booking_mode:string;payment_collector:string;display_color_index:number}|null>(null);const [portfolioLookAltText,setPortfolioLookAltText]=useState<string|null>(null);
  const [serviceNames,setServiceNames]=useState<string[]>([]); const [serviceIds,setServiceIds]=useState<string[]>([]);
  const [nextAppointment,setNextAppointment]=useState<NextAppointment|null>(null);const [nextAppointmentResolved,setNextAppointmentResolved]=useState(false);const [lateUnavailable,setLateUnavailable]=useState(false);
  const [moreOpen,setMoreOpen]=useState(false); const {online}=useOnlineStatus();
  const [clientNumber,setClientNumber]=useState<number|null>(null);
  const [payments,setPayments]=useState<RefundablePayment[]>([]);const [refunds,setRefunds]=useState<RefundRecord[]>([]);const [refundHistoryError,setRefundHistoryError]=useState(false);const [refundPaymentId,setRefundPaymentId]=useState('');const [refundAmount,setRefundAmount]=useState('');const [refundStep,setRefundStep]=useState<'review'|'confirm'|null>(null);const [refundBusy,setRefundBusy]=useState(false);const [refundResult,setRefundResult]=useState<'succeeded'|'pending'|null>(null);const [refundResultAmount,setRefundResultAmount]=useState(0);const [refundError,setRefundError]=useState(false);
  const [before,setBefore]=useState<BeforeNotes>({notes:[],for_next_time:[]}); const [notesState,setNotesState]=useState<'loading'|'ready'|'error'>('loading');
  const [busy,setBusy]=useState(false); const [error,setError]=useState(false); const [confirmCancel,setConfirmCancel]=useState(false); const [confirmDecline,setConfirmDecline]=useState(false); const [confirmNoShow,setConfirmNoShow]=useState(false); const [runningLateOpen,setRunningLateOpen]=useState(false); const [lateMinutes,setLateMinutes]=useState(5); const [offerNewTime,setOfferNewTime]=useState(false); const [lateQueued,setLateQueued]=useState(false);
  const [suggestionMode,setSuggestionMode]=useState<'suggest'|'reschedule'|null>(null);
  const [suggestionSlots,setSuggestionSlots]=useState<Slot[]>([]);
  const [suggestionDate,setSuggestionDate]=useState('');
  const [selectedSuggestion,setSelectedSuggestion]=useState<Slot|null>(null);
  const [suggestionError,setSuggestionError]=useState<'load'|'send'|null>(null);
  const load=useCallback(async()=>{if(!client||!businessId)return;setRefundHistoryError(false);const number=appointmentNumber;if(!number){setError(true);return;}const {data,error:queryError}=await client.from('mova_appointments').select('*').eq('appointment_number',number).eq('artist_business_id',businessId).maybeSingle();if(queryError||!data){setError(true);return;}setBooking(data as Booking);const [locationResult,lookResult,servicesResult,paymentResult]=await Promise.all([client.from('mova_locations').select('name,time_zone,booking_mode,payment_collector,display_color_index').eq('id',data.location_id).maybeSingle(),data.portfolio_item_id?client.from('mova_portfolio_items').select('alt_text').eq('id',data.portfolio_item_id).eq('artist_business_id',businessId).maybeSingle():Promise.resolve({data:null,error:null}),client.from('mova_appointment_services').select('service_id,position,service_name_snapshot').eq('appointment_id',data.id).eq('artist_business_id',businessId).order('position'),client.from('mova_payments').select('id,method,collector,status,amount_minor,provider,provider_payment_id,created_at,checkout_kind').eq('appointment_id',data.id).eq('artist_business_id',businessId).order('created_at',{ascending:false})]);if(locationResult.error||lookResult.error||servicesResult.error||paymentResult.error){setError(true);return;}setLocation(locationResult.data);setPortfolioLookAltText(lookResult.data?.alt_text?.trim()||null);setServiceNames(servicesResult.data?.map(item=>item.service_name_snapshot)??[data.service_name_snapshot]);setServiceIds(servicesResult.data?.map(item=>item.service_id)??[data.service_id]);const loadedPayments=(paymentResult.data??[]) as RefundablePayment[];setPayments(loadedPayments);if(loadedPayments.length){const {data:refundRows,error:refundRowsError}=await client.from('mova_payment_refunds').select('id,payment_id,amount_minor,status,provider_refund_id,created_at').eq('artist_business_id',businessId).in('payment_id',loadedPayments.map(item=>item.id)).order('created_at',{ascending:false});if(refundRowsError){setRefundHistoryError(true);setRefunds([]);}else setRefunds((refundRows??[]) as RefundRecord[]);}else setRefunds([]);
    setNextAppointment(null);setNextAppointmentResolved(false);
    if(data.status==='confirmed'){
      const {data:next}=await client.from('mova_appointments').select('client_name,service_name_snapshot,starts_at,location_id').eq('artist_business_id',businessId).eq('status','confirmed').gt('starts_at',data.starts_at).order('starts_at',{ascending:true}).limit(1).maybeSingle();
      if(next){const {data:nextLocation}=await client.from('mova_locations').select('name,time_zone').eq('id',next.location_id).maybeSingle();if(nextLocation?.time_zone){const today=new Intl.DateTimeFormat('en-CA',{timeZone:nextLocation.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const nextDay=new Intl.DateTimeFormat('en-CA',{timeZone:nextLocation.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(next.starts_at));if(today===nextDay)setNextAppointment({...next,time_zone:nextLocation.time_zone,location_name:nextLocation.name??''});}}
    }
    setNextAppointmentResolved(true);
    if(!data.client_id){setClientNumber(null);setBefore({notes:[],for_next_time:[]});setNotesState('ready');return;}setClientNumber(null);try{const {data:{session}}=await client.auth.getSession();const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/client-crud`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token??''}`,'x-mova-artist-business-id':businessId},body:JSON.stringify({action:'appointment_client_number',appointment_number:number})});if(response.ok){const result=await response.json();setClientNumber(result.data?.client_number??null);}}catch{/* Appointment detail remains available if the optional client link cannot load. */}setNotesState('loading');try{const {data:{session}}=await client.auth.getSession();const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/before-you-start`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token}`,'x-mova-artist-business-id':businessId},body:JSON.stringify({appointment_id:data.id})});if(!response.ok)throw new Error();const result=await response.json();setBefore(result.data??{notes:[],for_next_time:[]});setNotesState('ready');}catch{setNotesState('error');}},[client,businessId,appointmentId,appointmentNumber]);
  useEffect(()=>{void load();},[load]);
  // Board 09: "On your Google Calendar · title only" when this appointment's location syncs to Google.
  const [onGoogle,setOnGoogle]=useState(false);
  useEffect(()=>{if(!client||!businessId||!booking?.location_id)return;let active=true;void invokeGoogle<CalendarStatus>(client,businessId,'calendar-google-connect',{action:'status'}).then(status=>{if(active)setOnGoogle(status.google?.status==='active'&&Boolean(status.google.calendar_enabled)&&status.settings.location_ids.includes(booking.location_id));}).catch(()=>undefined);return()=>{active=false;};},[client,businessId,booking?.location_id]);
  const action=async(to_status:string)=>{if(!client||!businessId||!booking)return;setBusy(true);setError(false);const {data:{session}}=await client.auth.getSession();try{const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/booking-transition`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token}`,'x-mova-artist-business-id':businessId,'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({appointment_id:booking.id,to_status})});if(!response.ok)throw new Error();await load();}catch{setError(true);}finally{setBusy(false);}};
  const rescheduleReview=async(reschedule_action:'accept'|'decline')=>{if(!client||!businessId||!booking)return;setBusy(true);setError(false);const {data:{session}}=await client.auth.getSession();try{const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/booking-transition`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token}`,'x-mova-artist-business-id':businessId,'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({appointment_id:booking.id,reschedule_action})});if(!response.ok)throw new Error();await load();}catch{setError(true);}finally{setBusy(false);}};
  const loadSuggestionSlots=async(mode:'suggest'|'reschedule'='suggest')=>{
    if(!booking||!location)return;
    setSuggestionSlots([]);
    setSelectedSuggestion(null);
    setSuggestionError(null);
    setSuggestionMode(mode);
    setBusy(true);
    try {
      const fromDate=new Intl.DateTimeFormat('en-CA',{timeZone:location.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/availability-search`,{
        method:'POST',headers:{'Content-Type':'application/json',apikey:import.meta.env.VITE_SUPABASE_ANON_KEY??''},
        body:JSON.stringify({location_id:booking.location_id,service_ids:serviceIds.length?serviceIds:[booking.service_id],from_date:fromDate,days:60}),
      });
      const result=await response.json() as {data?:{groups:Array<{location_id:string;slots:Slot[]}>}};
      if(!response.ok||!Array.isArray(result.data?.groups))throw new Error();
      const slots=result.data.groups.find(group=>group.location_id===booking.location_id)?.slots??[];
      setSuggestionSlots(slots);
      setSuggestionDate(slots[0]?.local_date??'');
    } catch {
      setSuggestionError('load');
    } finally {
      setBusy(false);
    }
  };
  const sendSuggestion=async()=>{
    if(!client||!businessId||!booking||!selectedSuggestion||!suggestionMode)return;
    setBusy(true);
    setSuggestionError(null);
    try {
      const {data:{session}}=await client.auth.getSession();
      const payload=suggestionMode==='reschedule'
        ? {appointment_id:booking.id,artist_reschedule_starts_at:selectedSuggestion.starts_at}
        : {appointment_id:booking.id,suggested_starts_at:selectedSuggestion.starts_at};
      const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/booking-transition`,{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token}`,'x-mova-artist-business-id':businessId,'Idempotency-Key':crypto.randomUUID()},
        body:JSON.stringify(payload),
      });
      if(!response.ok)throw new Error();
      setSuggestionMode(null);
      setSelectedSuggestion(null);
      await load();
    } catch {
      setSuggestionError('send');
    } finally {
      setBusy(false);
    }
  };
  const runningLate=async()=>{if(!client||!businessId||!booking)return;if(!nextAppointment){setLateUnavailable(true);return;}setBusy(true);setError(false);setLateUnavailable(false);const {data:{session}}=await client.auth.getSession();try{const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/running-late-send`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token}`,'x-mova-artist-business-id':businessId,'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({appointment_id:booking.id,minutes:lateMinutes,offer_new_time:offerNewTime})});if(!response.ok){const result=await response.json().catch(()=>null);if(['NEXT_APPOINTMENT_NOT_FOUND','NEXT_APPOINTMENT_NOT_TODAY'].includes(result?.data?.code)){setLateUnavailable(true);return;}throw new Error();}setLateQueued(true);setRunningLateOpen(false);}catch{setError(true);}finally{setBusy(false);}};
  const refundable=(payment:RefundablePayment)=>payment.provider==='stripe'&&payment.collector==='mova_processed'&&Boolean(payment.provider_payment_id)&&['succeeded','partially_refunded'].includes(payment.status);
  const refundedFor=(paymentId:string)=>refunds.filter(row=>row.payment_id===paymentId&&['pending','succeeded'].includes(row.status)).reduce((sum,row)=>sum+Number(row.amount_minor),0);
  const selectedPayment=payments.find(payment=>payment.id===refundPaymentId);const refundMinor=/^\d+(\.\d{1,2})?$/.test(refundAmount)?Math.round(Number(refundAmount)*100):0;const remainingRefund=selectedPayment?Math.max(0,selectedPayment.amount_minor-refundedFor(selectedPayment.id)):0;
  const submitRefund = async () => {
    if (!client || !businessId || !selectedPayment || refundMinor < 1 || refundMinor > remainingRefund) return;
    setRefundBusy(true);
    setRefundError(false);
    try {
      const { data: { session } } = await client.auth.getSession();
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/refund-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token ?? ''}`,
          'x-mova-artist-business-id': businessId,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ payment_id: selectedPayment.id, amount_minor: refundMinor }),
      });
      const payload = await response.json();
      const status = payload.data?.status;
      if (!response.ok || (status !== 'succeeded' && status !== 'pending')) throw new Error(payload.error?.code ?? 'REFUND_FAILED');
      setRefundResult(status);
      setRefundResultAmount(refundMinor);
      setRefundStep(null);
      setRefundAmount('');
      await load();
    } catch {
      setRefundError(true);
      await load();
    } finally {
      setRefundBusy(false);
    }
  };
  const fmt=(date:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(i18n.language,{...options,timeZone:location?.time_zone}).format(new Date(date));
  if(loading)return <main className="mova-page" aria-busy="true"><p role="status">{t('booking.loading')}</p></main>;
  if(error&&!booking||!booking)return <main className="mova-page"><ErrorState title={t('booking.manageError')} retryLabel={t('booking.retry')} onRetry={()=>{setError(false);void load();}}/></main>;
  const instant=location?.booking_mode==='instant'; const currency=(minor:number)=>new Intl.NumberFormat(i18n.language,{style:'currency',currency:'USD'}).format(minor/100);
  const displayStatus=booking.status==='confirmed'?'confirmed':booking.status==='cancelled'?'cancelled':booking.status==='completed'?'filled':'pending';
  const zoneLabel=new Intl.DateTimeFormat(i18n.language,{timeZone:location?.time_zone,timeZoneName:'shortGeneric'}).formatToParts(new Date(booking.ends_at)).find(part=>part.type==='timeZoneName')?.value??'';
  const dateText=`${fmt(booking.starts_at,{weekday:'short',month:'short',day:'numeric'})} · ${fmt(booking.starts_at,{hour:'numeric',minute:'2-digit'})} – ${fmt(booking.ends_at,{hour:'numeric',minute:'2-digit'})} ${zoneLabel}`;
  const requestTime=(value:string)=>`${fmt(value,{weekday:'short',month:'short',day:'numeric'})} · ${fmt(value,{hour:'numeric',minute:'2-digit'})}`;
  const durationMinutes=Math.max(0,Math.round((Date.parse(booking.ends_at)-Date.parse(booking.starts_at))/60_000));
  const requestDuration=durationMinutes>=60?t('booking.requestDurationHours',{hours:Math.floor(durationMinutes/60),minutes:durationMinutes%60}):t('booking.requestDurationMinutes',{minutes:durationMinutes});
  const expiryHours=booking.request_expires_at?Math.max(0,Math.ceil((Date.parse(booking.request_expires_at)-Date.now())/3_600_000)):null;
  const dateOptions=new Map<string,string>();
  for (const slot of suggestionSlots) {
    if (!dateOptions.has(slot.local_date)) dateOptions.set(slot.local_date,fmt(slot.starts_at,{weekday:'short',month:'short',day:'numeric'}));
  }
  const timePicker=<Sheet open={suggestionMode!==null}
    title={t(suggestionMode==='reschedule'?'appointmentDetail.reschedule':'booking.suggestTime')}
    closeLabel={t('settings.close')} onClose={()=>setSuggestionMode(null)}>
    {!online&&<p role="status">{t('offline.title')}</p>}
    <OfflineFieldset><div className="mova-booking-request__suggestions">
      {suggestionMode==='reschedule'&&<p>{t('appointmentDetail.rescheduleIntro')}</p>}
      {busy&&suggestionSlots.length===0 ? <p role="status" aria-busy="true">{t('booking.loading')}</p>
        : suggestionError==='load' ? <>
          <p role="alert">{t('booking.error')}</p>
          <Button variant="secondary" type="button" onClick={()=>void loadSuggestionSlots(suggestionMode??'suggest')}>{t('booking.retry')}</Button>
        </> : suggestionSlots.length===0 ? <p role="status">{t('booking.noSuggestedSlots')}</p> : <>
          <label>{t('booking.chooseDate')}
            <select value={suggestionDate} disabled={busy} onChange={event=>{setSuggestionDate(event.currentTarget.value);setSelectedSuggestion(null);setSuggestionError(null);}}>
              {[...dateOptions].map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <div className="mova-booking-request__times" role="group" aria-label={t('booking.chooseTime')}>
            {suggestionSlots.filter(slot=>slot.local_date===suggestionDate).map(slot=>
              <TimeSlot key={slot.starts_at} label={fmt(slot.starts_at,{hour:'numeric',minute:'2-digit',timeZoneName:'short'})}
                selected={selectedSuggestion?.starts_at===slot.starts_at} disabled={busy}
                onClick={()=>{setSelectedSuggestion(slot);setSuggestionError(null);}}/>)}
          </div>
          {suggestionError==='send'&&<p role="alert">{t('appointmentDetail.actionError')}</p>}
          <Button loading={busy} disabled={!selectedSuggestion} type="button" onClick={()=>void sendSuggestion()}>
            {t(suggestionMode==='reschedule'?'appointmentDetail.saveReschedule':'booking.sendSuggestion')}
          </Button>
        </>}
    </div></OfflineFieldset>
  </Sheet>;
  if(booking.status==='pending_artist')return <main className="mova-page mova-booking-request">
    <ScreenHeader title={t('booking.requestTitle')} backLabel={t('appointmentDetail.back')} onBack={()=>navigate(operatorUrl(businessId,''))}/>
    <div className="mova-booking-request__content"><OfflineBanner/><OfflineFieldset>
      <div className="mova-booking-request__hero"><StatusChip status="pending">{t(booking.artist_suggested_starts_at?'booking.waitingForClient':'booking.waitingOnYou')}{expiryHours===null?'':` · ${t(expiryHours===0?'booking.expiresSoon':'booking.expiresIn',{count:expiryHours})}`}</StatusChip><h1>{t('booking.requestHeadline',{name:booking.client_name,service:serviceNames.join(' + ')||booking.service_name_snapshot})}</h1></div>
      <HonestyBanner>{t('booking.requestHonesty',{name:booking.client_name,location:location?.name??'—'})}</HonestyBanner>
      <Card className="mova-booking-request__summary"><DefinitionList rows={[
        {label:t('booking.firstChoice'),value:requestTime(booking.starts_at)},
        ...(booking.artist_suggested_starts_at?[{label:t('booking.yourSuggestedTime'),value:requestTime(booking.artist_suggested_starts_at)}]:[]),
        ...(booking.alternate_starts_at?[{label:t('booking.alsoWorks'),value:requestTime(booking.alternate_starts_at)}]:[]),
        {label:t('booking.where'),value:<span className="mova-booking-request__where" data-location-color={locationColorIndex(location?.display_color_index)}><i aria-hidden="true"/>{location?.name??'—'} · {requestDuration}</span>},
        {label:t('booking.payment'),value:`${location?.payment_collector==='salon'?t('booking.salonCollects'):t('booking.stylistCollects')} · ${booking.deposit_due_minor>0?t('booking.depositAmount',{amount:currency(booking.deposit_due_minor)}):t('booking.noDepositShort')}`},
        {label:t('booking.languageLabel'),value:<span className="mova-booking-request__language"><Icon name="globe" size={16}/>{t(booking.client_locale==='es-US'?'onboarding.spanish':'onboarding.english')}</span>},
      ]}/></Card>
      {booking.client_note?.trim()&&<figure className="mova-booking-request__note"><figcaption>{t(booking.portfolio_item_id?'booking.clientNoteFromLook':'booking.clientNoteCaption',{name:booking.client_name,look:portfolioLookAltText||t('booking.portfolioLook')})}</figcaption><blockquote lang={booking.client_locale==='es-US'?'es':'en'}>“{booking.client_note}”</blockquote></figure>}
      <p className="mova-booking-request__locale-note">{t('booking.updatesLocale',{name:booking.client_name,language:t(booking.client_locale==='es-US'?'onboarding.spanish':'onboarding.english')})}</p>
      {error&&<p className="mova-booking-request__error" role="alert">{t('appointmentDetail.actionError')}</p>}
    </OfflineFieldset></div>
    <footer className="mova-booking-request__actions"><OfflineFieldset><Button loading={busy} type="button" onClick={()=>void action('confirmed')}>{t('booking.acceptAt',{time:fmt(booking.starts_at,{hour:'numeric',minute:'2-digit'})})}</Button><div><Button variant="secondary" loading={busy} disabled={!location} type="button" onClick={()=>void loadSuggestionSlots()}>{t('booking.suggestTime')}</Button><Button className="mova-booking-request__decline" variant="secondary" loading={busy} type="button" onClick={()=>setConfirmDecline(true)}>{t('booking.declineShort')}</Button></div></OfflineFieldset></footer>
    {timePicker}
    <Sheet open={confirmDecline} title={t('booking.declineConfirmTitle')} closeLabel={t('booking.keepRequest')} onClose={()=>setConfirmDecline(false)}><p>{t('booking.declineConfirmBody')}</p><div className="mova-actions"><Button variant="secondary" type="button" onClick={()=>setConfirmDecline(false)}>{t('booking.keepRequest')}</Button><Button variant="destructive" loading={busy} type="button" onClick={()=>{setConfirmDecline(false);void action('declined');}}>{t('booking.confirmDecline')}</Button></div></Sheet>
  </main>;
  const confirmed = booking.status === 'confirmed';
  const completedWithBalance = booking.status === 'completed' && booking.balance_due_minor > 0;
  const openPayment = () => navigate(operatorUrl(businessId, `appointments/${appointmentId}/pay`));
  const depositPaid = payments
    .filter(payment => payment.checkout_kind === 'deposit' && ['succeeded', 'partially_refunded'].includes(payment.status))
    .reduce((sum, payment) => sum + payment.amount_minor, 0);
  return <main className="mova-page mova-appointment-detail">
    <ScreenHeader title={t('appointmentDetail.title')} backLabel={t('appointmentDetail.back')} onBack={()=>navigate(operatorUrl(businessId,''))} trailing={<IconButton label={t('appointmentDetail.more')} icon="more" aria-haspopup="dialog" disabled={!confirmed||busy||!online} onClick={()=>setMoreOpen(true)}/>}/>
    <div className="mova-appointment-detail__content"><OfflineBanner/><OfflineFieldset>
      <div className="mova-appointment-detail__hero"><StatusChip status={displayStatus}>{t(`booking.status.${booking.status}`)}{instant&&booking.status==='confirmed'?` · ${t('appointmentDetail.bookedInstantly')}`:''}</StatusChip><h1>{serviceNames.join(' + ')||booking.service_name_snapshot}</h1><small>{displayIdLabel('AID',booking.appointment_number)}</small></div>
      <Card className="mova-appointment-detail__summary"><DefinitionList rows={[
        {label:t('appointmentDetail.when'),value:<span>{dateText}</span>},
        {label:t('appointmentDetail.where'),value:<span className="mova-appointment-detail__location" data-location-color={locationColorIndex(location?.display_color_index)}><i aria-hidden="true"/>{location?.name??'—'}</span>},
        {label:t('appointmentDetail.client'),value:booking.client_id&&clientNumber?<a className="mova-appointment-detail__client" href={operatorUrl(businessId,`clients/${displayId('CID',clientNumber)}`)}>{booking.client_name}<Icon name="chevron" size={16}/></a>:booking.client_name},
      ]}/>{onGoogle&&<p className="mova-appointment-detail__google"><Icon name="calendar" size={14}/>{t('appointmentDetail.onGoogle')}</p>}</Card>
      <Card className="mova-appointment-detail__payment"><div className="mova-appointment-detail__card-heading"><h2>{t('appointmentDetail.payment')}</h2><span>{location?.payment_collector==='salon'?t('appointmentDetail.salonCollects'):t('appointmentDetail.youCollect')}</span></div>
        <div className="mova-appointment-detail__money-row"><span>{t('appointmentDetail.serviceValue')}</span><strong>{currency(booking.service_price_minor??booking.balance_due_minor+booking.deposit_due_minor)}</strong></div>
        <div className="mova-appointment-detail__money-row"><span>{booking.deposit_due_minor>0?t('appointmentDetail.depositDue'):depositPaid>0?t('booking.depositPaid'):t('appointmentDetail.noDeposit')}</span><strong>{currency(booking.deposit_due_minor || depositPaid)}</strong></div>
        <div className="mova-appointment-detail__divider"/><div className="mova-appointment-detail__balance"><strong>{t(booking.status === 'completed' ? 'appointmentDetail.outstandingBalance' : 'appointmentDetail.balanceDue')}</strong><strong>{currency(booking.balance_due_minor)}</strong></div>
      </Card>
      {booking.client_id&&<Card tone="warm" className="mova-appointment-detail__notes"><h2>{t('clients.beforeYouStart')}</h2>{notesState==='loading'?<p role="status">{t('appointmentDetail.notesLoading')}</p>:notesState==='error'?<div><p role="alert">{t('appointmentDetail.notesError')}</p><Button variant="secondary" type="button" onClick={()=>void load()}>{t('booking.retry')}</Button></div>:<><div className="mova-appointment-detail__note-copy">{before.notes.map(note=><p key={note.id}>{note.body}</p>)}{before.for_next_time.map((note,index)=><p key={`next-${index}`}>{note}</p>)}{before.notes.length===0&&before.for_next_time.length===0&&<p>{t('clients.noNotes')}</p>}</div><div className="mova-appointment-detail__note-links">{clientNumber&&<a href={operatorUrl(businessId,`clients/${displayId('CID',clientNumber)}`)}>{t('appointmentDetail.allNotes')}</a>}<a href={operatorUrl(businessId,`appointments/${displayId('AID',booking.appointment_number)}/notes`)}>{t('appointmentDetail.notesForToday')}</a></div></>}</Card>}
      {booking.reschedule_requested_starts_at&&<Card className="mova-appointment-detail__secondary"><h2>{t('booking.reschedule')}</h2><p>{fmt(booking.reschedule_requested_starts_at,{dateStyle:'full',timeStyle:'short'})}</p><div className="mova-actions"><Button loading={busy} type="button" onClick={()=>void rescheduleReview('accept')}>{t('booking.acceptReschedule')}</Button><Button variant="destructive" loading={busy} type="button" onClick={()=>void rescheduleReview('decline')}>{t('booking.declineReschedule')}</Button></div></Card>}
      {error&&<p className="mova-appointment-detail__error" role="alert">{t('appointmentDetail.actionError')}</p>}
      {refundHistoryError&&payments.some(refundable)&&<Card className="mova-appointment-detail__refund"><p role="alert">{t('money.refundHistoryError')}</p><Button variant="secondary" type="button" onClick={()=>void load()}>{t('money.retry')}</Button></Card>}
      {!refundHistoryError && (payments.some(refundable) || refunds.length > 0) && <Card className="mova-appointment-detail__refund">
        <h2>{t('money.refundTitle')}</h2>
        <p>{t('money.refundIntro')}</p>
        {payments.map(payment => {
          const history = refunds.filter(item => item.payment_id === payment.id);
          const canRefund = refundable(payment);
          if (!canRefund && history.length === 0) return null;
          const remaining = Math.max(0, payment.amount_minor - refundedFor(payment.id));
          return <div className="mova-appointment-detail__refund-row" key={payment.id}>
            <span>
              <strong>{currency(payment.amount_minor)}</strong>
              <small>{t(`money.methods.${payment.method}`)} · {t('money.refundToOriginal')}</small>
              {history.map(item => <small key={item.id}>{t(`money.refundStatus.${item.status}`, { amount: currency(item.amount_minor) })}</small>)}
            </span>
            {canRefund && <Button variant="secondary" disabled={remaining <= 0} type="button" onClick={() => {
              setRefundPaymentId(payment.id);
              setRefundAmount((remaining / 100).toFixed(2));
              setRefundResult(null);
              setRefundError(false);
              setRefundStep('review');
            }}>{t('money.startRefund')}</Button>}
          </div>;
        })}
      </Card>}
      {refundResult && <p role="status">{t(`money.refundStatus.${refundResult}`, { amount: currency(refundResultAmount) })}</p>}
      {lateQueued&&<p role="status">{t('booking.runningLateQueued')}</p>}
    </OfflineFieldset></div>
    {timePicker}
    {(confirmed || completedWithBalance) && <footer className="mova-appointment-detail__actions"><OfflineFieldset>
      {confirmed ? <>
        <Button loading={busy} type="button" onClick={()=>void action('completed')}>{t('appointmentDetail.markComplete')}</Button>
        <div className="mova-appointment-detail__secondary-actions">
          <Button variant="secondary" leadingIcon="card" type="button" disabled={busy} onClick={openPayment}>{t('appointmentDetail.recordPay')}</Button>
          <Button variant="secondary" leadingIcon="calendar" type="button" loading={busy} disabled={!location} onClick={()=>void loadSuggestionSlots('reschedule')}>{t('appointmentDetail.reschedule')}</Button>
        </div>
      </> : <Button type="button" onClick={openPayment}>{t('appointmentDetail.recordPay')}</Button>}
    </OfflineFieldset></footer>}
    <Sheet open={moreOpen} title={t('appointmentDetail.moreTitle')} closeLabel={t('settings.close')} onClose={()=>setMoreOpen(false)}>
      <OfflineFieldset><div className="mova-appointment-detail__more">
        {textsEnabled&&confirmed&&Date.parse(booking.starts_at)>Date.now()&&<button type="button" onClick={()=>{setLateUnavailable(false);setMoreOpen(false);setRunningLateOpen(true);}}>
          <Icon name="clock" size={20}/><span><strong>{t('booking.runningLate')}</strong><small>{t('booking.runningLateIntro')}</small></span>
        </button>}
        <button type="button" onClick={()=>{setMoreOpen(false);setConfirmNoShow(true);}}>
          <Icon name="close" size={20}/><span><strong>{t('booking.noShow')}</strong><small>{t('appointmentDetail.noShowHint')}</small></span>
        </button>
        {confirmed&&<button className="mova-appointment-detail__cancel" type="button" onClick={()=>{setMoreOpen(false);setConfirmCancel(true);}}>
          <strong>{t('appointmentDetail.cancel')}</strong>
        </button>}
      </div></OfflineFieldset>
    </Sheet>
    <Sheet open={confirmCancel} title={t('booking.cancelConfirmTitle')} closeLabel={t('booking.keepAppointment')} onClose={()=>setConfirmCancel(false)}><p>{t('booking.cancelConfirmBody')}</p><div className="mova-actions"><Button variant="secondary" type="button" onClick={()=>setConfirmCancel(false)}>{t('booking.keepAppointment')}</Button><Button variant="destructive" loading={busy} disabled={!online} type="button" onClick={()=>{setConfirmCancel(false);void action('cancelled');}}>{t('booking.confirmCancel')}</Button></div></Sheet>
    <Sheet open={confirmDecline} title={t('booking.declineConfirmTitle')} closeLabel={t('booking.keepRequest')} onClose={()=>setConfirmDecline(false)}><p>{t('booking.declineConfirmBody')}</p><div className="mova-actions"><Button variant="secondary" type="button" onClick={()=>setConfirmDecline(false)}>{t('booking.keepRequest')}</Button><Button variant="destructive" loading={busy} type="button" onClick={()=>{setConfirmDecline(false);void action('declined');}}>{t('booking.confirmDecline')}</Button></div></Sheet>
    <Sheet open={confirmNoShow} title={t('booking.noShowConfirmTitle')} closeLabel={t('booking.keepAppointment')} onClose={()=>setConfirmNoShow(false)}><p>{t('booking.noShowConfirmBody')}</p><div className="mova-actions"><Button variant="secondary" type="button" onClick={()=>setConfirmNoShow(false)}>{t('booking.keepAppointment')}</Button><Button variant="destructive" loading={busy} type="button" onClick={()=>{setConfirmNoShow(false);void action('no_show');}}>{t('booking.confirmNoShow')}</Button></div></Sheet>
    <Sheet open={refundStep==='review'} title={t('money.refundReviewTitle')} closeLabel={t('booking.cancel')} onClose={()=>setRefundStep(null)}>{selectedPayment&&<div className="mova-refund-review"><p>{t('money.refundOriginalAmount',{amount:currency(selectedPayment.amount_minor)})}</p><p>{t('money.refundRemaining',{amount:currency(remainingRefund)})}</p><div className="mova-chip-list"><button type="button" className={`mova-chip${refundMinor===remainingRefund?' is-selected':''}`} aria-pressed={refundMinor===remainingRefund} onClick={()=>setRefundAmount((remainingRefund/100).toFixed(2))}>{t('money.refundFull')}</button><button type="button" className={`mova-chip${refundMinor>0&&refundMinor<remainingRefund?' is-selected':''}`} aria-pressed={refundMinor>0&&refundMinor<remainingRefund} onClick={()=>setRefundAmount('')}>{t('money.refundPartial')}</button></div><label>{t('money.refundAmount')}<input inputMode="decimal" value={refundAmount} onChange={event=>setRefundAmount(event.currentTarget.value)} aria-label={t('money.refundAmount')}/></label><p>{t('money.refundDestination')}</p><p>{t('money.refundPolicyNote')}</p>{refundError&&<p role="alert">{t('money.refundError')}</p>}<Button type="button" disabled={refundMinor<1||refundMinor>remainingRefund} onClick={()=>setRefundStep('confirm')}>{t('money.continueRefund')}</Button></div>}</Sheet>
    <Sheet open={refundStep==='confirm'} title={t('money.refundConfirmTitle')} closeLabel={t('booking.cancel')} onClose={()=>setRefundStep(null)}>{selectedPayment&&<div className="mova-refund-review"><p>{t('money.refundConfirmBody',{amount:currency(refundMinor)})}</p><p>{t('money.refundDestination')}</p>{refundError && <p role="alert">{t('money.refundError')}</p>}<div className="mova-actions"><Button variant="secondary" type="button" onClick={()=>setRefundStep('review')}>{t('money.backToReview')}</Button><Button variant="destructive" loading={refundBusy} type="button" onClick={()=>void submitRefund()}>{t('money.confirmRefund')}</Button></div></div>}</Sheet>
    <Sheet open={runningLateOpen} title={t('booking.runningLate')} closeLabel={t('settings.close')} onClose={()=>setRunningLateOpen(false)}><p>{t('booking.runningLateSelectDelay')}</p>{nextAppointment&&<Card tone="warm"><strong>{t('booking.runningLateNextClient',{name:nextAppointment.client_name})}</strong><p>{nextAppointment.service_name_snapshot} · {new Intl.DateTimeFormat(i18n.language,{timeZone:nextAppointment.time_zone,hour:'numeric',minute:'2-digit'}).format(new Date(nextAppointment.starts_at))} · {nextAppointment.location_name}</p></Card>}{!nextAppointment&&<Card tone="warm"><p role="status">{nextAppointmentResolved||lateUnavailable?t('booking.runningLateNoNext'):t('booking.loading')}</p></Card>}<div className="mova-chip-list">{[5,10,15,20].map((minute)=><button key={minute} className="mova-chip" type="button" aria-pressed={lateMinutes===minute} onClick={()=>setLateMinutes(minute)}>{minute===20?'20+':minute} {t('booking.minutes')}</button>)}</div><label className="mova-checkbox"><input type="checkbox" checked={offerNewTime} onChange={event=>setOfferNewTime(event.target.checked)}/><span/>{t('booking.offerNewTime')}</label><Card tone="warm"><strong>{t('booking.runningLatePreview',{minutes:lateMinutes===20?'20+':lateMinutes})}</strong><p>{offerNewTime?t('booking.runningLateOfferPreview'):t('booking.runningLateKeepPreview')}</p></Card><Button loading={busy} disabled={!nextAppointmentResolved||!nextAppointment} type="button" onClick={()=>void runningLate()}>{t('booking.runningLateConfirm')}</Button></Sheet>
  </main>;
}
export default AppointmentRoute;
