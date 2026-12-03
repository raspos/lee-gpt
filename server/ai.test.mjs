import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

test('AI disabled without key; rejects foreign origins; static site remains accessible',async()=>{
  const child=spawn(process.execPath,['server/ai.mjs'],{env:{...process.env,PORT:'0',OPENAI_API_KEY:'',NODE_ENV:'production'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('server startup timeout')),5000);
      let buf='';
      child.stdout.on('data',d=>{buf+=d.toString();const m=buf.match(/listening on (\d+)/);if(m){clearTimeout(timer);resolve('http://127.0.0.1:'+m[1]);}});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('server exited'));});
    });
    const h=await fetch(url+'/api/ai/health');
    assert.equal(h.status,200);assert.equal((await h.json()).enabled,false);
    for(const allowed of ['https://leegpt.databrew.co.kr','https://raspos.github.io']){
      const ok=await fetch(url+'/api/ai/health',{headers:{Origin:allowed}});
      assert.equal(ok.status,200);
      assert.equal(ok.headers.get('access-control-allow-origin'),allowed);
    }
    const bad=await fetch(url+'/api/ai/health',{headers:{Origin:'https://untrusted.example'}});
    assert.equal(bad.status,403);
    const off=await fetch(url+'/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({task:'plan',question:'부동산'})});
    assert.equal(off.status,503);
    const main=await fetch(url+'/');
    assert.equal(main.status,200);
  }finally{child.kill();await once(child,'exit').catch(()=>{});}
});

test('Astra models are explicitly rejected via AI_QA_MODEL/AI_ANALYZE_MODEL',async()=>{
  const child=spawn(process.execPath,['server/ai.mjs'],{env:{...process.env,PORT:'0',OPENAI_API_KEY:'',NODE_ENV:'production',AI_QA_MODEL:'gpt-6-astra'},stdio:['ignore','pipe','pipe']});
  const [code]=await once(child,'exit');
  assert.notEqual(code,0);
});
