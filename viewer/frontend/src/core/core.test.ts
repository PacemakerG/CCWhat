import {describe,it,expect} from 'vitest';
import {lineDiff} from './diff';
import {parseRoute,routeHash} from './route';
import {buildSession,resolveEvent} from './session';
import {assertTaskRanges,datasetPayload,edited,emptyTasks} from './tasks';
import {mergeSearchResults} from './search';
import {turnFields} from './turnFields';
const fixture={sessionId:'session-test',agent:'claude',main:[
  {type:'user',_fileLine:7,uuid:'user-uuid',message:{content:[{type:'text',text:'Fix bug'},{type:'text',text:'Keep API'}]}},
  {type:'assistant',_fileLine:8,uuid:'assistant-uuid',message:{id:'message-id',content:[{type:'thinking',thinking:'reason <x>'},{type:'tool_use',id:'tool-a',name:'Read',input:{path:'a.ts'}},{type:'tool_use',id:'tool-b',name:'Read',input:{path:'b.ts'}}]}},
  {type:'user',_fileLine:9,message:{content:[{type:'tool_result',tool_use_id:'tool-a',content:'A'},{type:'tool_result',tool_use_id:'tool-b',content:'B'}]}},
  {type:'user',_fileLine:10,message:{content:'Next request'}},
],subagents:[{agentId:'child',entries:[{type:'user',_fileLine:3,message:{content:'Delegated work'}}]}]};
describe('ordered line diff',()=>{
  it.each([['',''],['','a'],['a',''],['  a\n','a\n'],['a\na\nb','a\nb\na'],['a\nb','b\na'],['a\n','a']])('reconstructs both sides: %s / %s',(oldText,newText)=>{
    const lines=lineDiff(oldText,newText);
    expect(lines.filter(l=>l.status!=='added').map(l=>l.text)).toEqual(oldText===''?[]:oldText.split('\n'));
    expect(lines.filter(l=>l.status!=='removed').map(l=>l.text)).toEqual(newText===''?[]:newText.split('\n'));
  });
  it('does not discard whitespace differences',()=>expect(lineDiff(' a','a').map(l=>l.status)).toEqual(['removed','added']));
  it('handles ten thousand lines',()=>{const before=Array.from({length:10000},(_,i)=>'line '+i).join('\n');const lines=lineDiff(before,before+'\nnew');expect(lines.at(-1)).toMatchObject({status:'added',text:'new'});});
});
describe('legacy routes',()=>{
  it.each([
    ['/req-resp.html','?session=abc&date=2026-06-01&q=hello','reqresp'],
    ['/session-gantt.html','?sessionId=abc','timeline'],
    ['/claude-log.html','?session=abc','sessions'],
  ])('preserves %s',(pathname,search,page)=>expect(parseRoute({pathname,search,hash:''})).toMatchObject({page,session:'abc'}));
  it('hash overrides query and roundtrips Unicode',()=>{
    const route=parseRoute({pathname:'/index.html',search:'?session=old',hash:'#/tasks?session=new&event=main%3A7&q=测试'});
    expect(parseRoute({pathname:'/',search:'',hash:routeHash(route)})).toEqual(route);
  });
  it('unknown pages fall back to sessions',()=>expect(parseRoute({pathname:'/',search:'',hash:'#/bad'}).page).toBe('sessions'));
});
describe('session identity and conversation projection',()=>{
  it('retains multiple user blocks in one conversation and tool results in the same conversation',()=>{
    const model=buildSession(fixture);
    expect(model.conversations).toHaveLength(3);
    expect(model.conversations[0].events).toHaveLength(7);
    expect(resolveEvent(model,'main:8:1')?.toolCallId).toBe('tool-a');
    expect(resolveEvent(model,'main:8:2')?.toolCallId).toBe('tool-b');
    expect(resolveEvent(model,'agent-child:3')?.text).toBe('Delegated work');
    expect(resolveEvent(model,'assistant-uuid')?.raw.uuid).toBe('assistant-uuid');
  });
  it('retains normalized event IDs for Codex and OpenCode',()=>{
    for(const agent of ['codex','opencode']){
      const model=buildSession({sessionId:'s',agent,events:[{id:'event-a',role:'user',kind:'message',content:'Ask'},{id:'event-b',role:'assistant',kind:'reasoning',content:'Full reasoning'}]});
      expect(resolveEvent(model,'event-b')?.text).toBe('Full reasoning');expect(model.conversations).toHaveLength(1);
    }
  });
  it('does not split system injections or duplicate user requests',()=>{
    const model=buildSession({sessionId:'s',main:[
      {type:'user',message:{content:'Request'}},{type:'user',message:{content:'Request'}},
      {type:'user',isMeta:true,message:{content:'Injected'}},{type:'user',message:{content:[{type:'text',text:'<system-reminder>ignore'}]}},
      {type:'assistant',message:{content:'Answer'}},{type:'user',message:{content:'Request'}},
    ]});
    expect(model.conversations).toHaveLength(2);
  });
  it('keeps four diff slots and full tool input without metadata noise',()=>{
    const model=buildSession(fixture),event=resolveEvent(model,'main:8:2')!;
    const fields=turnFields(event);
    expect(fields.thinking).toBe('reason <x>');
    expect(fields.toolCall).toContain('b.ts');expect(fields.text).toBe('');expect(fields.toolResult).toBe('');
    expect(fields.toolCall).not.toContain('timestamp');
  });
});
describe('task memory and Dataset contract',()=>{
  const task={taskId:'task-1',title:'Fix',taskType:'unknown',startEventId:'main:7',endEventId:'main:9:2'};
  it('rejects dirty previews and preserves source versions and provenance',()=>{
    const state=edited(emptyTasks(),[task]);
    expect(()=>datasetPayload('s',state,false)).toThrow();
    const payload=datasetPayload('s',{...state,dirty:false},true);
    expect(payload).toMatchObject({taskSource:'activeOverlay',includeRawSession:false,includeReqResp:false,source:{overlayVersion:'task-trace-overlay-v1',provenance:{sessionId:'s',saved:true}}});
    expect(payload.source.sourceTrace.eventIds).toEqual(['main:7','main:9:2']);
  });
  it('retains the original state for undo without mutation',()=>{
    const original={...emptyTasks(),tasks:[task],saved:[task]};
    const next=edited(original,[{...task,title:'Changed'}]);
    expect(original.tasks[0].title).toBe('Fix');expect(next.history[0]).toBe(original.tasks);
  });
  it('uses backend boundary order for subagent interleaving',()=>{
    const model=buildSession({...fixture,taskEventIds:['main:7','main:8:1','agent-child:3','main:8:2','main:9:1','main:9:2','main:10']});
    expect(()=>assertTaskRanges([task],model)).not.toThrow();
    expect(()=>assertTaskRanges([task,{...task,taskId:'task-2',startEventId:'agent-child:3',endEventId:'agent-child:3'}],model)).toThrow(/overlap/);
    expect(()=>assertTaskRanges([{...task,startEventId:'missing'}],model)).toThrow(/aligned/);
  });
  it('keeps automatic segmentation source distinct',()=>{
    expect(datasetPayload('s',{...emptyTasks(),tasks:[task]},false).source.sourceSchemaVersion).toBe('task-segmentation-v1');
  });
});
it('deduplicates search results across saved and local tasks',()=>{
  const task={type:'task',taskId:'t1',sessionId:'s',eventId:'e'};
  expect(mergeSearchResults([task],[{...task,snippet:'local'}])).toHaveLength(1);
  expect(mergeSearchResults([task],[{...task,sessionId:'other'}])).toHaveLength(2);
});
