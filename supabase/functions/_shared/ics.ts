export type CalendarEvent={id:string;summary:string;startsAt:string;endsAt:string;updatedAt:string;status:string;sequence:number;location?:string;details?:string[];appointmentUrl?:string};
export function escapeIcsText(value:string){return value.replaceAll('\\','\\\\').replaceAll(';','\\;').replaceAll(',','\\,').replace(/\r\n|\r|\n/g,'\\n');}
export function toIcsUtc(value:string){return new Date(value).toISOString().replaceAll('-','').replaceAll(':','').replace(/\.\d{3}Z$/,'Z');}
export function foldIcsLine(line:string){
  const result:string[]=[];let current='';let bytes=0;
  for(const character of line){const size=new TextEncoder().encode(character).length;if(bytes+size>75){result.push(current);current=' ';bytes=1;}current+=character;bytes+=size;}
  result.push(current);return result.join('\r\n');
}
export function buildIcsFeed(events:CalendarEvent[],now:string){
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Mova//Calendar//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Mova appointments'];
  for(const event of events){
    lines.push('BEGIN:VEVENT',`UID:${event.id}@mova-beauty.co`,`DTSTAMP:${toIcsUtc(now)}`,`SEQUENCE:${event.sequence}`,
      `DTSTART:${toIcsUtc(event.startsAt)}`,`DTEND:${toIcsUtc(event.endsAt)}`,`SUMMARY:${escapeIcsText(event.summary||'Appointment')}`);
    const details = (event.details ?? []).map(detail => `• ${detail}`);
    if(event.location)lines.push(`LOCATION:${escapeIcsText(event.location)}`);
    if(event.appointmentUrl){
      details.push('',`Open in Mova: ${event.appointmentUrl}`);
      lines.push(`URL:${event.appointmentUrl}`);
    }
    if(details.length)lines.push(`DESCRIPTION:${escapeIcsText(details.join('\n'))}`);
    if(event.status!=='cancelled')lines.push('COLOR:darkslategray');
    const status=event.status==='cancelled'?'CANCELLED':event.status==='pending_artist'?'TENTATIVE':'CONFIRMED';
    lines.push(`STATUS:${status}`,'END:VEVENT');
  }
  lines.push('END:VCALENDAR');return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
