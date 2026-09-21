import type { Raw, SessionModel, TraceEvent, Conversation } from '../types';
import { text } from './format';
import { startsConversation } from './conversations';
export function buildSession(raw: Raw): SessionModel {
  const events: TraceEvent[] = [];
  const byId = new Map<string, TraceEvent>();
  const conversations: Conversation[] = [];
  const current = new Map<string, Conversation>();
  const add = (event: TraceEvent, isRoot = event.role === 'user' && event.kind === 'message') => {
    let conv = current.get(event.agent);
    if (!conv || isRoot) {
      conv = {id: event.id, agent: event.agent, title: event.text.slice(0,120) || event.kind, events: [], start: event.anchor, end: event.endAnchor};
      conversations.push(conv); current.set(event.agent, conv);
    }
    event.conversation = conv.id; conv.events.push(event); conv.end = event.endAnchor;
    events.push(event);
    if(event.toolCallId)byId.set(event.kind+':'+event.toolCallId,event);
    for (const id of [event.id, ...event.aliases]) if (id && !byId.has(id)) byId.set(id, event);
    // Dataset anchors select their exact tool block; raw-entry aliases select the first.
    if (!byId.has(event.anchor)) byId.set(event.anchor, event);
  };
  if (raw.main?.length) {
    const groups = [{agent: 'main', entries: raw.main}, ...(raw.subagents || []).map((s: Raw) => ({agent:String(s.agentId), entries:s.entries || []}))];
    for (const group of groups) for (const [index, entry] of group.entries.entries()) {
      const prefix = group.agent === 'main' ? 'main' : 'agent-' + group.agent;
      const base = prefix + ':' + (entry._fileLine ?? index + 1);
      const content = entry.content || entry.message?.content || '';
      const blocks: Raw[] = Array.isArray(content) ? content : [{type:'text', text: text(content)}];
      const calls = blocks.filter(b => b.type === 'tool_use');
      const results = blocks.filter(b => b.type === 'tool_result');
      const primary = entry.type === 'assistant' && calls.length ? calls : entry.type === 'user' && results.length === blocks.length ? results : [];
      const anchors = primary.length ? primary.map((_, i) => base + (primary.length > 1 ? ':' + (i + 1) : '')) : [base];
      const newConversation = startsConversation(entry, current.get(group.agent));
      blocks.forEach((block, blockIndex) => {
        const primaryIndex = primary.indexOf(block);
        const anchor = primaryIndex >= 0 ? anchors[primaryIndex] : anchors[0];
        const kind = block.type === 'tool_use' ? 'tool_call' : block.type === 'tool_result' || entry.type === 'tool' ? 'tool_result' : block.type === 'thinking' ? 'reasoning' : entry.type === 'user' || entry.type === 'assistant' ? 'message' : entry.type || 'system';
        const id = base + '#content:' + blockIndex;
        const event: TraceEvent = {id, anchor, endAnchor:anchors.at(-1)!, aliases:[base, entry.uuid, entry.message?.id, block.id, block.tool_use_id].filter(Boolean),
          agent:group.agent, role:entry.type || 'system', kind, text:text(block.input ?? block), timestamp:entry.timestamp || '',
          toolName:block.name, toolCallId:block.id || block.tool_use_id, content:block, raw:entry, usage:entry.message?.usage || {},
          conversation:'', messageId:entry.message?.id};
        add(event, blockIndex === 0 && newConversation);
        // Keep boundary anchors mapped to the matching block, not subsequent prose.
        if (primaryIndex < 0 && primary.length) { byId.delete(anchor); byId.delete(event.endAnchor); }
      });
      primary.forEach((block, i) => {
        const found = byId.get(base + '#content:' + blocks.indexOf(block));
        if (found) byId.set(anchors[i], found);
      });
    }
    // Search uses normalized API IDs. Map those back to stable raw references.
    for (const normalized of raw.events || []) {
      const ref = normalized.raw || {};
      const match = byId.get(normalized.kind+':'+normalized.toolCallId) || byId.get(ref.uuid) || byId.get(ref.message?.id);
      if (match) byId.set(normalized.id, match);
    }
  } else for (const event of raw.events || []) {
    add({id:event.id, anchor:event.id, endAnchor:event.id, aliases:[], agent:event.agentId || 'main', role:event.role || '', kind:event.kind || 'unknown',
      text:text(event.content) || event.summary || '', timestamp:event.timestamp || '', toolName:event.toolName, toolCallId:event.toolCallId,
      raw:event.raw || event, content:event.content, usage:event.usage || {}, conversation:''});
  }
  for (const turn of raw.turns || []) {
    const first = byId.get(turn.events?.[0]?.id);
    if (first) byId.set(turn.id, first);
  }
  const boundaryOrder: string[] = raw.taskEventIds || [...new Set(events.map(e => e.anchor))];
  const boundaryIndex = new Map(boundaryOrder.map((id,index) => [id,index]));
  const conversationRanges = new Map<string, [number,number]>();
  for (const conversation of conversations) {
    const positions = conversation.events.map(event => boundaryIndex.get(event.anchor)).filter((position):position is number => position !== undefined);
    if (positions.length) {
      const first = positions.reduce((a,b)=>Math.min(a,b)), last = positions.reduce((a,b)=>Math.max(a,b));
      conversation.start=boundaryOrder[first]; conversation.end=boundaryOrder[last];
      conversationRanges.set(conversation.id,[first,last]);
    }
  }
  return {id:raw.sessionId, raw, boundaryOrder, boundaryIndex, conversationRanges, events, byId, conversations, byConversation:new Map(conversations.map(c => [c.id,c]))};
}
export function resolveEvent(model: SessionModel, id: string): TraceEvent | undefined {
  return model.byId.get(id) || model.byId.get(id.replace(/#content:\d+$/, ''));
}
