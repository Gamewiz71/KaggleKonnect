import test from "node:test";
import assert from "node:assert/strict";
import {makeWorker} from "./index.js";
const env={KAGGLE_API_TOKEN:"dummy-token-for-local-test",KAGGLE_OWNER:"example",KAGGLE_NOTEBOOK:"notebook",KAGGLE_DATASET:"dataset",KAGGLE_VERSION:"6"};
const requests=[];
const mock=async(url,opt)=>{requests.push([url,opt]);const body=JSON.parse(opt.body);assert.equal(opt.headers.Authorization,"Bearer "+env.KAGGLE_API_TOKEN);assert.equal(opt.redirect,"error");const result=url.endsWith("GetKernelSessionStatus")?(assert.equal(body.versionLabel,"v6"),{status:"COMPLETE"}):url.endsWith("GetDataset")?{title:"Example Dataset",totalBytes:34730000000}: {files:[{name:"Klein/example.png",sizeBytes:12,url:"https://signed-secret.invalid/secret"},{name:"../secret"}],log:"252 INT8 layers on cuda:1\nKAGGLE_API_TOKEN=supersecret\nReady · diffusers · int8 · component split"};return Response.json(result);};
const worker=makeWorker(mock);
async function rpc(method,params={},auth=true,e=env){return worker.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"Content-Type":"application/json",...(auth?{"oai-authenticated-user-id":"test-user"}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})}),e);}
const call=async(name,args={},auth=true,e=env)=>rpc("tools/call",{name,arguments:args},auth,e);
const result=async response=>{let j=await response.json();return JSON.parse(j.result.content[0].text);};
test("discovery and tool schema",async()=>{assert.deepEqual((await (await rpc("server/discover",{},false)).json()).result.supportedVersions,["2026-07-28"]);const tools=(await (await rpc("tools/list",{},false)).json()).result.tools;const expected=["generate_klein_image","connection_status","verify_connection","list_notebooks","list_datasets","notebook_status","dataset_info","output_files","execution_progress","execution_logs","stop_notebook","start_notebook","get_notebook_source","prepare_notebook","run_notebook_by_name","save_notebook","restart_notebook","edit_notebook_metadata","accelerator_quota","retrieve_image","batch_notebook_status","download_output","create_notebook","batch_run_notebooks","recover_notebook","discover_session"];assert.deepEqual(tools.map(t=>t.name).sort(),expected.sort());for(const t of tools){assert.equal(t.inputSchema.type,"object");assert.equal(typeof t.annotations.readOnlyHint,"boolean");}});
test("anonymous calls rejected",async()=>assert.equal((await call("notebook_status",{},false)).status,401));
test("status and dataset",async()=>{assert.equal((await result(await call("notebook_status"))).status,"COMPLETE");assert.equal((await result(await call("dataset_info"))).totalBytes,34730000000);});
test("output filenames only and safe log progress",async()=>{const x=await result(await call("output_files"));assert.deepEqual(x.files,[{name:"Klein/example.png",bytes:12}]);assert(!JSON.stringify(x).includes("signed-secret"));const y=await result(await call("execution_progress"));assert.deepEqual(y.progress,["252 INT8 layers on cuda:1","Ready · diffusers · int8 · component split"]);});
test("missing token and arbitrary calls fail closed",async()=>{let before=requests.length;for(const r of [await call("notebook_status",{},true,{...env,KAGGLE_API_TOKEN:""}),await call("execute_kernel"),await call("notebook_status",{url:"https://example.invalid"})])assert.equal((await r.json()).result.isError,true);assert.equal(requests.length,before);});
test("connection status does not expose or assert authentication",async()=>{const x=await result(await call("connection_status"));assert.equal(x.tokenPresent,true);assert.equal(x.authenticated,false);assert(!JSON.stringify(x).includes(env.KAGGLE_API_TOKEN));});
test("upstream auth/redirect response is sanitized",async()=>{const w=makeWorker(async()=>new Response("credential secret",{status:403}));let r=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"notebook_status"}})}),env);let j=await r.json();assert(j.result.isError);assert(!JSON.stringify(j).includes("credential secret"));});

test("quota uses official endpoint",async()=>{const w=makeWorker(async(url,opt)=>{assert(url.endsWith("/GetAcceleratorQuotaStatistics"));assert.deepEqual(JSON.parse(opt.body),{});return Response.json({gpuQuota:{timeUsed:"3600s"},tpuQuota:null});});const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"accelerator_quota",arguments:{}}})}),env);assert.deepEqual((await result(response)).gpuQuota,{timeUsed:"3600s"});});

