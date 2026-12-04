import { publicEnv } from '../../lib/env';
export type ProfileEvent='page_view'|'qr_scan'|'booking_started'|'booking_completed';
const visitLife = 30 * 60 * 1000;
type ProfileVisit = { id: string; viewedAt: number; recorded?: Promise<boolean> };
const visits = new Map<string, ProfileVisit>();
const storageKey = (handle: string) => `mova_profile_visit_${handle}`;
const allowAttribution = () => !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;

export function profileSource(){
 if(typeof window==='undefined')return'direct';
 const source=new URLSearchParams(window.location.search).get('utm_source')?.toLowerCase();
 const referrer=(document.referrer||'').toLowerCase();
 if(source==='instagram'||referrer.includes('instagram.com'))return'instagram';
 if(source==='google'||referrer.includes('google.'))return'google';
 if(source==='qr')return'qr';
 return referrer?'other':'direct';
}

export function trackProfileEvent(handle:string,event:ProfileEvent,eventKey=crypto.randomUUID()){
 if(!/^[a-z0-9-]{2,40}$/.test(handle)||!publicEnv.VITE_SUPABASE_URL||!publicEnv.VITE_SUPABASE_ANON_KEY)return;
 const source=event==='qr_scan'?'qr':profileSource();
 const attributionReady = event === 'page_view' && allowAttribution();
 const recorded = fetch(`${publicEnv.VITE_SUPABASE_URL}/functions/v1/reports-track`,{
   method:'POST',headers:{'Content-Type':'application/json',apikey:publicEnv.VITE_SUPABASE_ANON_KEY},
   body:JSON.stringify({handle,event,source,event_key:eventKey,attribution_ready:attributionReady}),keepalive:true,
 }).then(response => response.ok).catch(() => false);
 if (attributionReady) {
   const viewedAt = Date.now();
   visits.set(handle, { id: eventKey, viewedAt, recorded });
   try { sessionStorage.setItem(storageKey(handle), JSON.stringify({ id: eventKey, viewedAt })); } catch { /* Use memory. */ }
 }
}

export async function profileVisitForBooking(handle: string): Promise<string | undefined> {
 if (!allowAttribution()) return;
 let visit = visits.get(handle);
 if (!visit) {
   try { visit = JSON.parse(sessionStorage.getItem(storageKey(handle)) ?? 'null') as ProfileVisit | undefined; }
   catch { return; }
 }
 if (!visit || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(visit.id)
   || !(Date.now() - visit.viewedAt >= 0 && Date.now() - visit.viewedAt <= visitLife)) return;
 if (visit.recorded) {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
     const ready = await Promise.race([visit.recorded, new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 500); })]);
     if (!ready) return;
   } finally { clearTimeout(timer); }
 }
 return visit.id;
}
