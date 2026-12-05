import {useState} from 'react';
import type {Raw,SessionModel,Translate,Theme,Locale} from '../types';
import {post,useOperation,useResource,apiUrl} from '../core/api';
import {Modal,Notice,JsonTree} from '../components/Common';
import {GraphDiagnosisApp} from './graph/GraphDiagnosisApp';
import './graph/styles.css';
export function ReportDialog({base,session,t,onClose,report,setReport}:{base:string;session:string;t:Translate;onClose:()=>void;report?:Raw;setReport:(report:Raw)=>void}) {
  const [mode,setMode]=useState('yuanxi'),[prompt,setPrompt]=useState('');
  const op=useOperation();
  return <Modal title={t('会话分析报告','Session analysis report')} onClose={()=>{if(!op.busy)onClose();}}>
    <label>{t('报告模式','Report mode')}<select value={mode} onChange={e=>setMode(e.target.value)} disabled={op.busy}><option value="yuanxi">{t('诊断报告','Diagnostic report')}</option><option value="generic">{t('通用报告','General report')}</option></select></label>
    <label>{t('补充要求','Additional instructions')}<textarea value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={op.busy}/></label>
    <Notice loading={op.busy} error={op.error} t={t}/>
    {report&&<div className="notice"><span>{report.summary&&typeof report.summary==='string'?report.summary:t('报告已生成','Report generated')}</span>
      <div className="toolbar"><a className="button" href={apiUrl(base,report.reportUrl)} target="_blank" rel="noopener noreferrer">{t('打开报告','Open report')}</a><a className="button" href={apiUrl(base,report.exportUrl)} download>{t('导出报告','Export report')}</a></div></div>}
    <footer><button disabled={op.busy} className="primary" onClick={()=>op.run(async()=>setReport(await post(base,'/api/analyze',{sessionId:session,mode,customPrompt:prompt})))}>{t('生成报告','Generate report')}</button></footer>
  </Modal>;
}
export function Diagnostics({base,model,t,theme,locale,change,onChange,onSelect}:{base:string;model:SessionModel;t:Translate;theme:Theme;locale:Locale;change:string;onChange:(value:string)=>void;onSelect:(id:string)=>void}) {
  const [draft,setDraft]=useState(change),[feedback,setFeedback]=useState(''),[diagnosis,setDiagnosis]=useState<any>();
  const graph=useResource<any>(base,change?'/api/openspec-graph/'+encodeURIComponent(change):null),op=useOperation();
  return <section className="feature scroll"><div className="toolbar"><h2>{t('证据诊断','Evidence diagnosis')}</h2><input aria-label="OpenSpec change" placeholder="OpenSpec change" value={draft} onChange={e=>setDraft(e.target.value)}/><button onClick={()=>{setDiagnosis(undefined);onChange(draft.trim());}}>{t('加载图','Load graph')}</button></div>
    <Notice {...graph} retry={graph.reload} t={t}/>
    {!change&&<div className="empty">{t('输入与当前会话绑定的 OpenSpec change，查看执行证据图。','Enter the OpenSpec change bound to this session to inspect its evidence graph.')}</div>}
    {graph.data&&<><div className="toolbar"><textarea aria-label={t('诊断反馈','Diagnosis feedback')} placeholder={t('描述期望与实际结果的差异…','Describe the difference between expected and observed behavior…')} value={feedback} onChange={e=>setFeedback(e.target.value)}/><button disabled={op.busy||!feedback.trim()} onClick={()=>op.run(async()=>{const data=await post(base,'/api/openspec-graph-diagnose',{sessionId:model.id,change,feedback});setDiagnosis(data.diagnosis);})}>{t('诊断','Diagnose')}</button></div>
      <Notice loading={op.busy} error={op.error} t={t}/>
      <GraphDiagnosisApp context={{changeName:change,sessionId:model.id,theme,locale,graphPayload:graph.data,feedbackDiagnosis:diagnosis,onNavigate:onSelect}}/></>}
  </section>;
}