test("image retrieval returns MCP image and never forwards token to storage",async()=>{let count=0;const w=makeWorker(async(url,opt)=>{count++;if(count===1){assert(url.endsWith("/DownloadKernelOutput"));assert.deepEqual(JSON.parse(opt.body),{ownerSlug:"example",kernelSlug:"notebook",filePath:"sample.png",versionNumber:6});return new Response(null,{status:302,headers:{location:"https://storage.googleapis.com/example/sample.png"}});}assert.equal(opt.headers,undefined);return new Response(Uint8Array.from([137,80,78,71,13,10,26,10]));});const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"retrieve_image",arguments:{filePath:"sample.png"}}})}),env);const j=await response.json();assert.equal(j.result.content[0].type,"image");assert.equal(j.result.content[0].mimeType,"image/png");assert.equal(count,2);});

test("batch status isolates individual upstream failures",async()=>{const w=makeWorker(async(url,opt)=>JSON.parse(opt.body).kernelSlug==="bad"?new Response("",{status:404}):Response.json({status:"COMPLETE"}));const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"batch_notebook_status",arguments:{notebooks:[{owner:"example",notebook:"good"},{owner:"example",notebook:"bad"}]}}})}),env);const x=await result(response);assert.equal(x.results[0].status,"COMPLETE");assert.match(x.results[1].error,/404/);});

test("general output returns base64",async()=>{const w=makeWorker(async()=>new Response("hello"));const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"download_output",arguments:{filePath:"result.txt"}}})}),env);assert.equal((await result(response)).data,"aGVsbG8=");});

test("creation defaults to private CPU script",async()=>{const w=makeWorker(async(url,opt)=>{assert(url.endsWith("/SaveKernel"));const b=JSON.parse(opt.body);assert.equal(b.isPrivate,true);assert.equal(b.enableGpu,false);assert.equal(b.slug,"example/new");return Response.json({ref:b.slug,versionNumber:1});});const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"create_notebook",arguments:{notebook:"new",title:"New",source:"print(1)",confirm:true}}})}),env);assert.equal((await result(response)).versionNumber,1);});

test("recovery never submits a running notebook",async()=>{let calls=0;const w=makeWorker(async()=>{calls++;return Response.json({status:"RUNNING"});});const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"recover_notebook",arguments:{confirm:true}}})}),env);assert.equal((await result(response)).submitted,false);assert.equal(calls,1);});

test("session discovery never substitutes kernel or version ID",async()=>{const w=makeWorker(async()=>Response.json({status:"RUNNING",kernelId:123,versionNumber:6}));const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"discover_session",arguments:{}}})}),env);const data=await result(response);assert.equal(data.sessionId,null);assert.equal(data.automaticCancellationAvailable,false);});

async function invoke(fetcher,name,args={}){
 const response=await makeWorker(fetcher).fetch(new Request("https://private.example/mcp",{
   method:"POST",headers:{"oai-authenticated-user-id":"tester"},
   body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})
 }),env);
 const {result}=await response.json();
 if(result.isError)throw new Error(result.content[0].text);
 return JSON.parse(result.content[0].text);
}
test("owner filters reject foreign notebooks and datasets",async()=>{
 for(const name of ["list_notebooks","list_datasets"]){
   const r=await invoke(async(url,opts)=>{
     const body=JSON.parse(opts.body);
     assert.equal(body.group,name==="list_notebooks"?"PROFILE":"DATASET_SELECTION_GROUP_MY");
     assert(!body.userName);
     return Response.json({items:[{ref:"someone/foreign"},{ref:"Example/owned"}]});
   },name);
   assert.deepEqual(r.items.map(x=>x.ref),["Example/owned"]);
 }
});
test("use file metadata endpoint, preserve size and pagination",async()=>{
 const r=await invoke(async(url,opts)=>{
   assert(url.endsWith("/ListKernelFiles"));
   assert.equal(JSON.parse(opts.body).versionLabel,"v6");
   return Response.json({files:[{name:"result.csv",size:"24"}],nextPageToken:"next"});
 },"output_files");
 assert.deepEqual(r.files,[{name:"result.csv",bytes:24}]);
 assert.equal(r.nextPageToken,"next");
});
test("signed Kaggle downloads never forward authentication or follow foreign hosts",async()=>{
 let count=0;
 const f=async(url,opt)=>{
   if(++count===1)return Response.redirect("https://files.kaggleusercontent.com/data");
   assert.equal(opt.headers,undefined);
   return new Response("example");
 };
 assert.equal((await invoke(f,"download_output",{filePath:"x.csv"})).bytes,7);
 await assert.rejects(invoke(async()=>Response.redirect("https://kaggleusercontent.com.invalid/data"),"download_output",{filePath:"x.csv"}),/Unapproved/);
});
const doc={id:72,slug:"notebook",ownerUser:{userName:"example"},kernelDocument:{sessionId:901},updateTime:"2026-01-02T01:00:00Z"};
function sessionMock(documents,status="RUNNING",version=6){
 return async url=>{
   if(url.endsWith("/GetKernelSessionStatus"))return Response.json({status});
   if(url.endsWith("/GetKernel"))return Response.json({metadata:{ref:"example/notebook",id:72,currentVersionNumber:version,lastRunTime:"2026-01-02T01:00:00Z"}});
   if(url.endsWith("/ListEntities"))return Response.json({documents});
   return new Response(null,{status:404});
 };
}
test("resolve a unique owned session and mark completed runs inactive",async()=>{
 for(const status of ["RUNNING","COMPLETE"]){
   const r=await invoke(sessionMock([doc],status),"discover_session");
   assert.equal(r.sessionId,901);
   assert.equal(r.automaticCancellationAvailable,status==="RUNNING");
 }
});
test("reject stale, draft, mismatched, duplicate and historical search matches",async()=>{
 for(const rows of [[],[doc,doc],[{...doc,id:74}],[{...doc,ownerUser:{userName:"other"}}],[{...doc,kernelDocument:{isDraft:true,sessionId:901}}],[{...doc,updateTime:"2025-02-02T00:00:00Z"}]]){
   assert.equal((await invoke(sessionMock(rows),"discover_session")).sessionId,null);
 }
 assert.equal((await invoke(sessionMock([doc],"RUNNING",7),"discover_session")).sessionId,null);
});
test("submit cancellation only for an explicit positive session ID",async()=>{
 let calls=0;
 const f=async(url,opt)=>{
   calls++;
   assert(url.endsWith("/CancelKernelSession"));
   assert.deepEqual(JSON.parse(opt.body),{kernelSessionId:901});
   return Response.json({});
 };
 await assert.rejects(invoke(f,"stop_notebook",{sessionId:0}));
 assert((await invoke(f,"stop_notebook",{sessionId:901})).requestAccepted);
 assert.equal(calls,1);
});

