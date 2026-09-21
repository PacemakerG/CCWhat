import {useEffect,useState} from 'react';
import type {DiffLine} from '../core/diff';
import type {Translate} from '../types';
import {VirtualList} from './VirtualList';
import {Notice} from './Common';
export function TextDiff({before,after,t}:{before:string;after:string;t:Translate}){
  const [state,setState]=useState<{lines:DiffLine[];loading:boolean;error?:string}>({lines:[],loading:true});
  useEffect(()=>{
    const worker=new Worker(new URL('../core/diff.worker.ts',import.meta.url),{type:'module'});
    setState({lines:[],loading:true});
    worker.onmessage=e=>setState({lines:e.data.lines||[],loading:false,error:e.data.error});
    worker.onerror=e=>setState({lines:[],loading:false,error:e.message});
    worker.postMessage({id:1,before,after});
    return()=>worker.terminate();
  },[before,after]);
  return <><Notice {...state} t={t}/>
    {!state.loading&&!state.lines.length&&<div className="empty">{t('此字段两侧均为空','Both sides of this field are empty')}</div>}
    {!state.loading&&<VirtualList items={state.lines} rowHeight={28} label="Diff" render={line=><div className={'diff-line '+line.status}><span>{line.oldLine}</span><span>{line.newLine}</span><b>{line.status==='added'?'+':line.status==='removed'?'−':' '}</b><code>{line.text||' '}</code></div>}/>}
  </>;
}
