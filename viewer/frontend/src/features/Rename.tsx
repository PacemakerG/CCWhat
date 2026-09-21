import {useState} from 'react';
import type {Translate} from '../types';
import {post,useOperation} from '../core/api';
import {Modal,Notice} from '../components/Common';
export function RenameDialog({base,session,title,t,onClose,onSaved}:{base:string;session:string;title:string;t:Translate;onClose:()=>void;onSaved:(session:string)=>void}){
  const [value,setValue]=useState(title),operation=useOperation();
  return <Modal title={t('重命名会话','Rename session')} onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();void operation.run(async()=>{await post(base,'/api/session/'+encodeURIComponent(session)+'/rename',{title:value});onSaved(session);});}}>
      <input autoFocus value={value} onChange={e=>setValue(e.target.value)} aria-label={t('会话名称','Session title')}/>
      <Notice error={operation.error} loading={operation.busy} t={t}/>
      <footer><button type="button" onClick={onClose}>{t('取消','Cancel')}</button><button className="primary" disabled={!value.trim()||operation.busy}>{t('保存','Save')}</button></footer>
    </form>
  </Modal>;
}
