'use strict';
importScripts('page_task.js');

// Collects only the public table and menu controls of the official RTP page.
// No direct HTTP requests, account access, cookies, credentials, or bypasses.
const RUN_KEY='rtpBatchV2'; // Keep V2 state when upgrading.
const ALARM='rtpBatchV2Resume';
const SITE=/^https:\/\/www\.betflag\.it\/RtpTable\.aspx(?:[?#]|$)/i;
const MIN_PAUSE_MS=4500;
let busy=false;
let timer=null;
const now=()=>Date.now();

const getRun=async()=>(await chrome.storage.local.get(RUN_KEY))[RUN_KEY]||null;
const saveRun=async run=>chrome.storage.local.set({[RUN_KEY]:run});
const messageText=e=>String(e?.message||e);
const matchesDates=(v,work)=>normalizeDate(v.date_from)===work.from && normalizeDate(v.date_to)===work.to;
const normalizeDate=v=>{
  const s=String(v||'').trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
  const m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:null;
};
const isDate=v=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v||''))return false;
  const d=new Date(v+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;
};
const addDays=(iso,delta)=>{
  const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);
};

async function schedule(delay=MIN_PAUSE_MS){
  const wait=Math.max(500,delay);
  if(timer)clearTimeout(timer);
  // Alarms survive MV3 service worker shutdown; timers make normal navigation faster.
  await chrome.alarms.create(ALARM,{when:now()+Math.max(30000,wait+1000)});
  timer=setTimeout(()=>{timer=null;void tick();},wait);
}
async function advance(run,phase,delay=600){
  run.phase=phase;run.phaseStartedAt=now();run.nextDue=now()+delay;
  await saveRun(run);await schedule(delay);
}
async function pause(run,reason){
  run.state='paused';run.message=reason;run.nextDue=null;
  await saveRun(run);await chrome.alarms.clear(ALARM);
}
async function inspect(tabId,action,extra={}){
  const results=await chrome.scripting.executeScript({
    target:{tabId,allFrames:true},func:betflagPageTask,args:[{action,...extra}]
  });
  const matches=(results||[]).map(r=>r.result).filter(r=>r&&r.status!=='WRONG_PAGE');
  const ready=matches.find(r=>r.status!=='NO_FORM');
  return ready||matches[0]||{status:'NO_FORM'};
}
function validForCapture(data,task){
  if(data.status==='PARTIAL_UNVERIFIED')return 'Paginazione, duplicati o righe non valide: intervento necessario.';
  if(data.status!=='CAPTURED_UNVERIFIED')return `La tabella non è leggibile (${data.status}).`;
  if(data.provider_value!==task.provider.value || data.provider!==task.provider.label || !matchesDates(data,task))
    return 'Provider o date nella pagina non corrispondono alla richiesta.';
  if(!data.count || data.count!==data.rows.length)return 'Conteggio righe non coerente.';
  if(new Set(data.rows.map(r=>r.game)).size!==data.rows.length)return 'Nomi slot duplicati.';
  if(data.rows.some(r=>!r.game||!Number.isFinite(r.observed_pct)||r.observed_pct<0||
    !Number.isFinite(r.theoretical_pct)||r.theoretical_pct<0||r.theoretical_pct>100))
    return 'Valore RTP non valido.';
  return null;
}
function sampleKey(task){return `${task.provider.value}|${task.from}|${task.to}`;}

