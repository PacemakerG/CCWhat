// Raw log formats are agent-owned; retain unknown fields when editing boundaries.
export type Raw = Record<string, any>;
export type Locale = 'zh' | 'en';
export type Theme = 'dark' | 'light';
export type Page = 'sessions' | 'tasks' | 'overview' | 'timeline' | 'reqresp' | 'differential' | 'diagnostics' | 'settings';
export interface Route { page: Page; session: string; event: string; date: string; q: string; change: string }
export interface TraceEvent {
  id: string; anchor: string; endAnchor: string; aliases: string[];
  agent: string; role: string; kind: string; text: string; timestamp: string;
  toolName?: string; toolCallId?: string; raw: Raw; content: unknown; usage: Raw;
  conversation: string; messageId?: string;
}
export interface Conversation { id: string; agent: string; title: string; events: TraceEvent[]; start: string; end: string }
export interface SessionModel { id: string; raw: Raw; boundaryOrder: string[]; boundaryIndex: Map<string, number>; conversationRanges: Map<string, [number, number]>; events: TraceEvent[]; byId: Map<string, TraceEvent>; conversations: Conversation[]; byConversation: Map<string, Conversation> }
export interface Task extends Raw { taskId: string; title: string; taskType: string; startEventId: string; endEventId: string | null }
export interface TaskState { tasks: Task[]; saved: Task[]; history: Task[][]; dirty: boolean; editing: boolean; source: 'auto' | 'manual' | 'edited'; dataset?: Raw; segmentation?: Raw }
export type Translate = (zh: string, en: string) => string;
