// @vitest-environment jsdom
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,act} from '@testing-library/react';
import App from './App';
beforeEach(()=>{
  localStorage.clear();history.replaceState(null,'','/#/sessions?session=session-a');
  vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    const data=url==='/api/projects'?[{projectDir:'project',sessions:[{id:'session-a',title:'Alpha',canRenameSession:true},{id:'session-b',title:'Beta',canRenameSession:true}]}]:url==='/api/recording/status'?{configValid:true}:{
      sessionId:url.endsWith('session-b')?'session-b':'session-a',title:url.endsWith('session-b')?'Beta':'Alpha',canRenameSession:true,agent:'codex',
      events:[{id:'event-a',role:'user',kind:'message',content:'Raw evidence stays unchanged'}]
    };
    return {ok:true,status:200,json:async()=>data} as Response;
  }));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('persists locale and theme without translating raw evidence',async()=>{
  render(<App/>);await screen.findByText('Raw evidence stays unchanged');
  fireEvent.click(screen.getByText('EN'));
  expect(localStorage.getItem('ccwhat-locale')).toBe('en');
  expect(screen.getByText('Raw evidence stays unchanged')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Toggle theme'));
  expect(localStorage.getItem('ccwhat-theme')).toBe('dark');
});
it('restores session context on hash navigation',async()=>{
  render(<App/>);await screen.findByText('Raw evidence stays unchanged');
  fireEvent.change(screen.getByLabelText('Session'),{target:{value:'session-b'}});
  await waitFor(()=>expect(screen.getByRole('heading',{level:1}).textContent).toBe('Beta'));
  await act(async()=>{history.replaceState(null,'','/#/sessions?session=session-a');window.dispatchEvent(new HashChangeEvent('hashchange'));});
  await waitFor(()=>expect(screen.getByRole('heading',{level:1}).textContent).toBe('Alpha'));
});
it('canceling rename makes no mutation request',async()=>{
  render(<App/>);await screen.findByText('Raw evidence stays unchanged');
  fireEvent.click(screen.getByText('重命名'));fireEvent.click(screen.getByText('取消'));
  expect(vi.mocked(fetch).mock.calls.every(([,options])=>!options?.method)).toBe(true);
});
it('renames only the selected session',async()=>{
  render(<App/>);await screen.findByText('Raw evidence stays unchanged');
  fireEvent.click(screen.getByText('重命名'));fireEvent.change(screen.getByLabelText('会话名称'),{target:{value:'Renamed'}});fireEvent.click(screen.getByText('保存'));
  await waitFor(()=>expect(fetch).toHaveBeenCalledWith('/api/session/session-a/rename',expect.objectContaining({method:'POST',body:JSON.stringify({title:'Renamed'})})));
});
