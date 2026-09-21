import type {TraceEvent,Raw} from '../types';
import {text} from './format';
export type Slot='thinking'|'text'|'toolCall'|'toolResult';
export function turnFields(event?:TraceEvent):Record<Slot,string>{
  const fields={thinking:'',text:'',toolCall:'',toolResult:''};
  if(!event)return fields;
  const blocks=event.raw.message?.content??event.raw.content;
  if(Array.isArray(blocks))fields.thinking=blocks.filter((b:Raw)=>b.type==='thinking'||b.thinking||b.reasoning).map((b:Raw)=>text(b.thinking||b.reasoning||b.text)).join('\n\n');
  if(event.kind==='reasoning')fields.thinking=event.text;
  else if(event.kind==='tool_call')fields.toolCall=['tool: '+(event.toolName||'?'),event.toolCallId?'id: '+event.toolCallId:'','input:\n'+text((event.content as Raw)?.input??event.content)].filter(Boolean).join('\n');
  else if(event.kind==='tool_result')fields.toolResult=[event.toolCallId?'tool_use_id: '+event.toolCallId:'','is_error: '+Boolean((event.content as Raw)?.is_error||event.raw.is_error),event.text].filter(Boolean).join('\n');
  else fields.text=event.text;
  return fields;
}
