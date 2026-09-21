import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import type {Locale,Theme,Raw,Route,Page,TaskState} from './types';
import {parseRoute,routeHash} from './core/route';
import {useResource} from './core/api';
import {buildSession,resolveEvent} from './core/session';
import {emptyTasks} from './core/tasks';
import {Notice,JsonTree,useConfirm} from './components/Common';
import {Inspector} from './components/Inspector';
import {SessionView} from './features/SessionView';
import {TasksView} from './features/TasksView';
import {Search} from './features/Search';
import {RenameDialog} from './features/Rename';
import {ExportDialog} from './features/Export';
const RequestsView=lazy(()=>import('./features/RequestsView').then(m=>({default:m.RequestsView})));
const DiffView=lazy(()=>import('./features/DiffView').then(m=>({default:m.DiffView})));
const Timeline=lazy(()=>import('./features/Timeline').then(m=>({default:m.Timeline})));
const Diagnostics=lazy(()=>import('./features/Analysis').then(m=>({default:m.Diagnostics})));
const ReportDialog=lazy(()=>import('./features/Analysis').then(m=>({default:m.ReportDialog})));
function preference(key:string,fallback:string){try{return localStorage.getItem(key)||fallback;}catch{return fallback;}}
const pages:[Page,string,string,string][]=[
  ['sessions','▤','会话轨迹','Session'],['tasks','✓','任务','Tasks'],['overview','◫','概览','Overview'],['timeline','↔','时间线','Timeline'],
  ['reqresp','⇄','请求与响应','Req / Resp'],['differential','±','差异比较','Diff'],['diagnostics','⌘','证据诊断','Diagnostics'],['settings','⚙','设置','Settings']
];
export default function App() {
  const [route,setRoute]=useState(()=>parseRoute(location)),[base,setBase]=useState(''),[baseDraft,setBaseDraft]=useState('');
  const [theme,setTheme]=useState<Theme>(()=>preference('ccwhat-theme',matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')==='dark'?'dark':'light');
  const [locale,setLocale]=useState<Locale>(()=>preference('ccwhat-locale','zh')==='en'?'en':'zh');
  const t=useCallback((zh:string,en:string)=>locale==='zh'?zh:en,[locale]);
  const {confirm,dialog}=useConfirm(t);
  const [tasks,setTasks]=useState<Record<string,TaskState>>({}),[reports,setReports]=useState<Record<string,Raw>>({});
  const [project,setProject]=useState(''),[modal,setModal]=useState('');
  const [navOpen,setNavOpen]=useState(false),[width,setWidth]=useState(400),[notice,setNotice]=useState('');
  const projects=useResource<Raw[]>(base,'/api/projects'),recording=useResource<Raw>(base,'/api/recording/status');
  const session=useResource<Raw>(base,route.session?'/api/session/'+encodeURIComponent(route.session):null);
  const model=useMemo(()=>session.data?buildSession(session.data):null,[session.data]);
  const taskState=tasks[route.session]||emptyTasks();
  const selected=model&&route.event?resolveEvent(model,route.event):undefined;
  const latest=useRef({route,tasks});latest.current={route,tasks};
  const navigate=async(next:Partial<Route>)=>{
    const value={...route,...next};
    if(value.session!==route.session&&taskState.dirty&&!await confirm(t('当前会话有未确认修改，切换后仍保留在内存中。继续？','This session has unconfirmed edits, retained in memory. Switch?')))return;
    location.hash=routeHash(value);setNavOpen(false);setNotice('');
  };
  useEffect(()=>{
    if(!location.hash)history.replaceState(null,'',location.pathname+routeHash(route));
    const change=()=>{setRoute(parseRoute(location));setModal('');setNotice('');};
    window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);
  },[]);
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(Object.values(latest.current.tasks).some(s=>s.dirty)){e.preventDefault();e.returnValue='';}};
    const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key==='k'){e.preventDefault();setModal('search');}if(e.key==='Escape'&&!(document.activeElement?.closest('dialog')))void navigate({event:''});};
    window.addEventListener('beforeunload',warn);window.addEventListener('keydown',key);
    return()=>{window.removeEventListener('beforeunload',warn);window.removeEventListener('keydown',key);};
  },[route,taskState.dirty]);
  useEffect(()=>{
    document.documentElement.dataset.theme=theme;document.documentElement.lang=locale==='zh'?'zh-CN':'en';
    try{localStorage.setItem('ccwhat-theme',theme);localStorage.setItem('ccwhat-locale',locale);}catch{}
  },[theme,locale]);
  useEffect(()=>{
    const listener=(event:StorageEvent)=>{if(event.key==='ccwhat-theme')setTheme(event.newValue==='dark'?'dark':'light');if(event.key==='ccwhat-locale')setLocale(event.newValue==='en'?'en':'zh');};
    window.addEventListener('storage',listener);return()=>window.removeEventListener('storage',listener);
  },[]);
  const allSessions=useMemo(()=> (projects.data||[]).flatMap(p=>(p.sessions||[]).map((s:Raw|string)=>typeof s==='string'?{id:s,projectDir:p.projectDir}:{...s,id:s.id||s.sessionId,projectDir:p.projectDir})),[projects.data]);
  const selectedProject=allSessions.find(s=>s.id===route.session)?.projectDir||project||(projects.data?.[0]?.projectDir||'');
  const sessions=allSessions.filter(s=>s.projectDir===selectedProject);
  const selectedSession=allSessions.find(s=>s.id===route.session);
  const onSelect=(id:string)=>{
    const found=model?resolveEvent(model,id):undefined;
    if(!found){setNotice(t('该证据无法在当前会话中定位。','This evidence could not be located in the current session.'));return;}
    void navigate({page:'sessions',event:found.id});
  };
  const updateTasks=(state:TaskState)=>setTasks(previous=>({...previous,[route.session]:state}));
  const beginResize=(event:React.PointerEvent<HTMLDivElement>)=>{
    event.currentTarget.setPointerCapture(event.pointerId);
    const start=event.clientX,initial=width;
    const move=(e:PointerEvent)=>setWidth(Math.max(280,Math.min(700,initial+start-e.clientX)));
    const element=event.currentTarget;element.addEventListener('pointermove',move);element.addEventListener('pointerup',()=>{element.removeEventListener('pointermove',move);}, {once:true});
    element.addEventListener('pointercancel',()=>element.removeEventListener('pointermove',move),{once:true});
  };
  return <div className="workbench" style={{'--inspector-width':width+'px'} as CSSProperties}>
    <header className="topbar"><button className="nav-toggle" onClick={()=>setNavOpen(v=>!v)} aria-label={t('导航','Navigation')}>☰</button>
      <a className="brand" href="#/sessions"><span className="brand-mark">c</span>ccwhat<span className="agent-pill">{model?.raw.agent||'AgentLens'}</span></a>
      <select aria-label={t('项目','Project')} title={selectedProject} value={selectedProject} onChange={e=>{setProject(e.target.value);void navigate({session:'',event:''});}}><option value="">{t('选择项目','Select project')}</option>{projects.data?.map(p=><option key={p.projectDir} value={p.projectDir}>{p.projectDir}</option>)}</select>
      <select aria-label="Session" value={route.session} onChange={e=>void navigate({session:e.target.value,event:'',date:''})}><option value="">{t('选择会话','Select session')}</option>{route.session&&!sessions.some(s=>s.id===route.session)&&<option value={route.session}>{route.session}</option>}{sessions.map(s=><option key={s.id} value={s.id}>{s.title||s.displayName||s.id}</option>)}</select>
      <button className="search-trigger" onClick={()=>setModal('search')}>{t('搜索任务、事件与证据…','Search tasks, events, evidence…')}<kbd>Ctrl K</kbd></button>
      <span className={'recording '+(recording.data?.configValid?'ready':'')} title={recording.error||t('录制配置状态，不代表当前流量','Recording configuration; not live traffic')}>● {recording.loading?'…':recording.data?.configValid?t('录制配置就绪','Recording configured'):t('录制未配置','Not configured')}</span>
      <button title={t('刷新项目与录制状态','Refresh projects and recording status')} onClick={()=>{projects.reload();recording.reload();}}>↻</button>
      <button aria-label={t('切换主题','Toggle theme')} onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?'☀':'☾'}</button>
      <button onClick={()=>setLocale(locale==='zh'?'en':'zh')}>{locale==='zh'?'EN':'中文'}</button>
    </header>
    <div className="app-body"><nav className={'sidebar '+(navOpen?'open':'')} aria-label={t('主导航','Main navigation')}>
      <div className="eyebrow">{t('工作空间','WORKSPACE')}</div>{pages.map(([page,icon,zh,en],index)=><button key={page} className={(route.page===page?'active ':'')+(index===7?'settings-link':'')} onClick={()=>void navigate({page})}><span>{icon}</span>{t(zh,en)}{page==='tasks'&&taskState.tasks.length>0&&<small>{taskState.tasks.length}</small>}</button>)}
      <div className="sidebar-foot">LOCAL OBSERVABILITY<br/><span>Session → Task → Evidence</span></div>
    </nav>
    <main><div className="session-bar"><div><span className="eyebrow">{t('当前会话','CURRENT SESSION')}</span><h1>{model?.raw.title||selectedSession?.title||selectedSession?.displayName||route.session||t('选择一个会话开始','Choose a session to begin')}</h1></div>
      {route.session&&<div className="toolbar"><button disabled={!model} onClick={()=>session.reload()}>{t('刷新','Refresh')}</button><button disabled={!model} onClick={()=>setModal('report')}>{t('分析报告','Analyze')}</button><button disabled={!model} onClick={()=>setModal('export')}>{t('导出','Export')}</button>
        {(model?.raw.canRenameSession||selectedSession?.canRenameSession)&&<button onClick={()=>{setModal('rename');}}>{t('重命名','Rename')}</button>}</div>}
    </div>
    <Notice error={projects.error} retry={projects.reload} t={t}/>
    {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
    {route.event&&model&&!selected&&<div className="notice">{t('链接中的事件已不可用，仍可浏览当前会话。','The linked event is unavailable; the session remains accessible.')}</div>}
    <div className="workspace-content">
      <div className="main-view"><Suspense fallback={<Notice loading t={t}/>}>
      {route.page==='settings'?<section className="feature scroll"><h2>{t('设置','Settings')}</h2><div className="card"><h3>API URL</h3><form className="toolbar" onSubmit={e=>{e.preventDefault();try{const url=baseDraft?new URL(baseDraft):null;if(url&&!['http:','https:'].includes(url.protocol))throw new Error();setBase(url?url.href.replace(/\/$/,''):'');setNotice('');}catch{setNotice(t('请输入有效的 HTTP(S) 地址','Enter a valid HTTP(S) URL'));}}}><input aria-label="API URL" type="url" value={baseDraft} placeholder={location.origin} onChange={e=>setBaseDraft(e.target.value)}/><button>{t('应用','Apply')}</button></form></div><div className="card"><h3>{t('录制状态','Recording status')}</h3><Notice {...recording} retry={recording.reload} t={t}/><JsonTree value={recording.data}/></div></section>:
      !route.session?<div className="welcome"><span className="eyebrow">CCWHAT WORKBENCH</span><h2>{t('每一步，都有迹可循。','Every step, backed by evidence.')}</h2><p>{t('选择项目与会话，查看 Agent 的执行轨迹、工具调用和模型请求。','Choose a project and session to explore the agent trace, tools and model requests.')}</p><div className="welcome-grid"><div>01<br/>{t('浏览轨迹','Explore the trace')}</div><div>02<br/>{t('整理任务','Organize tasks')}</div><div>03<br/>{t('检查证据','Inspect evidence')}</div></div></div>:
      session.loading||session.error?<Notice {...session} retry={session.reload} t={t}/>:
      model?<>
        {route.page==='sessions'&&<SessionView key={model.id} model={model} t={t} tasks={taskState} selected={selected?.id||''} onSelect={onSelect}/>}
        {route.page==='tasks'&&<TasksView key={model.id} base={base} model={model} state={taskState} update={updateTasks} t={t} confirm={confirm} onSelect={onSelect}/>}
        {route.page==='overview'&&<section className="feature scroll"><h2>{t('会话概览','Session overview')}</h2><div className="stats">{[[model.events.length,t('事件','Events')],[model.conversations.length,t('对话','Conversations')],[taskState.tasks.length,t('任务','Tasks')],[new Set(model.events.map(e=>e.agent)).size,'Agents']].map(([value,label])=><div className="card" key={label}><strong>{value}</strong><span>{label}</span></div>)}</div><div className="card"><h3>{t('工具与用量','Tools & usage')}</h3><JsonTree value={[...new Set(model.events.map(e=>e.toolName).filter(Boolean))]} name={t('调用工具','Tools called')}/><JsonTree value={model.raw.meta||model.raw.usage||{}} name={t('元数据','Metadata')}/></div></section>}
        {route.page==='timeline'&&<Timeline key={model.id} base={base} model={model} t={t} onSelect={onSelect}/>}
        {route.page==='reqresp'&&<RequestsView key={model.id} base={base} session={model.id} date={route.date} q={route.q} t={t} onDate={date=>void navigate({date})}/>}
        {route.page==='differential'&&<DiffView key={model.id} model={model} selected={selected?.id||''} t={t}/>}
        {route.page==='diagnostics'&&<Diagnostics key={model.id+route.change} base={base} model={model} t={t} theme={theme} locale={locale} change={route.change} onChange={change=>void navigate({change})} onSelect={onSelect}/>}
      </>:null}
      </Suspense></div>
      {selected&&route.page==='sessions'&&<><div className="splitter" role="separator" aria-label={t('调整证据面板宽度','Resize inspector')} aria-orientation="vertical" aria-valuenow={width} tabIndex={0} onPointerDown={beginResize} onKeyDown={e=>{if(e.key==='ArrowLeft')setWidth(w=>Math.min(700,w+20));if(e.key==='ArrowRight')setWidth(w=>Math.max(280,w-20));}}/><Inspector key={selected.id} event={selected} base={base} session={route.session} t={t} onClose={()=>void navigate({event:''})} onRequests={()=>void navigate({page:'reqresp'})}/></>}
    </div>
    <footer className="statusbar"><span>{model?model.raw.agent+' · '+model.events.length+' '+t('事件','events'):t('本地会话查看器','Local session viewer')}</span><span>{taskState.dirty?t('● 未确认的任务编辑','● Unconfirmed task edits'):t('原始事件只读','Raw events are read-only')}</span></footer>
    </main></div>
    {dialog}
    {modal==='search'&&<Search base={base} session={route.session} project={selectedProject} initialQuery={route.q} t={t} tasks={tasks} onClose={()=>setModal('')} onNavigate={(session,event)=>void navigate({session,event,page:'sessions'})}/>}
    {modal==='export'&&<ExportDialog base={base} session={route.session} sessions={sessions} t={t} onClose={()=>setModal('')}/>}
    {modal==='report'&&<Suspense fallback={null}><ReportDialog key={route.session} base={base} session={route.session} t={t} report={reports[route.session]} setReport={report=>setReports(old=>({...old,[route.session]:report}))} onClose={()=>setModal('')}/></Suspense>}
    {modal==='rename'&&<RenameDialog key={route.session} base={base} session={route.session} title={model?.raw.title||selectedSession?.title||''} t={t} onClose={()=>setModal('')} onSaved={sid=>{projects.reload();if(latest.current.route.session===sid){setModal('');session.reload();}}}/>}
  </div>;
}
