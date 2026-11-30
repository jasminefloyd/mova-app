import {Fragment,useCallback,useEffect,useState,type FormEvent} from 'react';
import {Link,useNavigate,useParams} from 'react-router';
import {useTranslation} from 'react-i18next';
import {Button,Card,ErrorState,IconButton,StatusChip,Toggle} from '../../components';
import {operatorUrl} from '../../app/operator-url';
import {isConciergeReviewBusiness} from '../../lib/env';
import {displayIdOrNull} from '../../lib/display-ids';
import {useArtistBusiness} from '../settings/useArtistBusiness';
import './concierge-board.css';

type Conversation={id:string;channel:string;client_id:string|null;locale:string;status:string;ai_enabled:boolean;pause_until:string|null;last_message_at:string;last_message_preview:string|null;last_message_direction:string|null;mova_clients:{display_name:string}|null};
type Knowledge={id:string;kind:string;question:string;answer_en:string;answer_es:string|null;status:string};
type ConciergeData={settings:{enabled:boolean;channels:Record<string,boolean>;permissions:Record<string,boolean>;globally_paused:boolean;tone?:string;languages?:string[]};conversations:Conversation[];handoffs:Array<{id:string;conversation_id:string;type:string;status:string;summary:string;created_at:string}>;knowledge:Knowledge[];sms_number?:string|null;metrics:{handled_24h:number;booked_30d:number;average_reply_seconds:number|null};aiEnabled:boolean};
export async function invoke(client:ReturnType<typeof useArtistBusiness>['client'],businessId:string|null,payload:Record<string,unknown>){if(!client||!businessId)throw new Error('IDENTITY_MISSING');const{data:{session}}=await client.auth.getSession();if(!session)throw new Error('UNAUTHENTICATED');const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/concierge-artist`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`,'x-mova-artist-business-id':businessId},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw new Error(result?.error?.code??'REQUEST_FAILED');return result.data;}
export function useConcierge(){const{client,businessId,loading:identityLoading}=useArtistBusiness();const[data,setData]=useState<ConciergeData|null>(null);const[loading,setLoading]=useState(true);const[error,setError]=useState(false);const load=useCallback(async()=>{if(!client||!businessId)return;setLoading(true);setError(false);try{setData(await invoke(client,businessId,{action:'status'}));}catch{setError(true);}finally{setLoading(false);}},[client,businessId]);useEffect(()=>{void load();},[load]);return{client,businessId,data,loading:loading||identityLoading,error,load};}
type Message={id:string;direction:string;origin:string;body:string;status:string;created_at:string};
export function ConciergeThreadPage(){const{t,i18n}=useTranslation();const{conversationId=''}=useParams();const navigate=useNavigate();const{client,businessId,data,loading,error,load}=useConcierge();const handoffType=(value:string)=>t(`concierge.handoffTypes.${({quote:'quote',exception:'exception',complaint:'complaint',low_confidence:'lowConfidence',tool_error:'toolError'} as Record<string,string>)[value]??'other'}`);const messageStatus=(value:string)=>t(`concierge.messageStatus.${({queued:'queued',sent:'sent',delivered:'delivered',failed:'failed'} as Record<string,string>)[value]??'unknown'}`);const quoteStatus=(value:string)=>t(`concierge.quoteStatuses.${({open:'open',quoted:'quoted',consult_offered:'consultOffered',booked:'booked',closed:'closed'} as Record<string,string>)[value]??'unknown'}`);const[messages,setMessages]=useState<Message[]>([]);const[handoffs,setHandoffs]=useState<Array<{id:string;summary:string;type:string;status:string}>>([]);const[quotes,setQuotes]=useState<Array<{id:string;appointment_id:string|null;appointment_number:number|null;service_category:string;details:Record<string,unknown>;status:string;quoted_minor:number|null}>>([]);const[reply,setReply]=useState('');const[notice,setNotice]=useState('');
 const read=useCallback(async()=>{if(!client||!businessId||!conversationId)return;try{const result=await invoke(client,businessId,{action:'conversation',conversation_id:conversationId});setMessages(result.messages??[]);setHandoffs(result.handoffs??[]);setQuotes(result.quotes??[]);}catch{setNotice(t('concierge.error'));}},[client,businessId,conversationId,t]);useEffect(()=>{void read();},[read]);
 const send=async(event:FormEvent)=>{event.preventDefault();if(!reply.trim())return;try{const result=await invoke(client,businessId,{action:'human-reply',conversation_id:conversationId,message:reply});setReply('');setNotice(t(result.posted_to_chat?'concierge.replyPosted':'concierge.replyQueued'));await read();}catch{setNotice(t('concierge.error'));}};
 const takeover=async()=>{try{await invoke(client,businessId,{action:'disable-conversation',conversation_id:conversationId});setNotice(t('concierge.takeover'));await load();}catch{setNotice(t('concierge.error'));}};
 const resolve=async(id:string)=>{try{await invoke(client,businessId,{action:'resolve-handoff',id});await load();await read();}catch{setNotice(t('concierge.error'));}};
 const conversation=data?.conversations.find(row=>row.id===conversationId);
 // Board 41: a chat thread — client on the left, the assistant and you on the right, handoffs and quotes as chips,
 // and the per-chat concierge switch with a reply bar at the bottom.
 const name=conversation?.mova_clients?.display_name??t('concierge.clientLabel');const channelKey=({sms:'sms',instagram:'instagram',missed_call:'missedCall',web_chat:'webChat'} as Record<string,string>)[conversation?.channel??'']??'unknown';
 const openHandoffs=handoffs.filter(item=>item.status==='open');const aiOn=Boolean(conversation?.ai_enabled)&&Boolean(data?.aiEnabled);
 const reviewOnly=isConciergeReviewBusiness(businessId);
 const time=(iso:string)=>new Intl.DateTimeFormat(i18n.resolvedLanguage,{hour:'numeric',minute:'2-digit'}).format(new Date(iso));
 return <main lang={conversation?.locale??i18n.resolvedLanguage} className="mova-page mova-concierge-page mova-concierge-thread">
  <header className="mova-concierge-thread__head"><IconButton label={t('messaging.back')} icon="back" onClick={()=>navigate(operatorUrl(businessId,'growth/concierge'))}/>
   <div><h1>{name}</h1><p>{t(`concierge.channelLabels.${channelKey}`)} · {t(conversation?.locale==='es-US'?'onboarding.spanish':'onboarding.english')}</p></div>
   <StatusChip status={openHandoffs.length?'needs-approval':'confirmed'}>{openHandoffs.length?t('concierge.handoff'):t('concierge.handled')}</StatusChip></header>
  {loading?<p role="status" aria-busy="true">{t('concierge.loading')}</p>:error?<ErrorState title={t('concierge.error')} retryLabel={t('concierge.retry')} onRetry={()=>void load()}/>:<>
  {openHandoffs.map(item=><Card key={item.id} tone="warm" className="mova-concierge-thread__handoff"><strong>{handoffType(item.type)}</strong><p>{item.summary}</p>{!reviewOnly&&<Button variant="secondary" onClick={()=>void resolve(item.id)}>{t('concierge.resolve')}</Button>}</Card>)}
  <section className="mova-concierge-messages" aria-label={t('concierge.thread')}>{messages.map((message,index)=>{const kind=message.direction==='inbound'?'client':message.origin==='concierge'||message.origin==='ai'?'ai':message.origin==='artist'?'artist':'system';const label=kind==='ai'?t('concierge.aiLabel'):kind==='artist'?t('concierge.youLabel'):null;const first=index===0;return <Fragment key={message.id}>
   {first&&<p className="mova-concierge-thread__time">{new Intl.DateTimeFormat(i18n.resolvedLanguage,{weekday:'short',hour:'numeric',minute:'2-digit'}).format(new Date(message.created_at))}</p>}
   {label&&<small className="mova-concierge-thread__label">✦ {label}</small>}
   <article className={`mova-concierge-bubble mova-concierge-bubble--${kind}`} aria-label={`${kind==='client'?name:label??''} · ${time(message.created_at)} · ${messageStatus(message.status)}`}><p>{message.body}</p></article>
  </Fragment>;})}</section>
  {quotes.map(quote=><div key={quote.id} className="mova-concierge-thread__chip"><StatusChip status="needs-approval">{t('concierge.quote')} · {quote.service_category} · {quoteStatus(quote.status)}</StatusChip><Link to={operatorUrl(businessId,`growth/concierge/quotes/${quote.id}`)}>{t('concierge.reviewQuote')}</Link>{displayIdOrNull('AID',quote.appointment_number)&&<Link to={operatorUrl(businessId,`appointments/${displayIdOrNull('AID',quote.appointment_number)}`)}>{t('concierge.linkedAppointment')}</Link>}</div>)}
  {reviewOnly ? <p>{t('concierge.reviewOnly')}</p> : <div className="mova-concierge-thread__bar">
   <Toggle label={t('concierge.repliesInChat')} checked={aiOn} disabled={!aiOn} onChange={(value)=>{if(!value)void takeover();}}/>
   <form className="mova-concierge-thread__reply" onSubmit={send}><label className="mova-visually-hidden" htmlFor="thread-reply">{t('concierge.reply')}</label><input id="thread-reply" className="mova-input" value={reply} onChange={event=>setReply(event.currentTarget.value)} placeholder={t('concierge.replyAsYourself')} maxLength={4000}/><button type="submit" className="mova-concierge-thread__send" aria-label={t('concierge.queueReply')} disabled={!reply.trim()}><span aria-hidden="true">➤</span></button></form>
   <p role="status" className="mova-concierge-thread__note">{notice||t('concierge.disclosure')}</p>
  </div>}
 </>}</main>;}

