'use strict';
const $=id=>document.getElementById(id);
let currentRun=null;
const call=async msg=>{
  const result=await chrome.runtime.sendMessage(msg);
  if(result?.error)throw new Error(result.error);
  return result;
};
const iso=s=>{
  if(/^\d{4}-\d{2}-\d{2}$/.test(s||''))return s;
  const m=String(s||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m?`${m[3]}-${m[2]}-${m[1]}`:'';
};
function modeUI(){
  const daily=$('mode').value==='daily';
  $('fromBox').hidden=daily;
  $('daysBox').hidden=!daily;
  if(daily&&$('to').value)$('from').value=$('to').value;
}
function showMessage(msg,bad=false){
  $('status').textContent=msg;
  $('status').className=bad?'danger':'';
}
function render(run){
  currentRun=run;
  const running=run?.state==='running';
  $('start').disabled=running;
  $('pause').disabled=!running;
  $('resume').disabled=run?.state!=='paused';
  $('stop').disabled=!running&&run?.state!=='paused';
  // Export diagnostics also for failed batches with zero captures.
  $('export').disabled=!run;
  if(!run){$('details').textContent='0 / 0';$('bar').style.width='0%';return;}
  const done=run.index||0,total=run.queue?.length||0;
  $('bar').style.width=(total?Math.round(done/total*100):0)+'%';
  const task=run.queue?.[Math.min(done,total-1)];
  const detail=task?` · ${task.provider.label} · ${task.from}${task.to!==task.from?' → '+task.to:''}`:'';
  $('details').textContent=`${done} / ${total} tabelle · ${run.captures?.length||0} salvate${running?detail:''}`;
  const prefix={running:'IN ESECUZIONE',paused:'IN PAUSA',complete:'COMPLETATO',stopped:'INTERROTTO'}[run.state]||'STATO';
  showMessage(prefix+'\n'+(run.message||'')+(running?'\nFase: '+run.phase:''),false);
}
async function readPage(){
  $('pageInfo').textContent='Verifico i controlli della pagina…';
  try{
    const {view}=await call({type:'INSPECT_ACTIVE'});
    if(view.status!=='OK')throw new Error('I controlli non sono visibili: '+view.status);
    const date=iso(view.date_to);
    if(date){$('to').value=date;if(!$('from').value)$('from').value=iso(view.date_from)||date;}
    $('pageInfo').textContent=`Pagina pronta: ${view.providers?.length||0} provider · selezionato: ${view.provider} · periodo: ${view.date_from}–${view.date_to}`;
  }catch(e){$('pageInfo').textContent='Apri www.betflag.it/RtpTable.aspx e seleziona SLOT. '+e.message;}
  modeUI();
}
async function update(){
  try{const response=await call({type:'STATUS'});render(response.run);}catch(e){showMessage('Impossibile leggere lo stato: '+e.message,true);}
}
function saveJSON(data,prefix){
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=prefix+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),12000);
}
async function manualStatus(){
  try{const x=await call({type:'MANUAL_STATUS'});$('manualInfo').textContent=(x.count||0)+' tabelle nel lotto assistito';}
  catch(e){$('manualInfo').textContent=e.message;}
}
$('diagnose').onclick=async()=>{
  try{const result=await call({type:'DIAGNOSE_ACTIVE'});saveJSON(result.diagnostic,'betflag-date-diagnostic');
    showMessage('Diagnostica della pagina esportata. Inviami questo JSON per confrontare calendario e filtro.');}
  catch(e){showMessage('Diagnostica: '+e.message,true);}
};
$('manualCapture').onclick=async()=>{
  try{const r=await call({type:'CAPTURE_ASSISTED'});
    showMessage('Salvata tabella visibile: '+r.saved.provider+' · '+r.saved.from+'–'+r.saved.to+' · '+r.saved.count+' giochi.');
    await manualStatus();}
  catch(e){showMessage('Cattura assistita rifiutata: '+e.message,true);}
};
$('manualExport').onclick=async()=>{
  try{const r=await call({type:'EXPORT_ASSISTED'});saveJSON(r.batch,'betflag-rtp-assistito');
    showMessage('Lotto assistito esportato. Inviami il JSON per verificarlo e importarlo su GitHub.');}
  catch(e){showMessage('Esportazione assistita: '+e.message,true);}
};
$('manualReset').onclick=async()=>{
  if(!window.confirm('Hai già esportato il lotto assistito? L’azzeramento elimina solo le catture locali assistite.'))return;
  try{await call({type:'RESET_ASSISTED'});await manualStatus();showMessage('Lotto assistito azzerato.');}
  catch(e){showMessage(e.message,true);}
};
$('mode').onchange=modeUI;
$('to').onchange=()=>{if($('mode').value==='daily')$('from').value=$('to').value;};
$('refresh').onclick=readPage;
$('start').onclick=async()=>{
  if(currentRun?.state==='running')return;
  const mode=$('mode').value,from=mode==='daily'?$('to').value:$('from').value,to=$('to').value;
  if(!from||!to||from>to){showMessage('Scegli date valide. Per il giornaliero basta AL.',true);return;}
  const count=$('providerCount').value,days=$('days').value;
  if(count==='all'&&!window.confirm('Hai selezionato tutti i provider. La raccolta usa il normale pulsante FILTRA, con pause e controlli, e potrebbe richiedere tempo. Continuare?'))return;
  $('start').disabled=true;
  try{const r=await call({type:'START',mode,from,to,count,days});showMessage(`Lotto avviato: ${r.total} tabelle (${r.providers} provider).`);await update();}
  catch(e){showMessage('Avvio non riuscito: '+e.message,true);}finally{$('start').disabled=false;}
};
$('pause').onclick=async()=>{try{await call({type:'PAUSE'});await update();}catch(e){showMessage(e.message,true);}};
$('resume').onclick=async()=>{try{await call({type:'RESUME'});await update();}catch(e){showMessage(e.message,true);}};
$('stop').onclick=async()=>{try{await call({type:'STOP'});await update();}catch(e){showMessage(e.message,true);}};
$('export').onclick=async()=>{
  const run=currentRun;
  if(!run){showMessage('Nessuna raccolta avviata.',true);return;}
  const output={schema_version:2,kind:'BATCH',started_at_utc:run.started_at_utc,
    exported_at_utc:new Date().toISOString(),mode:run.mode,items_expected:run.queue.length,
    items_captured:run.captures.length,run_state:run.state,
    diagnostic:{phase:run.phase,message:run.message,lastEvidence:run.lastEvidence||null,
      next_task:run.queue?.[run.index]||null},
    captures:run.captures};
  const blob=new Blob([JSON.stringify(output,null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='betflag-rtp-batch-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),12000);
  showMessage('JSON esportato. Se il lotto non ha acquisizioni, contiene la diagnostica per capire il blocco.');
};
void readPage();void update();void manualStatus();setInterval(()=>{void update();},1500);
