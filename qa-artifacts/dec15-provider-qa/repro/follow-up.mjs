import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID,randomBytes,createHmac} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
const {chromium}=createRequire(process.cwd()+'/package.json')('@playwright/test');
const env=process.env, qa=env.SUPABASE_URL, web=env.PUBLIC_BASE_URL;
assert.equal(qa,'http://127.0.0.1:55421');
assert.equal(web,'http://localhost:4177');
assert(env.STRIPE_CONNECT_TEST_SECRET_KEY.startsWith('sk_test_'));
const business='e2500000-0000-4000-8000-000000000001';
const location='e2500000-0000-4000-8000-000000000101';
const service='e2500000-0000-4000-8000-000000000202';
const events=[];
const evidence=process.env.QA_EVIDENCE;
async function record(test,evidenceData){events.push({test,...evidenceData}); console.log(test,JSON.stringify(evidenceData)); await writeFile(evidence+'/follow-up.json',JSON.stringify(events,null,2)+'\n');}
const trim=s=>s?s.slice(0,10)+'…'+s.slice(-5):null;
async function get(url,opts,label) {
  const res=await fetch(url,opts);const json=await res.json().catch(()=>({}));
  assert(res.ok,label+' HTTP '+res.status+' '+(json.data?.code??json.error?.code??json.code??''));
  return json;
}
async function db(path,body,method='GET'){
  return get(qa+'/rest/v1/'+path,{method,headers:{Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body)},'DB '+path.split('?')[0]);
}
let account;
async function stripe(path,{connected=true,method='GET',data}={}){
  return get('https://api.stripe.com/v1/'+path,{method,headers:{Authorization:'Bearer '+env.STRIPE_CONNECT_TEST_SECRET_KEY,...(connected?{'Stripe-Account':account}:{}),'Content-Type':'application/x-www-form-urlencoded'},body:data?new URLSearchParams(data):undefined},'Stripe '+path.split('?')[0].split('/')[0]);
}
async function fn(name,body,artist=false,extra={}){
  const result=await get(qa+'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+(artist?env.QA_AUTH_TOKEN:env.SUPABASE_ANON_KEY),'Content-Type':'application/json',...extra},body:JSON.stringify(body)},name);
  return result.data;
}
async function probe(work,check,label,ms=20000){
  const until=Date.now()+ms;
  while (Date.now()<until) {const found=await work();if(check(found))return found;await new Promise(r=>setTimeout(r,850));}
  throw Error(label+' timeout');
}
const balance=await stripe('balance',{connected:false});assert.equal(balance.livemode,false);
const accounts=await stripe('accounts?limit=30',{connected:false});
account=accounts.data.find(a=>a.charges_enabled && a.details_submitted)?.id;assert(account);
const [existing]=await db('mova_stripe_connections?artist_business_id=eq.'+business);
const connection={stripe_account_id:account,account_type:'custom',status:'active',charges_enabled:true,payouts_enabled:true,details_submitted:true,livemode:false};
if(existing) await db('mova_stripe_connections?artist_business_id=eq.'+business,connection,'PATCH');
else await db('mova_stripe_connections',{artist_business_id:business,...connection},'POST');
await db('mova_services?id=eq.'+service,{base_price_minor:5000,deposit_type:'fixed',deposit_value:1000},'PATCH');
await record('Sandbox connected account fixture',{account:trim(account),livemode:balance.livemode});
const browser=await chromium.launch();
const client=await browser.newContext({viewport:{width:850,height:950},serviceWorkers:'block'});
await client.route('**/*',r=>{const u=new URL(r.request().url());return [qa,web].includes(u.origin)||u.protocol==='data:'||(u.protocol==='https:'&&/(^|\.)(stripe\.com|stripe\.network|stripecdn\.com|link\.com|hcaptcha\.com|captcha-delivery\.com)$/.test(u.hostname))?r.continue():r.abort();});
const page=await client.newPage();
page.on('response', async res=>{const url=new URL(res.url());if(url.hostname.endsWith('stripe.com')&&res.status()>=400){
  const data=await res.json().catch(()=>null);
  console.log('Stripe browser HTTP',res.status(),url.hostname,data?.error?.code??data?.error?.type??'');
}});
async function event(type,object) {
 const path='events?type='+encodeURIComponent(type)+'&limit=30';
 return probe(async()=>{
   const own=await stripe(path).catch(()=>({data:[]}));
   const found=own.data.find(e=>e.data.object.id===object);
   if(found) return found;
   const platform=await stripe(path,{connected:false});
   return platform.data.find(e=>e.data.object.id===object);
 },Boolean,type+' '+trim(object));
}
async function deliver(e){
 assert.equal(e.livemode,false);
 const raw=JSON.stringify({...e,account:e.account??account});
 const now=Math.floor(Date.now()/1000);
 const sig=createHmac('sha256',env.STRIPE_CONNECT_TEST_WEBHOOK_SECRET).update(now+'.'+raw).digest('hex');
 return get(qa+'/functions/v1/stripe-webhook?mode=test',{method:'POST',headers:{'Stripe-Signature':'t='+now+',v1='+sig,'Content-Type':'application/json'},body:raw},'webhook');
}
async function pay(url,id,amount) {
 const session=await stripe('checkout/sessions/'+id);
 assert.equal(session.livemode,false);assert.equal(session.amount_total,amount);
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:40000});
 const input=async(selector,required=true)=>{
   const until=Date.now()+(required?16000:2300);
   while(Date.now()<until){for(const frame of page.frames()){const field=frame.locator(selector).first();if(await field.isVisible().catch(()=>false))return field;}await page.waitForTimeout(250);}
   if(required)throw Error('Checkout control unavailable '+selector);
 };
 const email=await input('#email,input[autocomplete=email]',false);
 if(email&&await email.isEditable()){await email.fill('mova-sandbox-qa@example.com');await email.press('Tab');}
 for(const frame of page.frames()){const card=frame.getByRole('button',{name:'Card',exact:true}).first();if(await card.isVisible().catch(()=>false))await card.click();}
 await (await input('#cardNumber,input[autocomplete=cc-number],input[name=number]')).fill('4242424242424242');
 await (await input('#cardExpiry,input[autocomplete=cc-exp],input[name=expiry]')).fill('1234');
 await (await input('#cardCvc,input[autocomplete=cc-csc],input[name=cvc]')).fill('123');
 const name=await input('#billingName,input[autocomplete=cc-name]',false);if(name)await name.fill('Mova Sandbox Client');
 const zip=await input('#billingPostalCode,input[autocomplete*=postal-code],input[name=postalCode]',false);if(zip)await zip.fill('10001');
 const save=await input('#payment-linkOptInInput,input[name=linkOptIn]',false);if(save && await save.isChecked()) await save.uncheck();
 const submit=await input('button[data-testid=payment-form-submit-button],button[data-testid=hosted-payment-submit-button]');
 await submit.click();
 await page.waitForTimeout(3500);
 if(new URL(page.url()).hostname==='checkout.stripe.com'){
   const alerts=await Promise.all(page.frames().map(async frame=>frame.locator('[role=alert], [id$=Error], [data-testid*=error]').allTextContents().catch(()=>[])));
   const messages=alerts.flat().map(v=>v.trim()).filter(Boolean).filter(v=>v.length<200&&!v.includes('@')).slice(0,6);
   console.log('Checkout validation', JSON.stringify(messages));
   await page.screenshot({path:evidence+'/checkout-state.png',mask:[page.locator('input, iframe')]});
   const status=await stripe('checkout/sessions/'+id);
   console.log('Checkout state',status.status,status.payment_status,Boolean(status.payment_intent));
   for(const frame of page.frames())console.log('Checkout frame',new URL(frame.url()||'about:blank').hostname);

 }
 const paid=await probe(()=>stripe('checkout/sessions/'+id),s=>s.payment_status==='paid','paid checkout',55000);
 const providerEvent=await event('checkout.session.completed',id);
 await deliver(providerEvent);await deliver(providerEvent);
 const [webhook]=await db('mova_webhook_events?select=event_type,status,provider_event_id&provider_event_id=eq.'+providerEvent.id);
 assert.equal(webhook?.status,'processed');
 return {session:trim(id),intent:trim(paid.payment_intent),event:trim(providerEvent.id),webhook:webhook.status,amount};
}
async function appointment(id){return (await db('mova_appointments?select=id,status,balance_due_minor,deposit_due_minor,appointment_number,starts_at&id=eq.'+id))[0];}
const slots=async()=> (await fn('availability-search',{location_id:location,service_id:service,from_date:new Date(Date.now()+86400000).toISOString().slice(0,10),days:7})).groups.flatMap(g=>g.slots);
async function book(){
 const slot=(await slots())[0];assert(slot,'eligible slot');
 const manage=randomBytes(36).toString('base64url');
 const booking=await fn('booking-create',{location_id:location,service_id:service,starts_at:slot.starts_at,client_name:'Sandbox Guest',client_email:'mova-sandbox-qa@example.com',client_phone:'+12025550101',client_locale:'en-US',idempotency_key:randomUUID(),manage_token:manage});
 assert.equal((await appointment(booking.id)).status,'pending_payment');
 const holds=await db('mova_booking_holds?select=status&appointment_id=eq.'+booking.id);assert.equal(holds[0].status,'active');
 assert(!(await slots()).some(s=>Date.parse(s.starts_at)===Date.parse(slot.starts_at)));
 const checkout=await fn('payment-intent-create',{appointment_id:booking.id,manage_token:manage,idempotency_key:randomUUID()});
 return {booking,checkout};
}
async function refund(payment,amount) {
 const local=await fn('refund-request',{payment_id:payment.id,amount_minor:amount,idempotency_key:randomUUID()},true);
 const [row]=await db('mova_payment_refunds?select=status,provider_refund_id,amount_minor&id=eq.'+local.refund_id);
 const provider=await stripe('refunds/'+row.provider_refund_id);
 assert.equal(provider.amount,amount);assert.equal(row.amount_minor,amount);
 const e=await event('refund.created',row.provider_refund_id);
 await deliver(e);await deliver(e);
 const [webhook]=await db('mova_webhook_events?select=status&provider_event_id=eq.'+e.id);
 const [after]=await db('mova_payment_refunds?select=status&id=eq.'+local.refund_id);
 assert.equal(after.status,provider.status);
 return {provider:trim(provider.id),event:trim(e.id),amount,status:after.status,webhook:webhook?.status??null};
}
const [appt]=await db('mova_appointments?select=id,status,appointment_number,balance_due_minor&client_name=eq.Sandbox%20Guest&status=eq.confirmed&order=created_at.desc&limit=1');
assert(appt,'confirmed paid-deposit fixture');
const [deposit]=await db('mova_payments?select=id&appointment_id=eq.'+appt.id+'&amount_minor=eq.1000&status=eq.succeeded');
assert(deposit,'deposit payment fixture');
const stylist=await browser.newContext({viewport:{width:1000,height:900},serviceWorkers:'block'});
await stylist.route('**/*',r=>[web,qa].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
await stylist.addInitScript(({token})=>{
 const user={id:'e2500000-0000-4000-8000-000000000099',role:'authenticated',aud:'authenticated',email:'qa@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
 localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:token,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'local-fixture',user}));
},{token:env.QA_AUTH_TOKEN});
const operator=await stylist.newPage();
const payPath=web+'/BID-1/appointments/AID-'+appt.appointment_number+'/pay';
async function getPaid(){
 await operator.goto(payPath,{waitUntil:'domcontentloaded'});
 await operator.getByRole('heading',{name:'Get paid'}).waitFor({timeout:15000});
 await operator.getByText('Card',{exact:true}).first().click({timeout:12000});
}
let qr;
try{
 await getPaid();
 const sent=operator.waitForResponse(r=>r.url().endsWith('/paylink-create')&&r.request().method()==='POST');
 await operator.getByRole('button',{name:/Send .* pay link/}).click({timeout:18000});
 const res=await sent, payload=await res.json();
 assert(res.ok(),payload.data?.code??'pay link failed');
 const sms=await operator.locator('a[href^="sms:"]').first().getAttribute('href');
 assert(sms?.startsWith('sms:'));assert(decodeURIComponent(sms).includes(payload.data.pay_url));
 const open=await fetch(payload.data.pay_url,{redirect:'manual'});assert.equal(open.status,303);
 assert.equal(new URL(open.headers.get('location')).hostname,'checkout.stripe.com');
 await record('S10-001 pay link compose',{linkOpens:true,amountDue:appt.balance_due_minor,delivery:'device SMS not sent'});
}catch(e){await record('S10-001 unable',{error:e.message.split('\n')[0]});}
try{
 await getPaid();
 await operator.getByText('Show a pay QR code',{exact:true}).click({timeout:15000});
 const sent=operator.waitForResponse(r=>r.url().endsWith('/paylink-create')&&r.request().method()==='POST');
 await operator.getByRole('button',{name:'Show a pay QR code'}).click({timeout:12000});
 const res=await sent, payload=await res.json();assert(res.ok(),payload.data?.code??'pay QR failed');qr=payload.data;
 const image=operator.locator('.mova-get-paid__qr img');await image.waitFor();
 const source=await image.getAttribute('src');
 const {PNG}=createRequire(import.meta.url)('pngjs'), decode=requireQr();
 const pixels=PNG.sync.read(Buffer.from(source.split(',')[1],'base64'));
 const decoded=decode(new Uint8ClampedArray(pixels.data),pixels.width,pixels.height)?.data;
 assert.equal(decoded,qr.pay_url);
 await operator.screenshot({path:evidence+'/get-paid-qr.png',mask:[image]});
 const open=await fetch(decoded,{redirect:'manual'});assert.equal(open.status,303);
 assert.equal(new URL(open.headers.get('location')).hostname,'checkout.stripe.com');
 await record('S10-002 QR decoded and opened',{decodedMatchesPayLink:true,checkoutOpens:true});
}catch(e){await record('S10-002 QR UI context',{error:e.message.split('\n')[0]});}
function requireQr(){return createRequire(import.meta.url)('jsqr');}
const rows=await db('mova_payments?select=id,checkout_session_id,status,amount_minor&appointment_id=eq.'+appt.id);
try{
 const amount=4000;
 if(qr||rows.some(p=>p.amount_minor===amount&&p.checkout_session_id)){
  const id=qr ? new URL(qr.checkout_url).pathname.split('/').find(s=>s.startsWith('cs_test_')) : rows.find(p=>p.amount_minor===amount&&p.checkout_session_id).checkout_session_id;
  const session=await stripe('checkout/sessions/'+id);
  if(session.payment_status==='paid'){
   const checkoutEvent=await event('checkout.session.completed',id);
   await deliver(checkoutEvent);
  }else{
   await pay(qr?.checkout_url??session.url,id,amount);
  }
  assert.equal((await appointment(appt.id)).balance_due_minor,0);
  const paid=await db('mova_payments?select=id,amount_minor&appointment_id=eq.'+appt.id+'&status=eq.succeeded');
  assert.equal(paid.length,2);
  await record('S10-002 balance paid',{balance:0,paymentCount:paid.length});
  const partial=paid.find(p=>p.amount_minor===4000);
  try{await record('S09-011 partial refund',await refund(partial,1200));}catch(e){await record('S09-011 failed',{error:e.message.split('\n')[0]});}
 }
}catch(e){await record('S10-002 balance incomplete',{error:e.message.split('\n')[0]});}
try{await record('S09-010 full refund',await refund(deposit,1000));}catch(e){await record('S09-010 failed',{error:e.message.split('\n')[0]});}
await browser.close();

