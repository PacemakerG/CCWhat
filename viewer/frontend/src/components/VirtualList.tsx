import {useEffect,useRef,useState,type ReactNode} from 'react';
export function VirtualList<T>({items,render,rowHeight=48,selectedIndex=-1,label}:{items:T[];render:(item:T,index:number)=>ReactNode;rowHeight?:number;selectedIndex?:number;label:string}) {
  const ref=useRef<HTMLDivElement>(null);
  const [viewport,setViewport]=useState({top:0,height:600});
  useEffect(()=>{
    const el=ref.current!;
    const observer=new ResizeObserver(()=>setViewport(v=>({...v,height:el.clientHeight})));
    observer.observe(el);return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const el=ref.current;
    if(!el||selectedIndex<0)return;
    const y=selectedIndex*rowHeight;
    if(y<el.scrollTop || y+rowHeight>el.scrollTop+el.clientHeight) el.scrollTop=Math.max(0,y-el.clientHeight/3);
  },[selectedIndex,rowHeight]);
  useEffect(()=>{
    const el=ref.current;
    if(el && el.scrollTop > Math.max(0,items.length*rowHeight-el.clientHeight)) {
      el.scrollTop=Math.max(0,items.length*rowHeight-el.clientHeight);
      setViewport(v=>({...v,top:el.scrollTop}));
    }
  },[items.length,rowHeight]);
  const start=Math.min(items.length,Math.max(0,Math.floor(viewport.top/rowHeight)-6));
  const end=Math.min(items.length,Math.ceil((viewport.top+viewport.height)/rowHeight)+6);
  return <div className="virtual-list" ref={ref} aria-label={label} onScroll={e=>setViewport(v=>({...v,top:e.currentTarget.scrollTop}))}>
    <div style={{height:items.length*rowHeight,position:'relative'}}>
      <div style={{position:'absolute',top:start*rowHeight,left:0,right:0}}>
        {items.slice(start,end).map((item,offset)=><div key={start+offset} style={{height:rowHeight}}>{render(item,start+offset)}</div>)}
      </div>
    </div>
  </div>;
}
