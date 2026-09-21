// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {post,useResource} from './api';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const reply=(body:unknown)=>({ok:true,status:200,json:async()=>body} as Response);
describe('request identity and cancellation',()=>{
  it('ignores late response A after switching to B even if transport ignores abort',async()=>{
    const pending:Record<string,(r:Response)=>void>={};
    const fetcher=vi.fn((url:string)=>new Promise<Response>(resolve=>{pending[url]=resolve;}));
    vi.stubGlobal('fetch',fetcher);
    const {result,rerender}=renderHook(({path})=>useResource<{id:string}>('',path),{initialProps:{path:'/A'}});
    rerender({path:'/B'});
    await act(async()=>pending['/B'](reply({id:'B'})));
    expect(result.current.data?.id).toBe('B');
    await act(async()=>pending['/A'](reply({id:'A'})));
    expect(result.current.data?.id).toBe('B');
  });
  it('immediately hides previous data when a new session fails',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(reply({id:'A'})).mockRejectedValueOnce(new Error('B failed')));
    const {result,rerender}=renderHook(({path})=>useResource<{id:string}>('',path),{initialProps:{path:'/A'}});
    await waitFor(()=>expect(result.current.data?.id).toBe('A'));
    rerender({path:'/B'});
    expect(result.current.data).toBeUndefined();
    await waitFor(()=>expect(result.current.error).toBe('B failed'));
  });
  it('cancels a pending search when cleared',()=>{
    let signal:AbortSignal|undefined;
    vi.stubGlobal('fetch',vi.fn((_url,options)=>{signal=options.signal;return new Promise(()=>{});}));
    const {result,rerender}=renderHook(({path})=>useResource('',path),{initialProps:{path:'/search' as string|null}});
    rerender({path:null});expect(signal?.aborted).toBe(true);expect(result.current.loading).toBe(false);
  });
  it('deduplicates writes in flight but permits a later explicit resend',async()=>{
    let resolve!:(value:Response)=>void;
    const fetcher=vi.fn(()=>new Promise<Response>(r=>{resolve=r;}));vi.stubGlobal('fetch',fetcher);
    const a=post('','/api/replay/send',{sessionId:'s',edits:[]}),b=post('','/api/replay/send',{sessionId:'s',edits:[]});
    expect(a).toBe(b);expect(fetcher).toHaveBeenCalledTimes(1);
    resolve(reply({ok:true}));await a;
    const c=post('','/api/replay/send',{sessionId:'s',edits:[]});
    expect(fetcher).toHaveBeenCalledTimes(2);resolve(reply({ok:true}));await c;
  });
  it('never retries a failed mutation',async()=>{
    const fetcher=vi.fn().mockRejectedValue(new Error('offline'));vi.stubGlobal('fetch',fetcher);
    await expect(post('','/api/analyze',{sessionId:'s'})).rejects.toThrow('offline');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
