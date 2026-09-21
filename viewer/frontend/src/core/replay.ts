import type {Raw} from '../types';
import {post} from './api';
import {text} from './format';
const pending=new Map<string,Promise<Raw>>();
export function replayRecord(base:string,record:Raw,edits:Raw[]):Promise<Raw>{
  const key=JSON.stringify([base,record._record_key]);
  const existing=pending.get(key);
  if(existing)return existing;
  const operation=(async()=>{
    const created=await post(base,'/api/replay/session',{record,recordKey:record._record_key,originalText:text(record.request?.body)});
    return post<Raw>(base,'/api/replay/send',{sessionId:created.sessionId,edits});
  })().finally(()=>pending.delete(key));
  pending.set(key,operation);
  return operation;
}
