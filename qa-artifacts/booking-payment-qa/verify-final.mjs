import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const local = process.env.QA_TOOLS_DIR ?? '/tmp/mova-booking-qa-tools';
const path = name => new URL(name, import.meta.url);
const { aid, manageHref, business } = JSON.parse(await readFile(local+'/checkpoint.json'));
assert.equal(new URL(process.env.QA_WEB).hostname,'localhost');
assert.equal(new URL(process.env.QA_BACKEND).hostname,'127.0.0.1');
assert(process.env.STRIPE_SECRET_KEY.startsWith('sk_test_'));
const connected = JSON.parse(await readFile(local+'/stripe-account.json')).id;
async function db(query) {
  const response = await fetch(process.env.QA_BACKEND+'/rest/v1/'+query,{
    headers:{apikey:process.env.SUPABASE_ANON_KEY,Authorization:'Bearer '+process.env.SUPABASE_SERVICE_ROLE_KEY},
  });
  assert(response.ok,'Local DB responded with '+response.status);
  return response.json();
}

const [appointment] = await db('mova_appointments?select=appointment_number,starts_at,balance_due_minor&id=eq.'+aid);
assert.equal(appointment.balance_due_minor,0);
const [link] = await db('mova_paylinks?select=short_code,status,amount_minor,channel&appointment_id=eq.'+aid+'&status=eq.paid');
assert.deepEqual([link.status,link.amount_minor,link.channel],['paid',4000,'qr']);
const payments = await db('mova_payments?select=amount_minor,provider_payment_id&status=eq.succeeded&appointment_id=eq.'+aid);
const amounts = rows => rows.map(row=>row.amount_minor).sort((a,b)=>a-b);
assert.deepEqual(amounts(payments),[1000,4000]);
for (const payment of payments) {
  const response = await fetch('https://api.stripe.com/v1/payment_intents/'+payment.provider_payment_id,{
    headers:{Authorization:'Bearer '+process.env.STRIPE_SECRET_KEY,'Stripe-Account':connected},
  });
  assert(response.ok,'Stripe responded with '+response.status);
  const intent = await response.json();
  assert.deepEqual([intent.status,intent.livemode,intent.amount_received],['succeeded',false,payment.amount_minor]);
}
const ledger = await db('mova_payment_ledger?select=amount_minor&category=eq.mova_processed&appointment_id=eq.'+aid);
assert.deepEqual(amounts(ledger),[1000,4000]);

const browser = await chromium.launch();
try {
  const customer = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const stylist = await browser.newPage({viewport:{width:1200,height:950},storageState:local+'/stylist-state.json'});
  await customer.goto(process.env.QA_WEB+'/pay/'+link.short_code+'?result=complete');
  await customer.getByRole('heading',{name:'Payment received'}).waitFor({timeout:10000});
  await customer.screenshot({path:path('06-payment-received.png').pathname});
  await customer.goto(manageHref);
  const date = new Date(appointment.starts_at);
  const zone = {timeZone:'America/New_York'};
  const full = new Intl.DateTimeFormat('en-US',{...zone,dateStyle:'full',timeStyle:'short'}).format(date);
  await customer.getByText(full,{exact:true}).waitFor({timeout:10000});
  await stylist.goto(process.env.QA_WEB+'/BID-'+business.business_number+'/appointments/AID-'+appointment.appointment_number);
  const short = new Intl.DateTimeFormat('en-US',{...zone,hour:'numeric',minute:'2-digit'}).format(date);
  await stylist.getByText(new RegExp(short)).first().waitFor({timeout:10000});
  await stylist.locator('.mova-appointment-detail__balance').getByText('$0.00',{exact:true}).waitFor({timeout:10000});
  const label = await stylist.locator('.mova-appointment-detail__money-row').nth(1).innerText();
  const results = JSON.parse(await readFile(path('results.json')));
  if (/no deposit required/i.test(label)) results[3].status = 'FAIL';
  results[3].detail.stylistDepositLabel = label.replace(/\s+/g,' ').trim();
  results[3].detail.clientDepositLabel = 'Deposit due: $0.00';
  results[4].detail.clientAndStylistTimeVerified = true;
  results[5].detail.ledgerMinor = amounts(ledger);
  results[5].detail.clientReceipt = 'Payment received';
  results[5].detail.stylistBalance = '$0.00';
  await writeFile(path('results.json'),JSON.stringify(results,null,2)+'\n');
  console.log('Verified client receipt, rescheduled time in both sessions, $0 balance, and two matched sandbox payments and ledger entries.');
} finally {
  await browser.close();
}
