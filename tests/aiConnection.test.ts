import {describe,it,expect,vi} from 'vitest';
describe('AI gateway connection',()=>{
 it('temporary config failure is retried rather than cached for the session',async()=>{
  vi.resetModules();vi.stubGlobal('location',{hostname:'leegpt.databrew.co.kr'});
  const f=vi.fn().mockResolvedValueOnce(new Response('{}',{status:503})).mockResolvedValueOnce(new Response(JSON.stringify({endpoint:'https://lee-gpt-ai.onrender.com/api/ai'}))).mockResolvedValueOnce(new Response(JSON.stringify({enabled:true})));
  vi.stubGlobal('fetch',f);
  try{const {aiAvailable}=await import('../src/aiClient');expect(await aiAvailable()).toBe(false);expect(await aiAvailable()).toBe(true);expect(f).toHaveBeenCalledTimes(3);}finally{vi.unstubAllGlobals();}
 });
 it('concurrent wake-up checks share a single health request and do not use the AI API',async()=>{
  vi.resetModules();vi.stubGlobal('location',{hostname:'leegpt.databrew.co.kr'});
  const timeout=vi.spyOn(AbortSignal,'timeout');
  const f=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({endpoint:'https://lee-gpt-ai.onrender.com/api/ai'}))).mockResolvedValueOnce(new Response(JSON.stringify({enabled:true})));
  vi.stubGlobal('fetch',f);
  try{const {aiAvailable}=await import('../src/aiClient');expect(await Promise.all([aiAvailable(),aiAvailable()])).toEqual([true,true]);expect(timeout).toHaveBeenCalledWith(90000);expect(await aiAvailable()).toBe(true);expect(f).toHaveBeenCalledTimes(2);}finally{timeout.mockRestore();vi.unstubAllGlobals();}
 });
});
