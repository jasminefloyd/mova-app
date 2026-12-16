import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';

const local = '/tmp/mova-booking-qa-tools';
const evidence = new URL('./', import.meta.url).pathname;
const require = createRequire(local + '/package.json');
const { PNG } = require('pngjs');
const decodeQr = require('jsqr');
const web = process.env.QA_WEB;
const api = process.env.QA_BACKEND;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anon = process.env.SUPABASE_ANON_KEY;
const stripeKey = process.env.STRIPE_SECRET_KEY;
assert.equal(new URL(web).hostname, 'localhost');
assert.equal(new URL(api).hostname, '127.0.0.1');
assert(stripeKey?.startsWith('sk_test_') && service && anon);
const connected = JSON.parse(await readFile(local + '/stripe-account.json','utf8')).id;
const resume = process.env.QA_RESUME === 'true'
  ? JSON.parse(await readFile(local+'/checkpoint.json','utf8')) : null;
const suffix = resume?.suffix ?? Date.now().toString(36);
const stylistEmail = `mova-qa-stylist-${suffix}@example.com`;
const customerEmail = `mova-qa-client-${suffix}@example.com`;
const displayName = 'Mova Sandbox Studio';
const serviceName = 'QA Silk Press';
const handle = `mova-qa-${suffix}`;
const results = resume?.results ?? [];
const network = [];
const browser = await chromium.launch();
const stylistContext = await browser.newContext({ storageState: resume ? local+'/stylist-state.json' : undefined, viewport:{ width: 1200, height: 950 }, timezoneId:'America/New_York', serviceWorkers:'block' });
const clientContext = await browser.newContext({ viewport:{ width: 390, height: 844 }, isMobile:true, hasTouch:true, deviceScaleFactor: 2, timezoneId:'America/New_York', serviceWorkers:'block' });

