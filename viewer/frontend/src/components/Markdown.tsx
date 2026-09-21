import {useEffect,useId,useRef,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {Copy} from './Common';
import type {Translate} from '../types';
function Diagram({source}:{source:string}) {
  const ref=useRef<HTMLDivElement>(null), id=useId().replace(/[^a-zA-Z0-9]/g,'');
  const [error,setError]=useState('');
  useEffect(()=>{let active=true;
    import('mermaid').then(async({default:mermaid})=>{
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true});
      const result=await mermaid.render('diagram'+id,source);
      if(active&&ref.current)ref.current.innerHTML=result.svg;
    }).catch(e=>{if(active)setError(String(e));});
    return()=>{active=false;};
  },[source,id]);
  return error?<pre>{source}</pre>:<div ref={ref} className="diagram"/>;
}
function Code({source,language,t}:{source:string;language:string;t:Translate}) {
  const ref=useRef<HTMLElement>(null), [diagram,setDiagram]=useState(false);
  useEffect(()=>{let active=true;
    if(language&&language!=='mermaid')import('highlight.js').then(({default:hljs})=>{
      if(active&&ref.current&&hljs.getLanguage(language))ref.current.innerHTML=hljs.highlight(source,{language,ignoreIllegals:true}).value;
    });
    return()=>{active=false;};
  },[source,language]);
  return <div className="code-block"><div className="toolbar"><span className="muted">{language||'text'}</span><Copy value={source} t={t}/>{language==='mermaid'&&<button onClick={()=>setDiagram(v=>!v)}>{t('图表 / 源码','Diagram / source')}</button>}</div>
    {diagram?<Diagram source={source}/>:<pre><code ref={ref}>{source}</code></pre>}</div>;
}
export function Markdown({value,t}:{value:string;t:Translate}) {
  const [expanded,setExpanded]=useState(false);
  const long=value.length>12000;
  return <div className="markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={url=>/^(https?:|mailto:|#|\/[^/])/i.test(url)?url:''}
      components={{
        a:props=><a {...props} target="_blank" rel="noopener noreferrer"/>,
        pre:({children})=><div>{children}</div>,
        code:({className,children,...props})=>className||String(children).includes('\n')?<Code source={String(children).replace(/\n$/,'')} language={className?.replace('language-','')||''} t={t}/>:<code {...props}>{children}</code>
      }}>{long&&!expanded?value.slice(0,12000)+'\n\n…':value}</ReactMarkdown>
    {long&&<button onClick={()=>setExpanded(v=>!v)}>{expanded?t('折叠','Collapse'):t('显示完整内容','Show full content')}</button>}
  </div>;
}
