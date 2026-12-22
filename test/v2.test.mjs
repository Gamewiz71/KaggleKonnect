import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorker} from '../worker/index.js';
const env={KAGGLE_TOKEN:'mock-token',KAGGLE_OWNER:'default-owner',KAGGLE_NOTEBOOK:'default-notebook',KAGGLE_DATASET:'default-dataset',KAGGLE_VERSION:'6'};
async function invoke(worker,name,args={},auth=true){
 const req=new Request('https://example.test/mcp',{method:'POST',headers:{'content-type':'application/json',...(auth?{'oai-authenticated-user-id':'test'}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
 return worker.fetch(req,env);
}
test('selected notebook and existing token',async()=>{
 const w=makeWorker(async(url,opts)=>{
 assert.equal(opts.headers.Authorization,'Bearer mock-token');
 assert.deepEqual(JSON.parse(opts.body),{userName:'other-owner',kernelSlug:'other-notebook',versionLabel:'v2'});
 return Response.json({status:'COMPLETE'});
 });
 const r=await (await invoke(w,'notebook_status',{owner:'other-owner',notebook:'other-notebook',version:2})).json();
 assert.equal(JSON.parse(r.result.content[0].text).status,'COMPLETE');
});
test('discovery parses mock list',async()=>{
 const w=makeWorker(async()=>Response.json({kernels:[{ref:'default-owner/example',title:'Example'}]}));
 const r=await (await invoke(w,'list_notebooks')).json();
 assert.equal(JSON.parse(r.result.content[0].text).items[0].ref,'default-owner/example');
});
test('nested output parsing',async()=>{
 const w=makeWorker(async()=>Response.json({output:{files:[{path:'image.png',size:123}]}}));
 const r=await (await invoke(w,'output_files')).json();
 assert.deepEqual(JSON.parse(r.result.content[0].text).files,[{name:'image.png',bytes:123}]);
});
test('unauthenticated calls blocked',async()=>{
 const w=makeWorker(async()=>{throw Error('must not call API')});
 assert.equal((await invoke(w,'notebook_status',{},false)).status,401);
});

test('submission requires confirmation without network call',async()=>{
 const w=makeWorker(async()=>{throw Error('must not call API')});
 const r=await (await invoke(w,'run_notebook_by_name',{confirm:false})).json();
 assert.equal(r.result.isError,true);
 assert.match(r.result.content[0].text,/confirmation/i);
});
test('source retrieval fails closed if metadata missing',async()=>{
 let calls=0;const w=makeWorker(async()=>{calls++;return Response.json({source:'print(1)'})});
 const r=await (await invoke(w,'run_notebook_by_name',{confirm:true})).json();
 assert.equal(r.result.isError,true);assert.equal(calls,1);
});
test('prepare preserves attachments and does not submit',async()=>{
 const w=makeWorker(async()=>{throw Error('must not call API')});
 const r=await (await invoke(w,'prepare_notebook',{source:'print(1)',metadata:{id:'owner/notebook',datasetSources:['owner/data']}})).json();
 assert.deepEqual(JSON.parse(r.result.content[0].text).saveRequest.datasetDataSources,['owner/data']);
});
test('status extracts numeric session ID',async()=>{
 const w=makeWorker(async()=>Response.json({status:'RUNNING',kernelSessionId:123}));
 const r=await (await invoke(w,'notebook_status')).json();
 assert.equal(JSON.parse(r.result.content[0].text).sessionId,123);
});
test('restart does not submit while cancellation is pending',async()=>{
 let calls=0;const w=makeWorker(async(url)=>{
 calls++;
 if(url.endsWith('/GetKernel'))return Response.json({source:'print(1)',metadata:{id:'owner/notebook'}});
 if(url.endsWith('/GetKernelSessionStatus'))return Response.json({status:'RUNNING',sessionId:123});
 if(url.endsWith('/CancelKernelSession'))return Response.json({});
 throw Error('unexpected submission');
 });
 const r=await (await invoke(w,'restart_notebook',{confirm:true,sessionId:123})).json();
 assert.equal(JSON.parse(r.result.content[0].text).restartSubmitted,false);assert.equal(calls,4);
});
