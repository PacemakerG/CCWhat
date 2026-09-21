import type {Raw} from '../types';
export function mergeSearchResults(server:Raw[],local:Raw[]) {
  const seen=new Set<string>();
  return [...server,...local].filter(item=>{
    const key=JSON.stringify([item.type,item.sessionId,item.taskId||item.turnId||item.eventId||'']);
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
}