function tableFingerprint(rows){
  if(!Array.isArray(rows)||!rows.length)return null;
  let h1=2166136261,h2=0x9e3779b9;
  for(const r of rows){
    const line=String(r.game)+'\u001f'+String(r.observed_pct)+'\u001f'+String(r.theoretical_pct)+'\n';
    for(let i=0;i<line.length;i++){
      const c=line.charCodeAt(i);
      h1=Math.imul(h1^c,16777619)>>>0;
      h2=(Math.imul(h2^c,2246822519)+3266489917)>>>0;
    }
  }
  return rows.length+':'+h1.toString(16)+':'+h2.toString(16);
}
async function tick(){
  if(busy)return;
  busy=true;
  try{
    const run=await getRun();
    if(!run||run.state!=='running')return;
    if(run.index>=run.queue.length){run.state='complete';run.message='Lotto terminato. Esporta il JSON.';await saveRun(run);await chrome.alarms.clear(ALARM);return;}
    if(run.nextDue&&run.nextDue>now()) {await schedule(run.nextDue-now());return;}
    let tab;
    try{tab=await chrome.tabs.get(run.tabId);}catch{await pause(run,'La scheda Betflag è stata chiusa. Apri Betflag e avvia un nuovo lotto.');return;}
    if(!SITE.test(tab.url||'')){await pause(run,'La scheda non si trova sulla pagina RTP ufficiale. Nessuna altra pagina verrà modificata.');return;}
    if(tab.status==='loading'){await schedule(2500);return;}
    const task=run.queue[run.index];
    if(!task){await pause(run,'Coda non valida');return;}
    if(now()-run.phaseStartedAt>60000){
      await pause(run,'Tempo massimo superato in fase '+run.phase+' per '+task.provider.label+' '+task.from+'. Esporta la diagnostica e controlla i filtri nella pagina.');
      return;
    }
    let res;
    try{
      if(run.phase==='category'){
        run.phase='verify-category';run.phaseStartedAt=now();run.nextDue=now()+1800;await saveRun(run);
        res=await inspect(run.tabId,'category');
        if(!['ALREADY','CHANGED'].includes(res.status)){await pause(run,`Impossibile impostare SLOT (${res.status}).`);return;}
        await schedule(2000);return;
      }
      if(run.phase==='verify-category'){
        res=await inspect(run.tabId,'inspect');
        if(res.status==='OK'&&res.category.toUpperCase()==='SLOT'){await advance(run,'provider',600);return;}
        await schedule(2500);return;
      }
      if(run.phase==='provider'){
        run.phase='verify-provider';run.phaseStartedAt=now();run.nextDue=now()+2500;await saveRun(run);
        res=await inspect(run.tabId,'provider',{value:task.provider.value,label:task.provider.label});
        if(!['ALREADY','CHANGED'].includes(res.status)){await pause(run,`Provider ${task.provider.label}: ${res.status}.`);return;}
        await schedule(2700);return;
      }
      if(run.phase==='verify-provider'){
        res=await inspect(run.tabId,'inspect');
        if(res.status==='OK'&&res.provider_value===task.provider.value&&res.provider===task.provider.label){await advance(run,'dates',600);return;}
        if(res.status==='OK'&&res.category!=='SLOT'){await advance(run,'category',1000);return;}
        await schedule(2500);return;
      }
      if(run.phase==='dates'){
        run.phase='verify-dates';run.phaseStartedAt=now();run.nextDue=now()+1800;await saveRun(run);
        res=await inspect(run.tabId,'dates',{from:task.from,to:task.to});
        if(!['CHANGED'].includes(res.status)){await pause(run,`Date ${task.from} - ${task.to}: ${res.status}.`);return;}
        await schedule(2000);return;
      }
      if(run.phase==='verify-dates'){
        res=await inspect(run.tabId,'inspect');
        if(res.status==='OK'&&matchesDates(res,task)&&res.provider_value===task.provider.value){await advance(run,'submit',550);return;}
        await schedule(2500);return;
      }
      if(run.phase==='submit'){
        const pre=await inspect(run.tabId,'probe');
        if(pre.status==='NO_FORM'||pre.status==='WRONG_PAGE'){
          await pause(run,'Pagina non leggibile prima del filtro ('+pre.status+').');return;
        }
        run.beforeSubmit={fingerprint:tableFingerprint(pre.rows),page_epoch:pre.page_epoch??null,
          provider:pre.provider,date_from:pre.date_from,date_to:pre.date_to};
        run.phase='await-table';run.phaseStartedAt=now();run.nextDue=now()+4500;await saveRun(run);
        res=await inspect(run.tabId,'submit',{value:task.provider.value,label:task.provider.label,from:task.from,to:task.to});
        if(res.status!=='CLICKED'){await pause(run,'FILTRA non eseguito ('+res.status+').');return;}
        await schedule(4800);return;
      }
      if(run.phase==='await-table'){
        res=await inspect(run.tabId,'capture',{value:task.provider.value,label:task.provider.label,from:task.from,to:task.to});
        run.lastEvidence={at_utc:new Date().toISOString(),step:run.index,phase:run.phase,status:res.status,
          expected:{provider:task.provider.label,provider_value:task.provider.value,from:task.from,to:task.to},
          actual:{provider:res.provider||null,provider_value:res.provider_value||null,
            from:res.date_from||null,to:res.date_to||null,category:res.category||null,
            row_count:res.count??null}};
        if(res.status==='PARTIAL_UNVERIFIED'){
          await pause(run,'Acquisizione parziale: paginazione, duplicati o dati illeggibili. Nessuna riga archiviata. Esporta la diagnostica.');return;
        }
        if(res.status==='FILTER_MISMATCH'){
          const actual=run.lastEvidence.actual;
          const reported=(actual.provider||'provider sconosciuto')+' · '+(actual.from||'?')+' → '+(actual.to||'?');
          const retryKey=sampleKey(task);
          if(run.retryKey!==retryKey){
            run.retryKey=retryKey;
            run.message='FILTRA non ha mantenuto il periodo richiesto. Pagina attuale: '+reported+'. Un secondo tentativo controllato.';
            await advance(run,'category',8000);return;
          }
          await pause(run,'Betflag non applica il filtro richiesto ('+task.from+' → '+task.to+'). La pagina mostra '+reported+'. Non ho salvato dati non corrispondenti. Esporta JSON diagnostico.');
          return;
        }
        if(res.status!=='CAPTURED_UNVERIFIED'){
          if(now()-run.phaseStartedAt>14000){
            await pause(run,'Dopo FILTRA non compare una tabella leggibile ('+res.status+'). Esporta il JSON diagnostico.');return;
          }
          await schedule(2500);return;
        }
        const problem=validForCapture(res,task);
        if(problem){await pause(run,problem);return;}
        const fingerprint=tableFingerprint(res.rows);
        const prior=run.captures.find(c=>c.provider_value!==task.provider.value &&
          tableFingerprint(c.rows)===fingerprint);
        const pre=run.beforeSubmit;
        const staleOnSameDocument=Boolean(fingerprint&&pre?.fingerprint===fingerprint &&
          pre.page_epoch!==null && res.page_epoch!==null &&
          pre.page_epoch===res.page_epoch);
        if(prior||staleOnSameDocument){
          const reason=prior?'DUPLICATE_PROVIDER_CONTENT':'STALE_TABLE';
          run.lastEvidence={at_utc:new Date().toISOString(),step:run.index,phase:run.phase,status:reason,
            expected:{provider:task.provider.label,from:task.from,to:task.to},
            actual:{provider:res.provider,from:res.date_from,to:res.date_to,
              row_count:res.count,fingerprint,prior_provider:prior?.provider||null}};
          if(now()-run.phaseStartedAt<12000){await schedule(2500);return;}
          const key=sampleKey(task);
          if(run.retryKey!==key){
            run.retryKey=key;
            run.message='La tabella non e cambiata dopo FILTRA. Un secondo tentativo controllato per '+task.provider.label+'.';
            await advance(run,'category',5000);return;
          }
          await pause(run,prior
            ? 'ERRORE: '+task.provider.label+' mostra esattamente i '+res.count+' giochi e RTP gia acquisiti per '+prior.provider+'. Provider non verificabile: non salvo questo risultato. Esporta JSON / Diagnostica.'
            : 'ERRORE: la tabella e rimasta identica a prima di FILTRA, senza caricamento verificabile. Nessun nuovo dato salvato. Esporta JSON / Diagnostica.');
          return;
        }
        const {providers:ignored,...compact}=res;
        compact.provider=task.provider.label;compact.provider_value=task.provider.value;
        compact.status='CAPTURED_UNVERIFIED';compact.window_type=task.from===task.to?'daily':'range';
        compact.capture_origin='chrome_extension_v2_2_batch';
        compact.key=sampleKey(task);
        if(!run.captures.some(x=>x.key===compact.key))run.captures.push(compact);
        run.index++;
        run.retryKey=null;run.beforeSubmit=null;
        run.lastEvidence={at_utc:new Date().toISOString(),step:run.index-1,status:'CAPTURED_UNVERIFIED',
          actual:{provider:compact.provider,from:compact.date_from,to:compact.date_to,row_count:compact.count}};
        run.message=`Acquisiti ${compact.count} giochi da ${compact.provider} (${compact.date_from}–${compact.date_to}).`;
        if(run.index>=run.queue.length){run.state='complete';run.phase='done';run.nextDue=null;await saveRun(run);await chrome.alarms.clear(ALARM);return;}
        run.phase='category';run.phaseStartedAt=now();run.nextDue=now()+MIN_PAUSE_MS;
        await saveRun(run);await schedule(MIN_PAUSE_MS);return;
      }
      await pause(run,'Stato interno sconosciuto.');
    }catch(error){
      const m=messageText(error);
      // A regular ASP.NET postback can replace its frame during executeScript.
      // The persisted phase will be retried on the next tab load / timer.
      if(/frame was removed|frame with id|document unloaded|navigation|No frame|Cannot access contents of url/i.test(m)){
        await schedule(3000);return;
      }
      await pause(run,'Errore di lettura: '+m.slice(0,220));
    }
  }finally{busy=false;}
}
async function startBatch(message){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!SITE.test(tab.url||''))throw new Error('Apri https://www.betflag.it/RtpTable.aspx nella scheda attiva.');
  const previous=await getRun();
  if(previous?.state==='running')throw new Error('Esiste già una raccolta in corso.');
  const view=await inspect(tab.id,'inspect');
  if(view.status!=='OK'||view.category.toUpperCase()!=='SLOT')throw new Error('Seleziona prima la categoria SLOT nella pagina Betflag.');
  if(!view.providers.length)throw new Error('Non sono presenti provider disponibili nel menu.');
  const mode=message.mode==='range'?'range':'daily';
  const from=message.from;const to=message.to;
  if(!isDate(to)||!isDate(from)||from>to)throw new Error('Intervallo date non valido.');
  if(mode==='daily'&&from!==to)throw new Error('Per una giornata imposta DAL e AL uguali.');
  const requested=Number(message.count);
  const maxCount=message.count==='all'?view.providers.length:Math.min(Math.max(1,requested||3),10);
  const selectedIndex=Math.max(0,view.providers.findIndex(p=>p.value===view.provider_value));
  const providers=message.count==='all'?view.providers:view.providers.slice(selectedIndex,selectedIndex+maxCount);
  if(!providers.length)throw new Error('Non sono disponibili provider dopo quello selezionato.');
  const days=mode==='daily'?Math.min(Math.max(1,Number(message.days)||1),7):1;
  const queue=[];
  for(let di=0;di<days;di++){
    const date=addDays(to,-di);
    for(const provider of providers)queue.push({provider,from:mode==='daily'?date:from,to:mode==='daily'?date:to});
  }
  if(queue.length>100)throw new Error('Lotto troppo grande: massimo 100 tabelle. Riduci provider o giorni.');
  const run={schema_version:2,kind:'BATCH',id:'rtp-'+new Date().toISOString().replace(/[:.]/g,'-'),
    started_at_utc:new Date().toISOString(),tabId:tab.id,tabUrl:tab.url,mode,
    from,to,days,requested_providers:providers.map(p=>({value:p.value,label:p.label})),
    queue,index:0,captures:[],state:'running',phase:'category',phaseStartedAt:now(),
    nextDue:now()+500,retryKey:null,lastEvidence:null,beforeSubmit:null,
    message:'Avvio raccolta in sequenza, nessun accesso ai conti di gioco.'};
  await saveRun(run);await schedule(500);return {total:queue.length,providers:providers.length,days};
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  (async()=>{
    if(message?.type==='STATUS'){
      const run=await getRun();return {run};
    }
    if(message?.type==='INSPECT_ACTIVE'){
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      if(!tab?.id||!SITE.test(tab.url||''))throw new Error('Apri la pagina www.betflag.it/RtpTable.aspx');
      return {view:await inspect(tab.id,'inspect')};
    }
    if(message?.type==='START')return await startBatch(message);
    if(message?.type==='PAUSE'){
      const run=await getRun();if(run?.state==='running'){run.state='paused';run.message='Sospeso manualmente';await saveRun(run);}await chrome.alarms.clear(ALARM);return {ok:true};
    }
    if(message?.type==='RESUME'){
      const run=await getRun();if(!run||run.state!=='paused')throw new Error('Nessuna raccolta sospesa da riprendere.');
      run.state='running';run.phase='category';run.retryKey=null;run.beforeSubmit=null;
      run.phaseStartedAt=now();run.nextDue=now()+400;
      await saveRun(run);await schedule(400);return {ok:true};
    }
    if(message?.type==='STOP'){
      const run=await getRun();if(run){run.state='stopped';run.message='Interrotto manualmente: i risultati già acquisiti restano esportabili.';await saveRun(run);}await chrome.alarms.clear(ALARM);return {ok:true};
    }
    throw new Error('Comando non supportato');
  })().then(sendResponse,e=>sendResponse({error:messageText(e)}));
  return true;
});
chrome.tabs.onUpdated.addListener((tabId,info)=>{
  if(info.status==='complete')getRun().then(run=>{
    if(run?.state==='running'&&run.tabId===tabId)void tick();
  }).catch(()=>{});
});
chrome.alarms.onAlarm.addListener(a=>{if(a.name===ALARM)void tick();});
chrome.runtime.onStartup.addListener(()=>{getRun().then(run=>{if(run?.state==='running')void schedule(1500);});});
