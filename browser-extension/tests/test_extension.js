'use strict';
const assert=require('assert');
const fs=require('fs');
const vm=require('vm');
const path=require('path');
const root=path.join(__dirname,'..','extension');
let memory={};
let selected='1084',providerName='3 OAKS',category='SLOT',from='02/09/2026',to='01/12/2026';
let errorOn=null;
let mismatchOn=null;
let blocked=false;
const choices=[{value:'1084',label:'3 OAKS'},{value:'1037',label:'AGS'},{value:'160',label:'AINSWORTH'}];
let steps=[];
const chrome={
  storage:{local:{get:async k=>({[k]:memory[k]}),set:async o=>Object.assign(memory,o)}},
  alarms:{create:async()=>{},clear:async()=>{},onAlarm:{addListener:()=>{}}},
  tabs:{query:async()=>[{id:99,url:'https://www.betflag.it/RtpTable.aspx',status:'complete'}],
    get:async()=>({id:99,url:'https://www.betflag.it/RtpTable.aspx',status:'complete'}),
    onUpdated:{addListener:()=>{}}},
  runtime:{onMessage:{addListener:()=>{}},onStartup:{addListener:()=>{}}},
  scripting:{executeScript:async({args:[cmd]})=>{
    steps.push(cmd.action);
    const basics=()=>({status:'OK',category,provider:providerName,provider_value:selected,
      date_from:from,date_to:to,providers:choices});
    if(blocked)return [{result:{status:'NO_FORM'}}];
    if(cmd.action==='inspect')return [{result:basics()}];
    if(cmd.action==='category'){category='SLOT';return [{result:{status:'ALREADY'}}];}
    if(cmd.action==='provider'){selected=cmd.value;providerName=cmd.label;return [{result:{status:'CHANGED'}}];}
    if(cmd.action==='dates'){
      const it=s=>s.split('-').reverse().join('/');
      from=it(cmd.from);to=it(cmd.to);return [{result:{status:'CHANGED'}}];
    }
    if(cmd.action==='submit')return [{result:{status:'CLICKED'}}];
    if(cmd.action==='capture'){
      if(mismatchOn===cmd.value)return [{result:{...basics(),status:'FILTER_MISMATCH',date_from:'24/11/2026',date_to:'01/12/2026'}}];
      if(errorOn===cmd.value)return [{result:{...basics(),status:'PARTIAL_UNVERIFIED',rows:[]}}];
      return [{result:{...basics(),status:'CAPTURED_UNVERIFIED',
        rows:[{game:'Example',observed_pct:213.32,theoretical_pct:95}],count:1,
        captured_at_utc:'2026-12-03T22:00:00Z',source_url:'https://www.betflag.it/RtpTable.aspx'}}];
    }
    throw new Error('Unsupported cmd: '+cmd.action);
  }}
};
const sandbox={chrome,console,Date,JSON,Number,Math,RegExp,Set,Map,Promise,
  setTimeout:()=>123,clearTimeout:()=>{},importScripts:file=>{
    const txt=fs.readFileSync(path.join(root,file),'utf8');vm.runInContext(txt,sandbox);
  }};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),sandbox);
async function tick(){
  const r=memory.rtpBatchV2;if(r?.state==='running')r.nextDue=0;
  await vm.runInContext('tick()',sandbox);
}
(async()=>{
  const start=await vm.runInContext('startBatch({mode:"daily",from:"2026-11-30",to:"2026-11-30",count:"3",days:"1"})',sandbox);
  assert.equal(start.total,3);
  assert.deepEqual(start.providers,3);
  for(let n=0;n<40&&memory.rtpBatchV2?.state==='running';n++)await tick();
  let r=memory.rtpBatchV2;
  assert.equal(r.state,'complete');
  assert.equal(r.index,3);
  assert.equal(r.captures.length,3);
  assert.deepEqual(r.captures.map(c=>c.provider),['3 OAKS','AGS','AINSWORTH']);
  assert(r.captures.every(c=>c.window_type==='daily'&&c.rows[0].observed_pct===213.32));
  // Every provider is captured after its own filter submission.
  assert.equal(steps.filter(s=>s==='submit').length,3);
  assert.equal(steps.filter(s=>s==='capture').length,3);

  // Changing one setting can create day-by-day tasks, with no false rows on failures.
  selected='1084';providerName='3 OAKS';steps=[];errorOn='1037';
  await vm.runInContext('startBatch({mode:"daily",from:"2026-11-30",to:"2026-11-30",count:"3",days:"2"})',sandbox);
  for(let n=0;n<40&&memory.rtpBatchV2?.state==='running';n++)await tick();
  r=memory.rtpBatchV2;
  assert.equal(r.state,'paused');
  assert.equal(r.captures.length,1);
  assert.equal(r.queue.length,6);
  assert(/parziale/i.test(r.message));

  const dateValidation=await vm.runInContext('startBatch({mode:"daily",from:"2026-02-31",to:"2026-02-31",count:"1",days:"1"})',sandbox).then(()=>false,()=>true);
  assert(dateValidation);
  errorOn=null;mismatchOn='1084';steps=[];selected='1084';providerName='3 OAKS';
  await vm.runInContext('startBatch({mode:"daily",from:"2026-11-30",to:"2026-11-30",count:"1",days:"1"})',sandbox);
  for(let n=0;n<40&&memory.rtpBatchV2?.state==='running';n++)await tick();
  r=memory.rtpBatchV2;
  assert.equal(r.state,'paused');
  assert.equal(r.captures.length,0);
  assert.equal(steps.filter(s=>s==='submit').length,2);
  assert.equal(r.lastEvidence.status,'FILTER_MISMATCH');
  assert.equal(r.lastEvidence.actual.from,'24/11/2026');
  assert(r.message.includes('24/11/2026'));
  assert(r.message.includes('Esporta JSON diagnostico'));
  console.log('PASS: V2.1: mismatch simulated, one retry, pause with evidence and zero false captures');
  console.log('PASS: 3 provider in sequenza, POST FILTRA per ciascuno, RTP >100, 2 giorni, pausa su dati parziali, validazione date');
})().catch(err=>{console.error(err);process.exit(1)});
