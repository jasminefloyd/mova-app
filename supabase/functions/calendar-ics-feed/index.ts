import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { serviceClient } from '../_shared/booking.ts';
import { sha256Hex } from '../_shared/provider-crypto.ts';
import { accountAvailable } from '../_shared/account-closure.ts';
import { calendarEventDetails, calendarEventSequence } from '../_shared/calendar-event-details.ts';
import { loadCalendarAppointments } from '../_shared/calendar-appointments.ts';
import { buildIcsFeed } from '../_shared/ics.ts';

const response=(body:string,status=200)=>new Response(body,{status,headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename="mova-calendar.ics"','X-Content-Type-Options':'nosniff'}});
Deno.serve(withSystemRequestLogging('calendar-ics-feed', async(request)=>{
  if(request.method!=='GET')return new Response('Method not allowed',{status:405});
  const token=new URL(request.url).pathname.split('/').filter(Boolean).at(-1)??'';
  if(!/^[A-Za-z0-9_-]{40,}$/.test(token))return new Response('Not found',{status:404});
  const db=serviceClient();const hash=await sha256Hex(token);const {data:feed}=await db.from('mova_calendar_feed_tokens').select('id,artist_business_id').eq('token_hash',hash).is('revoked_at',null).maybeSingle();
  if(!feed||!await accountAvailable(db,feed.artist_business_id))return new Response('Not found',{status:404});
  await db.from('mova_calendar_feed_tokens').update({last_used_at:new Date().toISOString()}).eq('id',feed.id);
  const {data:settings,error:settingsError}=await db.from('mova_calendar_sync_settings').select('location_ids').eq('artist_business_id',feed.artist_business_id).maybeSingle();
  if(settingsError)return response('Calendar temporarily unavailable',503);
  const appointments=await loadCalendarAppointments(db,feed.artist_business_id,settings?.location_ids,null,1000).catch(()=>null);
  if(!appointments)return response('Calendar temporarily unavailable',503);
  const {data:mappings}=await db.from('mova_external_calendar_events').select('appointment_id,event_sequence').eq('artist_business_id',feed.artist_business_id);
  const sequence=new Map((mappings??[]).map((item:{appointment_id:string;event_sequence:number})=>[item.appointment_id,item.event_sequence]));
  const operatorBase=Deno.env.get('OPERATOR_BASE_URL')??'https://mova-beauty.co';
  const now=new Date().toISOString();
  const events=appointments.map(appointment=>({
    ...calendarEventDetails(appointment,operatorBase),
    id:appointment.id,startsAt:appointment.starts_at,endsAt:appointment.ends_at,updatedAt:appointment.updated_at,status:appointment.status,
    sequence:calendarEventSequence(appointment.updated_at, sequence.get(appointment.id)),
  }));
  return response(buildIcsFeed(events,now));
}));