for (const context of [stylistContext, clientContext]) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const stripe = url.protocol === 'https:' && /(?:^|\.)(stripe\.com|stripe\.network|stripecdn\.com|link\.com)$/.test(url.hostname);
    return [web,api].includes(url.origin) || stripe || url.protocol === 'data:' || url.protocol === 'blob:' ? route.continue() : route.abort();
  });
}
const stylist = await stylistContext.newPage();
const customer = await clientContext.newPage();
for (const page of [stylist,customer]) {
  page.setDefaultTimeout(9500);
  page.on('pageerror',error=>console.log('browser',error.name,String(error.message).split('\n')[0].slice(0,240)));
  page.on('response',async response => {
    const url = new URL(response.url());
    if (url.origin !== api || !['POST','PATCH','DELETE'].includes(response.request().method())) return;
    const entry = { path:url.pathname, status:response.status() };
    if (entry.status >= 400) {
      const body = await response.json().catch(()=>null);
      entry.code = body?.data?.code ?? body?.error?.code ?? body?.code ?? undefined;
      if (typeof entry.code !== 'string' || !/^[A-Za-z0-9_]+$/.test(entry.code)) delete entry.code;
    }
    network.push(entry);
  });
}
let step = 1;
let stylistTracing = false;
let clientTracing = false;
const image = (page,name) => page.screenshot({path:evidence+name+'.png',mask:[page.locator('input[type=email],input#email,input[autocomplete=email],input[inputmode=numeric],input[name*=card],.mova-get-paid__qr img')]});
const save = async (n, status, detail) => {
  results.push({step:n,status,detail});
  await writeFile(evidence+'results.json',JSON.stringify(results,null,2)+'\n');
  console.log(n,status,typeof detail === 'string' ? detail : 'Verified');
};
const btn = (page, name) => page.getByRole('button',{name,exact:typeof name === 'string'}).first();
const go = (page,path) => page.goto(web+path,{waitUntil:'networkidle'});
const db = async (path, body) => {
  const response = await fetch(api+'/rest/v1/'+path,{method:body ? 'POST':'GET',headers:{apikey:anon,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},body:body ? JSON.stringify(body):undefined});
  const data = await response.json();
  assert(response.ok,`Database ${path.split('?')[0]} returned ${response.status} ${data.code??''}`);
  return data;
};
const readAppointment=async id=> (await db('mova_appointments?select='+appointmentFields+'&id=eq.'+id))[0];
const readPayments=id=>db('mova_payments?select=id,status,amount_minor,checkout_session_id,provider_payment_id,provider_event_id&appointment_id=eq.'+id);
const webhookRow=async payment=> (await db('mova_webhook_events?select=provider_event_id,status,event_type&provider_event_id=eq.'+payment.provider_event_id))[0];
const stripe = async (path,useConnect=true) => {
  const response=await fetch('https://api.stripe.com/v1/'+path,{headers:{Authorization:'Bearer '+stripeKey,...(useConnect?{'Stripe-Account':connected}:{})}});
  const result=await response.json();
  assert(response.ok,`Stripe returned ${response.status} ${result.error?.code??''}`);
  assert.notEqual(result.livemode,true);
  return result;
};
const poll = async (probe, accept, label, timeout=25000) => {
  const until=Date.now()+timeout;
  while(Date.now()<until){
    const value=await probe();
    if(accept(value)) return value;
    await new Promise(resolve => setTimeout(resolve,350));
  }
  throw new Error(label+' did not reach the expected state');
};
const appointmentFields = 'id,appointment_number,starts_at,ends_at,status,deposit_due_minor,balance_due_minor,service_price_minor';
const openSlots = async (locationId, serviceId) => {
  const response = await fetch(api+'/functions/v1/availability-search',{
    method:'POST',headers:{'Content-Type':'application/json',apikey:anon},body:JSON.stringify({service_id:serviceId,location_id:locationId,from_date:new Date().toISOString().slice(0,10),days:7})
  });
  const json=await response.json();
  assert(response.ok,'Availability returned '+response.status);
  return json.data.groups.flatMap(group=>group.slots);
};
async function codeFromMail(address) {
  return poll(async () => {
    for (const file of await readdir(local+'/mail')) {
      const raw=(await readFile(local+'/mail/'+file,'utf8')).replace(/=\r?\n/g,'');
      if(!raw.includes(address)) continue;
      const code=raw.match(/(?:letter-spacing[^>]*>|font-weight[^>]*>)\s*(\d{6})\b/i)?.[1] ??
        raw.split(/\r?\n\r?\n/).slice(1).join('').match(/(?<![#\d])\d{6}(?!\d)/)?.[0];
      if(code) return code;
    }
    return null;
  },Boolean,'local six-digit email code');
}
function qrPng(image) {
  const pixels=PNG.sync.read(image);
  const code=decodeQr(new Uint8ClampedArray(pixels.data),pixels.width,pixels.height);
  assert(code,'The browser QR image could not be decoded');
  return code.data;
}
async function decodeImage(element) {
  const source = await element.getAttribute('src');
  assert(source?.startsWith('data:image/png;base64,'), 'QR image is a PNG');
  return qrPng(Buffer.from(source.split(',')[1], 'base64'));
}
function trimId(value) {return typeof value === 'string' && value.length > 16 ? value.slice(0,9)+'…'+value.slice(-6) : value;}
async function pay(page, label, expectedAmount) {
  await page.waitForURL(u=>u.hostname==='checkout.stripe.com',{timeout:22000,waitUntil:'domcontentloaded'});
  const sid=new URL(page.url()).pathname.split('/').find(part=>part.startsWith('cs_test_'));
  assert(sid,'Hosted Checkout is in test mode');
  const session=await stripe('checkout/sessions/'+sid);
  assert.equal(session.amount_total,expectedAmount);
  assert.equal(session.livemode,false);
  const find = async (selector,timeout=10000) => {
    const until=Date.now()+timeout;
    while(Date.now()<until){
      for(const frame of page.frames()){
        const field=frame.locator(selector).first();
        if(await field.isVisible().catch(()=>false))return field;
      }
      await page.waitForTimeout(200);
    }
    return null;
  };
  const fill = async (selector,value) => { const field=await find(selector,18000);assert(field,'Checkout field unavailable '+selector);await field.fill(value); };
  const email=await find('#email, input[autocomplete=email]',4000);
  if(email && await email.isEditable()) { await email.fill(customerEmail); await email.press('Tab'); }
  for (const frame of page.frames()){
    const tab=frame.getByRole('button',{name:/^Card$/i}).first();
    if(await tab.isVisible().catch(()=>false)) await tab.click();
  }
  await image(page,label+'-checkout');
  await fill('#cardNumber, input[autocomplete=cc-number], input[name=number]','4242424242424242');
  await fill('#cardExpiry, input[autocomplete=cc-exp], input[name=expiry]','1234');
  await fill('#cardCvc, input[autocomplete=cc-csc], input[name=cvc]','123');
  const name=await find('#billingName, input[autocomplete=cc-name]',3000);
  if(name) await name.fill('Mova Sandbox Client');
  const zip=await find('#billingPostalCode, input[autocomplete*=postal-code], input[name=postalCode]',3000);
  if(zip) await zip.fill('10001');
  const remember=await find('#payment-linkOptInInput, input[name=linkOptIn]',2500);
  if(remember && await remember.isChecked()) await remember.uncheck();
  const submit=await find('button[data-testid=payment-form-submit-button], button[data-testid=hosted-payment-submit-button]',10000);
  assert(submit,'Stripe payment submission button is visible');
  await submit.click();
  await page.waitForURL(u=>u.origin===web,{timeout:35000,waitUntil:'domcontentloaded'});
  return poll(()=>stripe('checkout/sessions/'+sid),s=>s.payment_status==='paid' && s.status==='complete','sandbox Checkout payment');
}
function basicReferences(session, payment, event) {
  return { session:trimId(session.id), paymentIntent:trimId(session.payment_intent), webhookEvent:trimId(event?.provider_event_id), webhookStatus:event?.status,
    amountMinor: session.amount_total, livemode:session.livemode, paymentStatus:payment.status };
}

let {business, location, menu, link, aid, original, checkoutUrl, manageHref} = resume ?? {};
let appointment, paidDeposit;
const checkpoint = async stage => {
  await stylistContext.storageState({path:local+'/stylist-state.json'});
  await writeFile(local+'/checkpoint.json',JSON.stringify({
    stage, suffix, results, business, location, menu, link, aid, original, checkoutUrl, manageHref,
  }),{mode:0o600});
};
try {
  if (!resume) {
  await go(stylist,'/signup');
  await stylist.getByLabel(/first name/i).fill('Morgan');
  await stylist.getByLabel(/last name/i).fill('Sandbox');
  await stylist.getByLabel(/^Email( address)?$/i).first().fill(stylistEmail);
  await stylist.locator('form button[type=submit]').click();
  await stylist.locator('input[inputmode=numeric]').first().waitFor();
  await stylist.locator('input[inputmode=numeric]').first().fill(await codeFromMail(stylistEmail));
  await stylist.getByRole('heading',{name:'Your artist profile'}).waitFor();
  await image(stylist,'01-email-verified');
  await save(1,'PASS','Fresh stylist received local email OTP and entered onboarding in Chromium.');

  step=2;
  await stylistContext.tracing.start({screenshots:true,snapshots:true,sources:false}); stylistTracing=true;
  await stylist.getByLabel('Display name').fill(displayName);
  await stylist.getByLabel('Your link').fill(handle);
  await stylist.getByLabel('Add a specialty').fill('Styling');
  await btn(stylist,'Add').click();
  await stylist.getByLabel('About you').fill('A fictional salon for the local payment walkthrough.');
  await btn(stylist,'Continue').click();
  await btn(stylist,'Later').click();
  await stylist.getByLabel('Type of place').selectOption('suite');
  await stylist.getByLabel('Location name').fill('QA Studio');
  await stylist.locator('input[autocomplete=street-address]').fill('100 Test Avenue, New York, NY');
  for(const day of ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']) await btn(stylist,day).click();
  await stylist.getByLabel('Opens',{exact:true}).fill('09:00');
  await stylist.getByLabel('Closes',{exact:true}).fill('18:00');
  await btn(stylist,'Save location').click();
  await btn(stylist,'Continue').click();
  await stylist.getByLabel('Service name').fill(serviceName);
  await stylist.getByLabel('Price',{exact:true}).fill('50');
  await stylist.getByRole('switch',{name:'Require a deposit'}).click();
  await stylist.getByLabel('Deposit amount (USD)').fill('10');
  await btn(stylist,'Save service').click();
  await btn(stylist,'Continue').click();
  const [profile]=await db('mova_artist_profiles?select=artist_business_id&handle=eq.'+handle);
  assert(profile,'new profile exists before publishing');
  [business]=await db('mova_artist_businesses?select=id,business_number&id=eq.'+profile.artist_business_id);
  [location]=await db('mova_locations?select=id,booking_mode,payment_collector&artist_business_id=eq.'+business.id);
  [menu]=await db('mova_services?select=id,base_price_minor,deposit_value&artist_business_id=eq.'+business.id);
  assert.deepEqual([location.booking_mode,location.payment_collector,menu.base_price_minor,menu.deposit_value],['instant','artist',5000,1000]);
  const account=await stripe('accounts/'+connected,false);
  assert(account.charges_enabled);
  await db('mova_stripe_connections',{artist_business_id:business.id,stripe_account_id:connected,account_type:'custom',status:'active',charges_enabled:true,payouts_enabled:account.payouts_enabled,details_submitted:true});
  await btn(stylist,'Finish setup').click();
  await poll(()=>db('mova_artist_profiles?select=is_published&handle=eq.'+handle),rs=>rs[0]?.is_published,'published profile');
  await go(stylist,'/BID-'+business.business_number+'/settings/qr');
  const qr=stylist.locator('.mova-show-qr .mova-generated-qr img');
  await qr.waitFor();
  link=await decodeImage(qr);
  assert.equal(link,`${web}/s/${handle}`);
  await image(stylist,'02-profile-qr');
  await save(2,'PASS',{profile:'Published',serviceMinor:5000,depositMinor:1000,qrPath:new URL(link).pathname, connect:'Active sandbox account attached to local fixture; OAuth onboarding outside the six requested steps.'});

  await checkpoint(3);
  }
  const base='/BID-'+business.business_number;
  if ((resume?.stage ?? 3) <= 3) {
  step=3;
  await clientContext.tracing.start({screenshots:true,snapshots:true,sources:false}); clientTracing=true;
  await customer.goto(link);
  await customer.getByRole('heading',{name:displayName}).waitFor();
  await customer.getByRole('link',{name:/Book with/i}).click();
  await customer.locator('.mova-booking__day:not([disabled])').nth(1).click();
  const time=customer.locator('.mova-time-options .mova-chip').first();
  await time.waitFor();
  await time.click();
  await btn(customer,'Continue').click();
  await customer.getByLabel('Name',{exact:true}).fill('Sam Sandbox');
  await customer.getByLabel('Email',{exact:true}).fill(customerEmail);
  await image(customer,'03-booking-details');
  await clientContext.tracing.stop({path:local+'/client-booking.raw.zip'}); clientTracing=false;
  const booked=customer.waitForResponse(r=>r.url().includes('/functions/v1/booking-create') && r.request().method()==='POST');
  await btn(customer,'Book appointment').click();
  const created=await booked;
  const receipt=await created.json();
  assert(created.ok(),receipt?.data?.code??'booking request failed');
  aid=receipt.data.id;
  manageHref=new URL(receipt.data.manage_url,web).href;
  await customer.waitForURL(u=>u.hostname==='checkout.stripe.com',{timeout:22000,waitUntil:'domcontentloaded'});
  checkoutUrl=customer.url();


  appointment=await poll(()=>readAppointment(aid),a=>a?.status==='pending_payment','pending deposit');
  original=appointment.starts_at;
  const holds=await db('mova_booking_holds?select=status,expires_at&appointment_id=eq.'+aid);
  assert.equal(holds[0]?.status,'active');
  assert(Date.parse(holds[0].expires_at)>Date.now());
  assert(!(await openSlots(location.id,menu.id)).some(slot=>Date.parse(slot.starts_at)===Date.parse(original)));
  await save(3,'PASS',{bookingStatus:appointment.status,holdStatus:holds[0].status,heldStart:original});

  await checkpoint(4);
  }
  const payments=()=>readPayments(aid);
  if ((resume?.stage ?? 4) <= 4) {
  step=4;
  if (resume) await customer.goto(checkoutUrl,{waitUntil:'domcontentloaded'});
  const checkoutId=new URL(checkoutUrl).pathname.split('/').find(part=>part.startsWith('cs_test_'));
  paidDeposit=await stripe('checkout/sessions/'+checkoutId);
  if (paidDeposit.payment_status === 'paid') await customer.goto(manageHref);
  else paidDeposit=await pay(customer,'04-deposit',1000);
  appointment=await poll(()=>readAppointment(aid),a=>a?.status==='confirmed' && a.balance_due_minor===4000,'Stripe webhook confirmation',50000);
  await customer.getByText('Confirmed',{exact:true}).first().waitFor();
  const manageUrl=new URL(customer.url());
  assert(manageUrl.pathname.startsWith('/b/'));
  const [depositPayment]=await payments();
  assert.deepEqual([depositPayment.status,depositPayment.amount_minor],['succeeded',1000]);
  await image(customer,'04-confirmed');
  const depositWebhook=await webhookRow(depositPayment);
  assert.deepEqual([depositWebhook.status,depositWebhook.event_type],['processed','checkout.session.completed']);
  await go(stylist,base+'/appointments/AID-'+appointment.appointment_number);
  await stylist.locator('.mova-appointment-detail__balance').getByText('$40.00',{exact:true}).waitFor();
  const depositDisplay=await stylist.locator('.mova-appointment-detail__money-row').nth(1).innerText();
  const depositReported=/paid/i.test(depositDisplay)&&depositDisplay.includes('$10.00');
  await image(stylist,'04-stylist-deposit');
  await save(4,depositReported?'PASS':'FAIL',{
    ...basicReferences(paidDeposit,depositPayment,depositWebhook),
    status:appointment.status,depositDueMinor:appointment.deposit_due_minor,balanceMinor:appointment.balance_due_minor,
    stylistDepositLabel:depositDisplay.replace(/\s+/g,' ').trim(),
  });

  await checkpoint(5);
  }
  appointment=await readAppointment(aid);
  const appointmentPath=base+'/appointments/AID-'+appointment.appointment_number;
  if ((resume?.stage ?? 5) <= 5) {
  step=5;
  if (resume && customer.url()==='about:blank') await customer.goto(manageHref,{waitUntil:'networkidle'});
  if (appointment.starts_at===original) {
  await go(stylist,appointmentPath);
  await btn(customer,'Change appointment time').click();
  await customer.locator('.mova-time-options .mova-chip').first().click();
  await btn(customer,'Request this time').click();
  appointment=await poll(()=>readAppointment(aid),a=>a?.status==='confirmed'&&a.starts_at!==original,'rescheduled appointment');
  }
  await customer.getByText('Confirmed',{exact:true}).first().waitFor();
  await go(stylist,appointmentPath);
  await stylist.getByText('Sam Sandbox',{exact:false}).first().waitFor();
  await image(customer,'05-client-rescheduled');
  await image(stylist,'05-stylist-rescheduled');
  assert((await openSlots(location.id,menu.id)).some(slot=>Date.parse(slot.starts_at)===Date.parse(original)),'The original slot reopened');
  assert.equal(appointment.balance_due_minor,4000);
  assert.equal((await payments()).filter(p=>p.status==='succeeded').length,1);
  await save(5,'PASS',{original,newStart:appointment.starts_at,balanceMinor:4000});

  await checkpoint(6);
  }
  step=6;
  await go(stylist,appointmentPath+'/pay');
  await stylist.getByRole('radio',{name:'Card',exact:true}).check();
  await stylist.getByRole('radio',{name:/Show a pay QR code/}).check();
  await btn(stylist,'Show a pay QR code').click();
  const payQr=stylist.locator('.mova-get-paid__qr img');
  await payQr.waitFor();
  const payLink=await decodeImage(payQr);
  assert.equal(new URL(payLink).origin,web);
  assert.match(new URL(payLink).pathname,/^\/pay\//);
  await image(stylist,'06-pay-qr');
  await customer.goto(payLink);
  const paidBalance=await pay(customer,'06-balance',4000);
  appointment=await poll(()=>readAppointment(aid),a=>a?.balance_due_minor===0,'Stripe balance webhook',50000);
  const succeeded=(await payments()).filter(p=>p.status==='succeeded');
  assert.deepEqual(succeeded.map(p=>p.amount_minor).sort((a,b)=>a-b),[1000,4000]);
  assert.equal((await stripe('payment_intents/'+succeeded.find(p=>p.amount_minor===4000).provider_payment_id)).status,'succeeded');
  await go(stylist,appointmentPath);
  await image(stylist,'06-zero-balance');
  const balanceWebhook=await webhookRow(succeeded.find(p=>p.amount_minor===4000));
  assert.deepEqual([balanceWebhook.status,balanceWebhook.event_type],['processed','checkout.session.completed']);
  const allSessions=await stripe('checkout/sessions?limit=20');
  assert.equal(allSessions.data.filter(s=>s.metadata?.appointment_id===aid&&s.payment_status==='paid').length,2);
  await save(6,'PASS',{...basicReferences(paidBalance,succeeded.find(p=>p.amount_minor===4000),balanceWebhook),balanceMinor:appointment.balance_due_minor,successfulPayments:2});
} catch(error) {
  const message=String(error.message).replace(/(?:\b(?:cs_test|pi|evt)_[A-Za-z0-9_]+|[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}|\/b\/[A-Za-z0-9_-]{35,})/g,'[redacted]').slice(0,550);
  await save(step,'FAIL',message);
  for(let missing=step+1;missing<=6;missing++) await save(missing,'BLOCKED','Depends on the prior end-to-end step.');
  for(const [page,label] of [[stylist,'stylist'],[customer,'client']]){
    if(new URL(page.url()).origin===web) await image(page,'failure-'+label).catch(()=>{});
    const hints=await page.getByRole('alert').allTextContents().catch(()=>[]);
    if(hints.length) console.log(label,'alerts',hints.map(x=>x.replace(/[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[redacted]')));
  }
  process.exitCode=1;
} finally {
  if(stylistTracing)await stylistContext.tracing.stop({path:local+'/stylist.raw.zip'});
  if(clientTracing)await clientContext.tracing.stop({path:local+'/client-booking.raw.zip'});
  await writeFile(evidence+'local-requests.json',JSON.stringify(network,null,2)+'\n');
  await browser.close();
}
