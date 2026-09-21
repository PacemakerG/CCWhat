import {lineDiff} from './diff';
self.onmessage = (event: MessageEvent<{id:number; before:string; after:string}>) => {
  const {id,before,after} = event.data;
  try { self.postMessage({id,lines:lineDiff(before,after)}); }
  catch(e) { self.postMessage({id,error:String(e)}); }
};
