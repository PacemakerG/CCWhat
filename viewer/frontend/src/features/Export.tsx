import {useState} from 'react';
import type {Raw,Translate} from '../types';
import {apiUrl,useOperation} from '../core/api';
import {download} from '../core/format';
import {Modal,Notice} from '../components/Common';
export function ExportDialog({base,session,sessions,t,onClose}:{base:string;session:string;sessions:Raw[];t:Translate;onClose:()=>void}) {
  const [chosen,setChosen]=useState([session]),[include,setInclude]=useState(['claudeLogs','subagentLogs','reqResp']),[filename,setFilename]=useState('');
  const op=useOperation();
  return <Modal title={t('导出会话证据','Export session evidence')} onClose={onClose}>
    <div className="export-sessions">{sessions.map(s=><label key={s.id}><input type="checkbox" checked={chosen.includes(s.id)} onChange={e=>setChosen(e.target.checked?[...chosen,s.id]:chosen.filter(id=>id!==s.id))}/>{s.title||s.displayName||s.id}</label>)}</div>
    <div className="toolbar">{[['claudeLogs','会话日志','Session logs'],['subagentLogs','子 Agent 日志','Subagent logs'],['reqResp','请求与响应','Requests & responses']].map(([key,zh,en])=><label key={key}><input type="checkbox" checked={include.includes(key)} onChange={e=>setInclude(e.target.checked?[...include,key]:include.filter(v=>v!==key))}/>{t(zh,en)}</label>)}</div>
    <label>{t('文件名（留空自动生成）','Filename (automatic if empty)')}<input value={filename} onChange={e=>setFilename(e.target.value)}/></label>
    <Notice loading={op.busy} error={op.error} t={t}/>
    <footer><button className="primary" disabled={op.busy||!chosen.length||!include.length} onClick={()=>op.run(async()=>{
      const response=await fetch(apiUrl(base,'/api/export?'+new URLSearchParams({sessions:chosen.join(','),include:include.join(','),...(filename?{filename}: {})})));
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'HTTP '+response.status);}
      const blob=await response.blob(),url=URL.createObjectURL(blob);
      const header=response.headers.get('content-disposition')||'';
      download(url,filename||header.match(/filename="([^"]+)"/)?.[1]||'ccwhat-export.tar.gz');
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    })}>{t('下载压缩包','Download archive')}</button></footer>
  </Modal>;
}
