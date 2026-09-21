import type { Task, TaskState, SessionModel, Conversation } from '../types';
export const emptyTasks = (): TaskState => ({tasks:[],saved:[],history:[],dirty:false,editing:false,source:'auto'});
export function edited(state: TaskState, tasks: Task[]): TaskState {
  return {...state, tasks, history:[...state.history.slice(-49), state.tasks], dirty:true, editing:true, source:state.source === 'manual' ? 'manual' : 'edited', dataset:undefined};
}
export function taskConversations(task: Task, model: SessionModel): Conversation[] {
  const order = model.boundaryIndex;
  const start = order.get(task.startEventId), end = task.endEventId ? order.get(task.endEventId) : model.boundaryOrder.length - 1;
  if (start === undefined || end === undefined) return [];
  return model.conversations.filter(c => {
    const range = model.conversationRanges.get(c.id);
    return range && range[0] <= end && range[1] >= start;
  });
}
export function withBoundary(task: Task, first: Conversation, last: Conversation): Task {
  return {...task,startEventId:first.start,endEventId:last.end};
}
export function assertTaskRanges(tasks: Task[], model: SessionModel) {
  const order = model.boundaryIndex;
  const ranges = tasks.map(t => {
    const start = order.get(t.startEventId), end = t.endEventId ? order.get(t.endEventId) : model.boundaryOrder.length - 1;
    if (start === undefined || end === undefined) throw new Error('Task boundary cannot be aligned / 任务边界无法定位');
    if (start > end) throw new Error('Start must precede end / 起点必须早于终点');
    return {start,end};
  }).sort((a,b) => a.start-b.start);
  for(let i=1;i<ranges.length;i++) if(ranges[i].start <= ranges[i-1].end) throw new Error('Tasks cannot overlap / 任务范围不能重叠');
}
export function datasetPayload(sessionId: string, state: TaskState, download: boolean) {
  if (state.dirty || !state.tasks.length) throw new Error('Confirm the preview before saving / 请先确认任务预览');
  const auto = state.source === 'auto';
  const provenance = {source:state.source,sessionId,saved:true,savedAt:new Date().toISOString()};
  const sourceTrace = {sessionId,eventIds:[...new Set(state.tasks.flatMap(t => [t.startEventId,t.endEventId].filter((id):id is string => Boolean(id))))]};
  const version = auto ? 'task-segmentation-v1' : 'task-trace-overlay-v1';
  return {sessionId,taskSource:auto ? 'taskSegments' : 'activeOverlay',download,includeRawSession:false,includeReqResp:false,
    source:{kind:auto ? 'taskSegments' : 'overlay',sourceSchemaVersion:version,overlayVersion:version,provenance,sourceTrace,
      payload:{sessionId,tasks:state.tasks,schemaVersion:version,provenance,sourceTrace,dirty:false,saved:true}}};
}
