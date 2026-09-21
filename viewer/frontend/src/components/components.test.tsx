// @vitest-environment jsdom
import {afterEach,beforeAll,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {VirtualList} from './VirtualList';
import {JsonTree,Modal} from './Common';
import {Markdown} from './Markdown';
beforeAll(()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
});
afterEach(cleanup);
const t=(zh:string,en:string)=>en;
it('mounts a bounded window for ten thousand events',()=>{
  const {container}=render(<VirtualList label="Events" items={Array.from({length:10000},(_,i)=>i)} render={item=><button>Event {item}</button>}/>);
  expect(screen.getAllByRole('button').length).toBeLessThan(40);
  const list=container.querySelector('.virtual-list')!;
  Object.defineProperty(list,'scrollTop',{value:48000,writable:true});
  fireEvent.scroll(list);
  expect(screen.getByText('Event 1000')).toBeTruthy();
  expect(screen.getAllByRole('button').length).toBeLessThan(40);
});
it('does not mount JSON descendants until expanded',()=>{
  render(<JsonTree value={{secretChild:{leaf:'value'}}}/>);
  expect(screen.queryByText(/secretChild/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:/JSON/}));
  expect(screen.getByRole('button',{name:/secretChild/})).toBeTruthy();
  expect(screen.queryByText('"value"')).toBeNull();
});
it('renders Markdown code once, preserves angle brackets and blocks executable links',()=>{
  const {container}=render(<Markdown t={t} value={'\n\n```\n<x>&value\n```\n\n[bad](javascript:alert%281%29)\n\n<script>alert(1)</script>'}/>);
  expect(container.querySelector('pre code')?.textContent).toBe('<x>&value');
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('a')?.getAttribute('href')).toBe('');
});
it('renders tables and uses safe external links',()=>{
  const {container}=render(<Markdown t={t} value={'| A | B |\n| - | - |\n| 1 | 2 |\n\n[docs](https://example.com)'}/>);
  expect(container.querySelectorAll('td')).toHaveLength(2);
  expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
});
it('returns focus to the opener when a modal unmounts',()=>{
  const opener=document.createElement('button');document.body.append(opener);opener.focus();
  const {unmount}=render(<Modal title="Test" onClose={()=>{}}><input/></Modal>);
  unmount();expect(document.activeElement).toBe(opener);opener.remove();
});
