// @vitest-environment jsdom
import {useState} from 'react';
import {afterEach,beforeAll,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {TasksView} from './TasksView';
import {RequestsView} from './RequestsView';
import {ReportDialog} from './Analysis';
import {SessionView} from './SessionView';
import {buildSession} from '../core/session';
import {emptyTasks} from '../core/tasks';
import type {Raw} from '../types';
const t=(zh:string,en:string)=>en;
const model=buildSession({sessionId:'session-test',agent:'codex',events:[
  {id:'e1',role:'user',kind:'message',content:'First task'},{id:'e2',role:'assistant',kind:'message',content:'Answer'},
  {id:'e3',role:'user',kind:'message',content:'Second task'},{id:'e4',role:'assistant',kind:'reasoning',content:'Hidden reasoning'},
]});
beforeAll(()=>{vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('creates a manual task, keeps it unsaved, then confirms the preview',()=>{
  function Wrapper(){const [state,setState]=useState(emptyTasks());return <TasksView model={model} state={state} update={setState} base="" t={t} confirm={async()=>true} onSelect={()=>{}}/>;}
  render(<Wrapper/>);
  fireEvent.click(screen.getByText('Create / edit'));
  fireEvent.change(screen.getByLabelText('Start / split point'),{target:{value:'e1'}});
  fireEvent.click(screen.getByText('Create task'));
  expect(screen.getByText('Unconfirmed edits')).toBeTruthy();
  expect((screen.getByText('Save Dataset') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Confirm preview'));
  expect(screen.getByText('Memory preview')).toBeTruthy();
  expect((screen.getByText('Save Dataset') as HTMLButtonElement).disabled).toBe(false);
});
it('auto-reveals a selected reasoning event in the default projection',()=>{
  const onSelect=vi.fn();
  render(<SessionView model={model} tasks={emptyTasks()} selected="e4" onSelect={onSelect} t={t}/>);
  fireEvent.click(screen.getByText('Hidden reasoning'));expect(onSelect).toHaveBeenCalledWith('e4');
});
it('submits the exact edited text path, sends once, and preserves current-session date',async()=>{
  const record={_record_key:'s/2026-06-01/1',_can_replay:true,_edit_targets:[{path:['messages',0,'content'],role:'user',text:'old'}],request:{method:'POST',url:'https://example.test',body:'{}'},response:{body:'answer'}};
  const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
    const data=url.includes('/req-resp/sessions')?{sessions:[{id:model.id,dates:['2026-06-01']}]}:url.includes('/req-resp/records')?{records:[record]}:url.includes('/replay/status')?{hasReplay:false}:url==='/api/replay/session'?{ok:true,sessionId:'replay'}:{ok:true,result:{content:'replayed'},appliedEdits:[]};
    return {ok:true,status:200,json:async()=>data} as Response;
  });
  vi.stubGlobal('fetch',fetcher);
  render(<RequestsView base="" session={model.id} date="" q="" t={t} onDate={()=>{}}/>);
  await waitFor(()=>expect(screen.getByText('Edit & replay')).toBeTruthy());
  fireEvent.click(screen.getByText('Edit & replay'));
  fireEvent.change(screen.getByRole('textbox',{name:/user/}),{target:{value:'new'}});
  fireEvent.click(screen.getByText('Send edited'));fireEvent.click(screen.getByText('Send edited'));
  await waitFor(()=>expect(fetcher.mock.calls.filter(([url])=>url==='/api/replay/send')).toHaveLength(1));
  const call=fetcher.mock.calls.find(([url])=>url==='/api/replay/send')!;
  expect(JSON.parse(String(call[1]?.body))).toEqual({sessionId:'replay',edits:[{path:['messages',0,'content'],editedText:'new'}]});
  expect(fetcher.mock.calls.some(([url])=>url.includes('session=session-test')&&url.includes('date=2026-06-01'))).toBe(true);
});
it('generates and exports reports using returned URLs, without legacy status requests',async()=>{
  const fetcher=vi.fn(async()=>({ok:true,status:200,json:async()=>({ok:true,reportUrl:'/api/analysis-report/r1',exportUrl:'/api/analysis-report/r1/export'})} as Response));
  vi.stubGlobal('fetch',fetcher);
  function Wrapper(){const [report,setReport]=useState<Raw>();return <ReportDialog base="" session="session-test" t={t} report={report} setReport={setReport} onClose={()=>{}}/>;}
  render(<Wrapper/>);fireEvent.click(screen.getByText('Generate report'));
  await waitFor(()=>expect(screen.getByText('Open report')).toBeTruthy());
  expect(fetcher).toHaveBeenCalledWith('/api/analyze',expect.objectContaining({method:'POST'}));
  expect(screen.getByText('Export report').getAttribute('href')).toBe('/api/analysis-report/r1/export');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