test("retrieve the last embedded notebook PNG",async()=>{
 const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
 const w=makeWorker(async()=>Response.json({cells:[{outputs:[{data:{"image/png":png}}]},{outputs:[]}]}));
 const response=await w.fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"tester"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"retrieve_image",arguments:{filePath:"__notebook__.ipynb#last-png"}}})}),env);
 const image=(await response.json()).result.content[0];
 assert.equal(image.type,"image");
 assert.equal(image.data,png);
});
test("empty protobuf status is tentative and never enables cancellation",async()=>{
 const f=async()=>Response.json({});
 assert.equal((await invoke(f,"notebook_status")).inferred,true);
 assert.equal((await invoke(f,"discover_session")).automaticCancellationAvailable,false);
});

test("Klein preview never submits, live request copies to a new private notebook",async()=>{
 const cfg={...env,KAGGLE_NOTEBOOK:"flux-2-klein-9b-int8-dual-t4"};
 const prompt='a "moon"\nprint(42)';
 let saves=0;
 const f=async(url,options)=>{
   if(url.endsWith("/GetKernel"))return Response.json({
     metadata:{id:45,ref:"example/"+cfg.KAGGLE_NOTEBOOK,slug:cfg.KAGGLE_NOTEBOOK,isPrivate:true,enableGpu:true,datasetDataSources:["example/weights"],machineShape:"NvidiaTeslaT4",enableInternet:true,dockerImage:"gcr.io/kaggle-images/python@sha256:stale",dockerImagePinningType:"original"},
     blob:{source:JSON.stringify({metadata:{kaggle:{dockerImageVersionId:123,accelerator:"none",isGpuEnabled:false}},cells:[...Array(6).fill({}),{cell_type:"code",source:"latest_image = make_image()"}]})}
   });
   saves++;
   const req=JSON.parse(options.body);
   assert.equal(req.id,undefined);
   assert.equal(req.isPrivate,true);
   assert.match(req.slug,/^example\/klein-image-/);
   assert.equal(req.machineShape,"NvidiaTeslaT4");
   assert.equal(req.enableGpu,true);
   assert.equal(req.enableTpu,false);
   assert.equal(req.enableInternet,true);
   assert.deepEqual(req.datasetDataSources,["example/weights"]);
   assert.equal(req.sessionTimeoutSeconds,1200);
   assert.equal(req.dockerImage,undefined);
   assert.equal(req.dockerImagePinningType,undefined);
   const notebook=JSON.parse(req.text);
   assert.equal(notebook.metadata.kaggle.accelerator,"nvidiaTeslaT4");
   assert.equal(notebook.metadata.kaggle.isGpuEnabled,true);
   assert.equal(notebook.metadata.kaggle.dockerImageVersionId,undefined);
   const code=notebook.cells[6].source;
   assert(code.includes(JSON.stringify(prompt)));
   assert.equal(code.split("\n").length,5);
   return Response.json({ref:"/code/"+req.slug,versionNumber:1});
 };
 for(const confirm of [false,true]){
   const r=await makeWorker(f).fetch(new Request("https://private.example/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"tester"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"generate_klein_image",arguments:{prompt,confirm}}})}),cfg);
   const data=await result(r);
   assert.equal(data.submitted,confirm);
   assert.equal(data.gpuCount,2);
   assert.equal(data.runtimeImage,"Kaggle GPU default (unpinned)");
   assert.equal(saves,Number(confirm));
 }
});
