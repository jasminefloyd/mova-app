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
async function record(test,evidenceData){events.push({test,...evidenceData}); console.log(test,JSON.stringify(evidenceData)); await writeFile(evidence+'/results.json',JSON.stringify(events,null,2)+'\n');}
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
try{
 const {booking,checkout}=await book();
 await record('Guest hold',{status:'pending_payment',held:true,unavailableToSecondClient:true});
 const deposit=await pay(checkout.checkout_url,checkout.session_id,1000);
 const paid=await appointment(booking.id);assert.deepEqual([paid.status,paid.balance_due_minor],['confirmed',4000]);
 await page.goto(booking.manage_url,{waitUntil:'domcontentloaded'});
 await page.getByText('Confirmed',{exact:true}).first().waitFor({timeout:20000});
 await page.screenshot({path:evidence+'/guest-confirmed.png',mask:[page.locator('img[src^="data:"]')]});
 await record('S06-007 and C02-009 deposit',{...deposit,appointment:paid.status,balanceDue:paid.balance_due_minor});
 const qr=await fn('paylink-create',{appointment_id:booking.id,channel:'qr',idempotency_key:randomUUID()},true);
 await page.goto(qr.pay_url,{waitUntil:'domcontentloaded'});
 await page.getByRole('link',{name:/pay/i}).first().waitFor({timeout:10000}).catch(()=>{});
 const id=new URL(qr.checkout_url).pathname.split('/').find(s=>s.startsWith('cs_test_'));
 assert(id);
 const settled=await pay(qr.checkout_url,id,4000);
 assert.equal((await appointment(booking.id)).balance_due_minor,0);
 const payments=await db('mova_payments?select=id,status,amount_minor,provider_payment_id&appointment_id=eq.'+booking.id);
 assert.equal(payments.filter(p=>p.status==='succeeded').length,2);
 await record('S10-002 pay link QR channel',{...settled,balanceDue:0,payments:2,qrDecode:'not exercised'});
 const payBalance=payments.find(p=>p.amount_minor===4000);
 const payDeposit=payments.find(p=>p.amount_minor===1000);
 try { await record('S09-011 partial refund',await refund(payBalance,1200)); } catch(error){await record('S09-011 failure',{error:error.message});}
 try { await record('S09-010 full refund',await refund(payDeposit,1000)); } catch(error){await record('S09-010 failure',{error:error.message});}
}catch(e){await record('Stopped',{error:e.message.split('\n')[0]});process.exitCode=1;}
finally{await browser.close();}

