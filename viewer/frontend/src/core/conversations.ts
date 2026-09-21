import type {Raw,Conversation} from '../types';
import {text} from './format';
export function startsConversation(entry:Raw,current?:Conversation):boolean{
  if(entry.type!=='user'||entry.isMeta===true)return false;
  const content=entry.message?.content??entry.content;
  const realText=typeof content==='string'?content.trim():Array.isArray(content)?content.filter((b:Raw)=>b.type==='text'&&!/^<(system-reminder|local-command)/.test((b.text||'').trim())).map((b:Raw)=>b.text.trim()).join(' ').trim():'';
  if(!realText||/^<(system-reminder|local-command)/.test(realText))return false;
  if(current){
    const previous=current.events.find(e=>e.role==='user'&&e.kind==='message');
    const normalize=(s:string)=>s.replace(/\s+/g,' ').trim();
    if(previous&&normalize(text(previous.raw.message?.content??previous.content))===normalize(realText)&&!current.events.some(e=>e.role==='assistant'))return false;
  }
  return true;
}
