import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
const {chromium}=createRequire(process.cwd()+'/package.json')('@playwright/test');
const env=process.env, api=env.SUPABASE_URL, web=env.PUBLIC_BASE_URL, fresh='http://127.0.0.1:55424';
assert.equal(api,'http://127.0.0.1:55421');
assert.equal(web,'http://localhost:4177');
const business='a1520000-0000-4000-8000-000000000101';
const studio='a1520000-0000-4000-8000-000000000201';
const salon='a1520000-0000-4000-8000-000000000202';
const unique=Date.now().toString(36);
const evidence=[];
const record=async(test,result,detail)=>{evidence.push({test,result,detail}); console.log(test,result,detail); await writeFile(env.QA_EVIDENCE+'/ordinary-tenant.json',JSON.stringify(evidence,null,2)+'\n');};
async function step(test,action){try{await record(test,'PASS',await action());}catch(error){await record(test,'FAIL',error.message.split('\n').filter(line=>line.includes('waiting for')||line.startsWith('locator.')||line.startsWith('Assertion')).slice(0,2).join(' ')||error.message.split('\n')[0]);process.exitCode=1;}}
async function request(origin,path,opts) {const res=await fetch(origin+path,opts);return [res,await res.json().catch(()=>null)];}
async function db(table){const [r,data]=await request(api,'/rest/v1/'+table,{headers:{Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY}});assert(r.ok,'DB '+table.split('?')[0]+': '+r.status);return data;}
async function fn(name,data,auth=false,origin=fresh) {
  const [r,x]=await request(origin,'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+(auth?env.QA_AUTH_TOKEN:env.SUPABASE_ANON_KEY),'Content-Type':'application/json','x-mova-artist-business-id':business},body:JSON.stringify(data)});
  return {status:r.status,data:x?.data};
}
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
await context.route('**/*',r=>[api,web].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
await context.addInitScript(({token})=>{
 const user={id:'e2500000-0000-4000-8000-000000000099',role:'authenticated',aud:'authenticated',email:'qa@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
 localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:token,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'local-fixture',user}));
},{token:env.QA_AUTH_TOKEN});
const page=await context.newPage();
page.setDefaultTimeout(10000);
const button=(name)=>page.getByRole('button',{name,exact:true});
let active;
async function saveService(name, locale, paused=false) {
 await page.evaluate(locale=>localStorage.setItem('mova_artist_locale',locale),locale);
 await page.goto(web+'/BID-2/settings/services?new=1');
 const spanish=locale==='es-US';
 await page.getByLabel(spanish?/^Nombre del servicio$/:/^Service name$/).fill(name);
 await page.getByLabel(spanish?/^Duración$/:/^Duration$/).fill('60');
 await page.getByLabel(spanish?/^(Tiempo de margen|Margen|Intervalo|Preparación)$/i:/^Buffer$/).fill('10');
 await page.getByLabel(spanish?/^Precio$/:/^Price$/).fill('85');
 const studioBox=page.getByRole('checkbox',{name:/QA Main Studio/});
 if(!await studioBox.isChecked()) await studioBox.check();
 const salonBox=page.getByRole('checkbox',{name:/QA Partner Salon/});
 if(await salonBox.isChecked())await salonBox.uncheck();
 if(paused)await page.getByRole('switch',{name:/Bookable|Reservable/}).click();
 const pending=page.waitForResponse(r=>r.url().includes('/rpc/mova_save_service')&&r.request().method()==='POST');
 await page.getByRole('button',{name:/^Save service$|^Guardar servicio$/}).click();
 assert((await pending).ok(),'service RPC returns success');
 await page.goto(web+'/BID-2/settings/services');
 await page.getByText(name,{exact:true}).first().waitFor();
 const [row]=await db('mova_services?select=id,status&artist_business_id=eq.'+business+'&name=eq.'+encodeURIComponent(name));
 assert.equal(row.status,paused?'inactive':'active');
 const [association]=await db('mova_service_locations?select=location_id&service_id=eq.'+row.id);
 assert.equal(association.location_id,studio);
 const profile=await fn('public-artist',{handle:'independent-qa-studio',tab:'services',locale:'en-US'});
 assert.equal(profile.status,200);
 const shown=profile.data.services.find(s=>s.id===row.id);
 if(paused)assert.equal(shown,undefined);
 else assert.deepEqual(shown.location_deposits.map(l=>l.location_id),[studio]);
 return row.id;
}
try {
 await page.goto(web+'/BID-2/settings');
 await step('S05-002 ordinary active and paused service',async()=>{
   active=await saveService('QA active '+unique,'en-US');
   await saveService('QA paused '+unique,'en-US',true);
   return 'Both survived reload; public menu showed only active service at the selected studio.';
 });
 await step('S05-002 ordinary active service in Spanish',async()=>{
   await saveService('QA en español '+unique,'es-US');
   return 'Saved in Spanish, survived reload and was offered only at the selected studio.';
 });
 await page.evaluate(()=>localStorage.setItem('mova_artist_locale','en-US'));
 if(active) {
 const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const availability=await fn('availability-search',{location_id:studio,service_id:active,from_date:day,days:8});
 const slot=availability.data?.groups?.[0]?.slots?.[0];
 assert(slot,'ordinary service has an available slot');
 const name='Ordinary Guest '+unique, email='ordinary-'+unique+'@example.invalid';
 const bookingRequest={location_id:studio,service_id:active,starts_at:slot.starts_at,client_name:name,client_locale:'en-US',idempotency_key:randomUUID(),manage_token:randomBytes(40).toString('base64url')};
 let visit;
 await step('C02-004 real booking endpoint validation',async()=>{
   const count=await db('mova_appointments?select=id&artist_business_id=eq.'+business);
   const invalid=await fn('booking-create',{...bookingRequest,client_email:'malformed'});
   const missing=await fn('booking-create',bookingRequest);
   const badPhone=await fn('booking-create',{...bookingRequest,client_phone:'202'});
   assert.deepEqual([invalid.status,invalid.data.code,missing.status,missing.data.code,badPhone.status,badPhone.data.code],[422,'CLIENT_CONTACT_INVALID',422,'CONTACT_REQUIRED',422,'CLIENT_CONTACT_INVALID']);
   assert.equal((await db('mova_appointments?select=id&artist_business_id=eq.'+business)).length,count.length);
   const booked=await fn('booking-create',{...bookingRequest,client_email:email});
   assert.equal(booked.status,201,booked.data?.code);
   [visit]=await db('mova_appointments?select=id,appointment_number,status,client_id,service_price_minor&id=eq.'+booked.data.id);
   assert.equal(visit.status,'confirmed');
   return 'Invalid email, malformed phone and missing contact returned 422 without an appointment. A valid email-only guest was confirmed.';
 });
 if(visit) {
 await step('S06-001 ordinary payment settings',async()=>{
   await page.goto(web+'/BID-2/settings/payments');
   const other=page.getByRole('switch',{name:/^Other/i});
   await other.waitFor();
   if(await other.isChecked()) { await other.click(); await button('Save payment settings').click(); }
   await page.reload();
   await other.waitFor();
   await page.waitForFunction(()=>[...document.querySelectorAll('label.mova-toggle')].some(label=>label.textContent.includes('Other') && label.querySelector('input')&&!label.querySelector('input').checked));
   const paymentSetting=await fn('payment-settings',{action:'get'},true);
   assert.equal(paymentSetting.data.other_enabled,false);
   const second=await context.newPage();
   await second.goto(web+'/BID-2/appointments/AID-'+visit.appointment_number+'/pay');
   await second.getByRole('radio',{name:'Cash',exact:true}).waitFor();
   assert.equal(await second.getByRole('radio',{name:'Other',exact:true}).count(),0);
   await second.close();
   return 'Other stayed off after reload and was absent in the new tab’s collection choices.';
 });
 await step('S11-013 ordinary client deletion',async()=>{
   const [client]=await db('mova_clients?select=client_number,display_name&id=eq.'+visit.client_id);
   await page.goto(web+'/BID-2/clients/CID-'+client.client_number);
   await button('Edit').click();
   page.once('dialog',dialog=>dialog.accept());
   await button('Delete client').click();
   await page.waitForURL(u=>u.pathname==='/BID-2/clients');
   await page.reload();
   assert.equal(await page.getByText(client.display_name,{exact:true}).count(),0);
   assert.equal((await db('mova_clients?select=id&id=eq.'+visit.client_id)).length,0);
   const [preserved]=await db('mova_appointments?select=id,client_id,service_price_minor&id=eq.'+visit.id);
   assert.deepEqual([preserved.client_id,preserved.service_price_minor],[null,visit.service_price_minor]);
   return 'Fresh list and DB omit the client. Appointment and service value remain.';
 });
 }
 }
}finally{await browser.close();}

