import assert from 'node:assert/strict'
import {createHmac,createHash,randomUUID} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
const env=process.env, business='e2500000-0000-4000-8000-000000000001'
const callback='http://127.0.0.1:55422/functions/v1/messaging-status?provider='
const resKey=Buffer.from('bW92YV9xYV9sb2NhbF9vbmx5','base64'), twiKey='local-qa-twilio-key'
const output=[]
const headers={Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:'return=representation'}
assert.equal(env.SUPABASE_URL,'http://127.0.0.1:55421')
async function db(path,body){
 const result=await fetch(env.SUPABASE_URL+'/rest/v1/'+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
 assert(result.ok,'DB response '+result.status)
 return result.json()
}
async function seed(provider,channel) {
 const id=randomUUID()
 await db('mova_messages',{artist_business_id:business,direction:'outbound',channel,purpose:'transactional',provider,provider_message_id:id,status:'queued',idempotency_key:'qa-messaging-'+id})
 return id
}
async function resend(emailId,type,to='qa@local.invalid',valid=true){
 const id='msg_'+randomUUID(), now=String(Math.floor(Date.now()/1000)), body=JSON.stringify({type,data:{email_id:emailId,to:[to]}})
 const sig=valid ? createHmac('sha256',resKey).update(id+'.'+now+'.'+body).digest('base64') : 'bad'
 const res=await fetch(callback+'resend',{method:'POST',headers:{'svix-id':id,'svix-timestamp':now,'svix-signature':'v1,'+sig},body})
 return {status:res.status,result:(await res.json()).data}
}
const email=await seed('resend','email')
const read=(id)=>db('mova_messages?select=status,delivered_at,cost_micros&provider_message_id=eq.'+id).then(([row])=>row)
assert.equal((await resend(email,'email.delivered','qa@local.invalid',false)).status,401)
assert.equal((await read(email)).status,'queued')
assert.deepEqual((await resend(email,'email.delivered')).result,{accepted:true,applied:1})
await resend(email,'email.sent')
assert.equal((await read(email)).status,'delivered')
assert((await read(email)).delivered_at)
output.push({test:'Resend signed delivery, forged receipt rejection and late sent receipt',status:'PASS'})
const bounce=await seed('resend','email'), address='qa-bounce@local.invalid'
assert.equal((await resend(bounce,'email.bounced',address)).status,200)
await resend(bounce,'email.bounced',address)
assert.equal((await read(bounce)).status,'failed')
const hash=createHash('sha256').update(address).digest('hex')
const suppress=await db('mova_suppressions?select=reason&address_hash=eq.'+hash)
assert.deepEqual(suppress,[{reason:'bounce'}])
output.push({test:'Resend signed bounce and one suppression after duplicate delivery',status:'PASS'})
const sid=await seed('twilio','sms')
const form={AccountSid:'AC00000000000000000000000000000001',MessageSid:sid,MessageStatus:'delivered',Price:'-0.0079',PriceUnit:'USD'}
const raw=callback+'twilio'+Object.keys(form).sort().map(key=>key+form[key]).join('')
const res=await fetch(callback+'twilio',{method:'POST',headers:{'x-twilio-signature':createHmac('sha1',twiKey).update(raw).digest('base64')},body:new URLSearchParams(form)})
assert.equal(res.status,200)
assert.equal((await res.json()).data.accepted,true)
const msg=await read(sid)
assert.equal(msg.status,'delivered');assert.equal(msg.cost_micros,7900)
output.push({test:'Twilio signed status is applied and records the callback cost',status:'PASS'})
await writeFile(env.QA_EVIDENCE+'/messaging.json',JSON.stringify(output,null,2)+'\n')
console.log(JSON.stringify(output))

