(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const STATUS = {
    COUNT_VERIFIED: ['Conteggio verificato', 'Il totale letto coincide con quello mostrato dalla pagina.', ''],
    CAPTURED_UNVERIFIED: ['Da verificare', 'Righe estratte, ma il totale completo non è dimostrabile.', 'warn'],
    DATE_UNVERIFIED: ['Date non verificate', 'Il periodo effettivamente consultato non è verificabile.', 'warn'],
    EMPTY_VERIFIED: ['Nessun risultato confermato', 'La pagina indica esplicitamente che non vi sono risultati.', 'neutral'],
    EMPTY_UNVERIFIED: ['Vuoto da verificare', 'La pagina non ha restituito righe valide.', 'warn'],
    REVIEW_PAGINATION: ['Acquisizione incompleta', 'Paginazione o righe problematiche, non considerare completa.', 'bad'],
    ERROR: ['Errore', 'Il prelievo non è riuscito.', 'bad']
  };
  const state = { latest: {providers:{},daily_providers:{}}, index:{runs:[]}, contributions:{items:[]}, eligibility:{by_provider:[],totals:{}}, snapshot:null,
                  view:'picks', page:0, pageSize:60, term:'', provider:'', quality:'', archiveMode:'daily', snapshotDay:'', dailyDate:'', dailyProvider:'', dailyTerm:'', dailyPage:0, dailyEntries:[], dailyFiles:0, volatility:{items:[]}, pickMode:'5', pickProvider:'', pickTerm:'', pickSort:'rtp', pickLimit:18 };
  const num = new Intl.NumberFormat('it-IT');
  const pct = new Intl.NumberFormat('it-IT', { minimumFractionDigits:2, maximumFractionDigits:2 });
  const text = (value) => String(value ?? '');
  function node(tag, cls, value) { const e=document.createElement(tag); if (cls) e.className=cls; if(value!==undefined) e.textContent=text(value); return e; }
  function clear(e){ e.replaceChildren(); }
  function dt(t){ if (!t) return '—'; const d=new Date(t);return Number.isNaN(d.getTime()) ? String(t) : d.toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Rome'}); }
  function spanTag(status){ const [label,,variant] = STATUS[status] || [status||'Sconosciuto','','neutral']; return node('span','tag'+(variant?' '+variant:''),label); }
  function dateISO(value){
    const s=text(value).trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? m[3]+'-'+m[2]+'-'+m[1] : '';
  }
  function includesDay(p,day){
    const from=dateISO(p.date_from), to=dateISO(p.date_to);
    return Boolean(day && from && to && from<=day && day<=to);
  }
  function allProviders(){
    if(state.snapshot){
      const entries=state.snapshot.providers||[];
      return state.snapshotDay ? entries.filter(p=>includesDay(p,state.snapshotDay)) : entries;
    }
    const key=state.archiveMode === 'daily' ? 'daily_providers' : 'providers';
    return Object.values(state.latest[key]||{});
  }
  function rowsAll(){ return allProviders().flatMap(p=> (p.rows||[]).map(r=>({ ...r,provider:p.provider, status:p.status, from:p.date_from, to:p.date_to,source_url:p.source_url}))); }
  function view(id){
    state.view=id;
    document.querySelectorAll('.view').forEach(e=>e.classList.toggle('show', e.id===id));
    document.querySelectorAll('.nav').forEach(e=>e.classList.toggle('active',e.dataset.view===id));
    const names={picks:'Scelte HIGH / LOW',daily:'Dati giornalieri',overview:'Riepilogo',games:'Cerca slot',history:'Storico RTP',contributions:'Regole bonus',guide:'Informazioni'};
    $('topCrumb').textContent=names[id]||'Dashboard';
    if(id==='daily') renderDaily();
    if(id==='picks') renderPicks();
    if(id==='games') renderGames();
    if(id==='history') renderHistory();
    document.querySelector('.sidebar').classList.remove('open');
    window.scrollTo({top:0,behavior:'instant'});
  }
  function makeRepoLink(){
    const host=window.location.hostname; const part=window.location.pathname.split('/').filter(Boolean);
    if(host.endsWith('.github.io')){
      const owner=host.slice(0,-'.github.io'.length);
      if(owner && /^[\w-]+$/.test(owner)){
        const repo=part.length && !part[0].includes('.') ? part[0] : owner+'.github.io';
        if (/^[\w.-]+$/.test(repo)) $('runAction').href=`https://github.com/${owner}/${repo}/actions/workflows/rtp.yml`;
      }
    }
  }
  function renderOverview(){
    // Display one latest capture per provider, prioritising the single-day
    // capture when both daily and range histories are available.
    const merged=new Map();
    for(const p of Object.values(state.latest.providers||{}))merged.set(p.provider,p);
    for(const p of Object.values(state.latest.daily_providers||{}))merged.set(p.provider,p);
    const providers=[...merged.values()];
    const all=providers.flatMap(p=>p.rows||[]);
    $('statProviders').textContent=num.format(providers.length);
    $('statGames').textContent=num.format(all.length);
    $('statRuns').textContent=num.format((state.index.runs||[]).length);
    const last=state.index.runs?.[0]?.collected_utc||state.latest.last_success_utc;
    $('statLast').textContent=last ? dt(last).split(',')[0] : '—';
    $('statLastNote').textContent=last?dt(last):'nessuna raccolta';
    const status=$('dataStatus');
    const alert=$('alert');
    if(!state.index.runs?.length){
      status.className='status-pill';status.lastChild.textContent=' In attesa dei dati';
      alert.className='alert';alert.textContent='L’applicazione è pronta, ma non contiene dati di Betflag. Avvia la prima acquisizione dal workflow GitHub e verifica il risultato prima di raccogliere tutti i provider.';
    }else{
      const lastRun=state.index.runs[0]; const anyError=lastRun.providers?.some(p=>!['COUNT_VERIFIED','CAPTURED_UNVERIFIED'].includes(p.status));
      status.className='status-pill '+(anyError?'error':'ready');status.lastChild.textContent=anyError?' Verifica necessaria':' Dati acquisiti';
      alert.className='alert '+(anyError?'warning':'');
      alert.textContent=anyError ? 'L’ultima acquisizione contiene errori o valori da verificare. I provider falliti non sovrascrivono gli ultimi dati validi.'
        : 'Acquisizione registrata. Verifica la completezza dei provider: un conteggio non verificato non dimostra l’intero catalogo.';
    }
    const bars=$('providerBars');clear(bars);
    const top=providers.map(p=>({name:p.provider,count:p.rows?.length||0})).sort((a,b)=>b.count-a.count).slice(0,12);
    if(!top.length) bars.append(node('div','empty','Nessun dato presente. Avvia il primo controllo dal workflow GitHub.'));
    else for(const p of top){
      const wrapper=node('div','bar');const line=node('div','bar-title');line.append(node('span','',p.name),node('b','',num.format(p.count)));
      const track=node('div','bartrack');const fill=node('div','barfill');fill.style.width=(100*p.count/Math.max(1,top[0].count))+'%';track.append(fill);wrapper.append(line,track);bars.append(wrapper);
    }
    const quality=$('qualityList');clear(quality);
    if(!providers.length) quality.append(node('div','empty','Non sono ancora disponibili verifiche.'));
    else {
      const counts={};for(const p of providers) counts[p.status]=(counts[p.status]||0)+1;
      for(const [key,value] of Object.entries(counts)){
        const div=node('div','quality-row');div.append(node('span','quality-label',(STATUS[key]?.[0]||key)),node('span','quality-number',num.format(value)));
        quality.append(div);
      }
    }
    const recent=$('recentActivity');clear(recent);
    if(!state.index.runs?.length){recent.className='empty';recent.textContent='Nessuna acquisizione ancora eseguita.';return;}
    recent.className='recent-list';
    const run=state.index.runs[0];
    const title=node('div','recent-meta','Ultima raccolta: '+dt(run.collected_utc)); recent.append(title);
    for(const result of (run.providers||[]).slice(0,10)){
      const row=node('div','recent-row'), main=node('div','recent-main'), col=node('div');
      col.append(node('div','recent-name',result.provider),node('div','recent-meta',num.format(result.count)+' righe'));
      main.append(col);row.append(main,spanTag(result.status));recent.append(row);
    }
    if((run.providers||[]).length>10) recent.append(node('div','recent-meta','Altri '+(run.providers.length-10)+' provider nello storico.'));
  }

  const SHORTLIST_PROVIDERS=new Set(['PRAGMATIC PLAY','PLAYNGO','GAMES GLOBAL','NOVOMATIC GREENTUBE','LIGHT & WONDER','BLUEPRINT','INSPIRED','3 OAKS','ENJOY','OCTOPLAY']);
  function pickNormalize(s){return text(s).normalize('NFKC').toLocaleLowerCase('it-IT').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
  function volatilityMap(){
    return new Map((state.volatility.items||[]).map(x=>[pickNormalize(x.provider)+'|'+pickNormalize(x.game),x]));
  }

  // Lo storico resta descrittivo: non viene usato come segnale predittivo di vincita.
  const HISTORY_PROVIDERS = new Set(['PRAGMATIC PLAY','PLAYNGO','GAMES GLOBAL','NOVOMATIC GREENTUBE','LIGHT & WONDER','BLUEPRINT','INSPIRED','3 OAKS','ENJOY','OCTOPLAY']);
  let historyDB=null;
  const historyCache=new Map();
  function historyISO(value){
    const s=text(value).trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m?m[3]+'-'+m[2]+'-'+m[1]:'';
  }
  async function historyOpen(){
    if(historyDB)return historyDB;
    if(!('indexedDB' in window))throw new Error('Archiviazione browser non supportata');
    historyDB=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('betflag-lab-history-v1',1);
      req.onupgradeneeded=()=>{
        if(!req.result.objectStoreNames.contains('daily'))req.result.createObjectStore('daily',{keyPath:'key'});
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    return historyDB;
  }
  async function historyRestore(){
    try{
      const db=await historyOpen();
      const saved=await new Promise((resolve,reject)=>{
        const req=db.transaction('daily','readonly').objectStore('daily').getAll();
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      historyCache.clear();
      for(const entry of saved)historyCache.set(entry.key,entry);
      historyStatusUpdate();
    }catch(error){$('historyStatus').textContent='Storico locale non disponibile: '+error.message;}
  }
  async function loadPublishedDaily(){
    const manifest=await json('rtp-imports/manifest.json',{files:[]});
    const names=manifest.files||[];
    let acquired=0;
    for(const file of names){
      const response=await json('rtp-imports/'+file,{captures:[]});
      for(const entry of response.captures||[]){
        if(!HISTORY_PROVIDERS.has(entry.provider) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(entry.day)||!Array.isArray(entry.rows)) continue;
        const key=entry.provider+'|'+entry.day;
        const rows=entry.rows.filter(r=>Array.isArray(r)&&r[0]&&Number.isFinite(Number(r[1]))).map(r=>[String(r[0]),Number(r[1]),Number(r[2])]);
        if(!rows.length)continue;
        if(!historyCache.has(key))historyCache.set(key,{key,day:entry.day,provider:entry.provider,rows});
        acquired++;
      }
    }
    state.dailyFiles=names.length;
    state.dailyEntries=[...historyCache.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.provider.localeCompare(b.provider));
    historyIndexRebuild();
    historyStatusUpdate();
    renderDaily();renderPicks();
    return acquired;
  }
  let historyByGame=new Map();
  function historyIndexRebuild(){
    historyByGame=new Map();
    for(const item of historyCache.values()){
      for(const row of item.rows){
        const key=pickNormalize(item.provider)+'|'+pickNormalize(row[0]);
        if(!historyByGame.has(key))historyByGame.set(key,[]);
        historyByGame.get(key).push({day:item.day,observed:Number(row[1]),theoretical:Number(row[2])});
      }
    }
    for(const v of historyByGame.values())v.sort((a,b)=>b.day.localeCompare(a.day));
  }
  function renderDaily(){
    if(!$('dailyBody'))return;
    const entries=[...historyCache.values()];
    const days=[...new Set(entries.map(e=>e.day))].sort().reverse();
    const daySelect=$('dailyDate'),oldDay=state.dailyDate;
    clear(daySelect);
    for(const d of days){const op=node('option','',d.split('-').reverse().join('/'));op.value=d;daySelect.append(op);}
    state.dailyDate=days.includes(oldDay)?oldDay:days[0]||'';
    daySelect.value=state.dailyDate;
    const providers=[...new Set(entries.filter(x=>x.day===state.dailyDate).map(x=>x.provider))].sort();
    const pSelect=$('dailyProvider'),oldProvider=state.dailyProvider;
    clear(pSelect);
    const any=node('option','','Tutti i provider');any.value='';pSelect.append(any);
    for(const name of providers){const op=node('option','',name);op.value=name;pSelect.append(op);}
    state.dailyProvider=providers.includes(oldProvider)?oldProvider:'';
    pSelect.value=state.dailyProvider;
    const term=pickNormalize(state.dailyTerm);
    const rows=entries.filter(e=>e.day===state.dailyDate&&(!state.dailyProvider||e.provider===state.dailyProvider))
       .flatMap(e=>e.rows.map(r=>({provider:e.provider,game:r[0],observed:Number(r[1]),theoretical:Number(r[2])})))
       .filter(r=>!term||pickNormalize(r.game+' '+r.provider).includes(term));
    $('dailyDays').textContent=num.format(days.length);
    $('dailyAcquisitions').textContent=num.format(entries.length);
    $('dailyLast').textContent=days[0]?days[0].split('-').reverse().join('/'):'—';
    $('dailyRowCount').textContent=num.format(rows.length);
    const rangeStart='2026-10-15',rangeEnd='2026-12-05';
    let gaps=0;
    for(let d=new Date(rangeStart+'T12:00:00Z');d<=new Date(rangeEnd+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1)){
      if(!days.includes(d.toISOString().slice(0,10)))gaps++;
    }
    $('dailyMessage').textContent=days.length?('Archivio pubblicato: '+state.dailyFiles+' lotti JSON · '+gaps+' giornate mancanti tra 15/10 e 05/12/2026. Non sono aggiornamenti live.'):
      'Nessun dato giornaliero archiviato. Il sito non inventa gli RTP mancanti.';
    const pageSize=80,maxPage=Math.max(0,Math.ceil(rows.length/pageSize)-1);
    state.dailyPage=Math.max(0,Math.min(state.dailyPage,maxPage));
    const body=$('dailyBody');clear(body);
    for(const row of rows.slice(state.dailyPage*pageSize,(state.dailyPage+1)*pageSize)){
      const tr=node('tr');
      tr.append(node('td','',row.provider),node('td','',row.game),node('td','mono',pct.format(row.observed)+'%'),
        node('td','mono',Number.isFinite(row.theoretical)?pct.format(row.theoretical)+'%':'—'));
      body.append(tr);
    }
    if(!rows.length){const tr=node('tr'),td=node('td','tableempty','Nessun dato per questa giornata e questi filtri');td.colSpan=4;tr.append(td);body.append(tr);}
    $('dailyPageLabel').textContent='Pagina '+(state.dailyPage+1)+' di '+(maxPage+1);
    $('dailyPrev').disabled=state.dailyPage===0;$('dailyNext').disabled=state.dailyPage>=maxPage;
  }
  function historyStatusUpdate(){
    const dates=new Set([...historyCache.values()].map(x=>x.day));
    $('historyStatus').textContent=historyCache.size
      ? historyCache.size+' acquisizioni giornaliere · '+dates.size+' giorni distinti disponibili (archivio pubblicato e locale).'
      : 'L’archivio pubblicato viene caricato automaticamente; puoi aggiungere altri JSON dal dispositivo.';
  }
  async function historyPut(record){
    const db=await historyOpen();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('daily','readwrite');
      tx.objectStore('daily').put(record);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
    historyCache.set(record.key,record);
  }
  async function historyImport(files){
    let imported=0,rejected=0;
    $('historyStatus').textContent='Lettura e salvataggio dei lotti…';
    for(const file of files){
      try{
        const data=JSON.parse(await file.text());
        const captures=Array.isArray(data.captures)?data.captures:[];
        for(const c of captures){
          const from=historyISO(c.date_from),to=historyISO(c.date_to);
          if(!HISTORY_PROVIDERS.has(c.provider)||!from||from!==to||!Array.isArray(c.rows)||!c.rows.length){rejected++;continue;}
          const rows=c.rows.filter(r=>text(r.game).trim()&&Number.isFinite(Number(r.observed_pct))).map(r=>[text(r.game),Number(r.observed_pct)]);
          if(!rows.length){rejected++;continue;}
          await historyPut({key:c.provider+'|'+from,day:from,provider:c.provider,rows});
          imported++;
        }
      }catch(err){rejected++;console.warn('Importazione lotto',file.name,err);}
    }
    historyStatusUpdate();
    $('historyStatus').textContent += ' Ultimo import: '+imported+' acquisizioni'+(rejected?', '+rejected+' non utilizzabili':'')+'.';
    historyIndexRebuild();renderDaily();renderPicks();
  }
  function historyStats(provider,game){
    const values=historyByGame.get(pickNormalize(provider)+'|'+pickNormalize(game))||[];
    const valid=values.map(x=>x.observed).filter(Number.isFinite);
    return {days:valid.length,latest:values[0]||null,
       min:valid.length?Math.min(...valid):null,max:valid.length?Math.max(...valid):null,
       theoretical:values.find(x=>Number.isFinite(x.theoretical)&&x.theoretical>0)?.theoretical||null};
  }
  function conversionFor(game,provider){
    const c=state.contributions||{};
    const rules=Array.isArray(c.rules)?c.rules:[];
    const exact=rules.find(rule=>rule.type==='exact_game'&&pickNormalize(rule.provider)===pickNormalize(provider)&&pickNormalize(rule.game)===pickNormalize(game));
    if(exact&&Number.isFinite(Number(exact.contribution_pct)))return {pct:Number(exact.contribution_pct),kind:'eccezione provider',date:c.snapshot_date};
    if(c.provider_status?.[provider]==='NEEDS_REVIEW')return {pct:null,kind:'tabella provider non verificata',date:c.snapshot_date};
    const fallback=rules.find(rule=>rule.type==='default_for_unlisted_slot');
    if(fallback&&Number.isFinite(Number(fallback.contribution_pct)))return {pct:Number(fallback.contribution_pct),kind:'slot non elencata (regola provvisoria)',date:c.snapshot_date};
    return {pct:null,kind:'non verificata',date:null};
  }
  function recommendedData(){
    const available=new Map();
    for(const p of Object.values(state.latest.providers||{}))if(SHORTLIST_PROVIDERS.has(p.provider))available.set(p.provider,p);
    for(const p of Object.values(state.latest.daily_providers||{}))if(SHORTLIST_PROVIDERS.has(p.provider))available.set(p.provider,p);
    const classifications=volatilityMap();
    const results=[];
    for(const v of (state.volatility.items||[])){
      if(!SHORTLIST_PROVIDERS.has(v.provider)||/jackpots?|\bjpk\b|\bjk\b|\bjp\b/i.test(v.game))continue;
      if(![1,2,3,4,5].includes(Number(v.volatility)))continue;
      const rows=available.get(v.provider)?.rows||[];
      const row=rows.find(x=>pickNormalize(x.game)===pickNormalize(v.game));
      const history=historyStats(v.provider,v.game);
      const theoretical=Number(row?.theoretical_pct ?? v.rtp_theoretical ?? history.theoretical);
      if(!Number.isFinite(theoretical)||theoretical<=0||theoretical>100)continue;
      const conversion=conversionFor(v.game,v.provider);
      if(conversion.pct==null || conversion.pct<90)continue; // vincolo minimo: mai proporre sotto il 90% o ignoti
      results.push({game:v.game,provider:v.provider,volatility:Number(v.volatility),image_url:v.image_url||null,rtp:theoretical,conversion,from:available.get(v.provider)?.date_from||null,status:available.get(v.provider)?.status||'CATALOGUE',history});
    }
    return results;
  }
  function renderEligibility(){
    const a=state.eligibility||{},t=a.totals||{},list=Array.isArray(a.by_provider)?a.by_provider:[];
    const summary=$('eligibilitySummary'),body=$('eligibilityBody');
    if(!summary||!body)return;
    summary.textContent=num.format(t.eligible||0)+' ammesse (di cui '+num.format(t.default_eligible||0)+' con default provvisorio) · '+num.format(t.excluded_below_90||0)+' sotto 90% · '+num.format(t.excluded_jackpot||0)+' jackpot esclusi · '+num.format(t.unverified_regular||0)+' conversione non verificata · su '+num.format(t.catalogued||0)+' catalogate.';
    clear(body);
    for(const p of list){
      const tr=node('tr');
      tr.append(node('td','',p.provider));
      for(const v of [1,2,3,4,5])tr.append(node('td','mono',num.format(p.by_volatility?.[v]?.eligible||0)));
      tr.append(node('td','mono',num.format(p.eligible||0)));
      body.append(tr);
    }
    const tr=node('tr','eligibility-total');tr.append(node('td','','TOTALE'));
    for(const v of [1,2,3,4,5])tr.append(node('td','mono',num.format(list.reduce((s,p)=>s+(p.by_volatility?.[v]?.eligible||0),0))));
    tr.append(node('td','mono',num.format(t.eligible||0)));body.append(tr);
    $('eligibilityNote').textContent='Fonte: tabelle per provider Betflag acquisite il 04/12/2026, 547 eccezioni esplicite; slot non elencate 100% solo come regola generale provvisoria. Esclusi jackpot per nome. La completezza delle catture e il bonus CIE specifico richiedono verifica.';
  }
  function renderPicks(){
    const select=$('pickProvider'),old=select.value||state.pickProvider;
    const all=recommendedData();
    const names=[...new Set(all.map(x=>x.provider))].sort((a,b)=>a.localeCompare(b,'it'));
    clear(select);const allOpt=node('option','','Tutti i provider classificati');allOpt.value='';select.append(allOpt);
    for(const name of names){const opt=node('option','',name);opt.value=name;select.append(opt);}
    select.value=names.includes(old)?old:'';
    state.pickProvider=select.value;
    const mode=state.pickMode,term=pickNormalize(state.pickTerm);
    if(mode==='low'){
      $('pickSource').textContent='LOW: 10 slot di volatilità 1 e 120 slot di volatilità 2 fornite dall’utente; mostra solo gli abbinamenti con RTP e contribuzione ≥ 90%';
    }
    const matches=all.filter(x=>(mode==='all'||(mode==='low'&&[1,2].includes(x.volatility))||x.volatility===Number(mode))&&(!state.pickProvider||x.provider===state.pickProvider)&&(!term||pickNormalize(x.game+' '+x.provider).includes(term)));
    matches.sort((a,b)=>state.pickSort==='name'
      ? a.game.localeCompare(b.game,'it')
      : (b.conversion.pct??-1)-(a.conversion.pct??-1)||b.rtp-a.rtp||b.history.days-a.history.days||a.game.localeCompare(b.game,'it'));
    $('pickCount').textContent=num.format(matches.length)+' slot con RTP teorico e contribuzione ≥ 90% · '+num.format(all.length)+' ammesse al filtro';
    const covered=matches.filter(x=>x.history.days>0);
    $('pickSource').textContent=historyCache.size
      ? historyCache.size+' acquisizioni giornaliere importate nel browser'
      : 'Storico giornaliero non importato sul dispositivo';
    $('pickAnalysis').textContent=matches.length
      ? 'Prima scelta tecnica: '+matches[0].game+' ('+matches[0].provider+'), volatilità '+matches[0].volatility+', RTP teorico '+pct.format(matches[0].rtp)+'%. Contribuzione al turnover: '+(matches[0].conversion.pct==null?'non verificata':matches[0].conversion.pct+'% (tabella SLOT del '+matches[0].conversion.date+')')+'. '+(covered.length?covered.length+' slot della selezione hanno storico giornaliero consultabile.':'Importa i JSON per confrontare la copertura storica.')+' Le slot mostrate superano il filtro ≥90% secondo lo snapshot disponibile, ma il default 100% resta provvisorio; lo storico non prevede vincite.'
      : 'Nessuna slot disponibile per questi filtri.';
    const root=$('pickGrid');clear(root);
    for(const [i,x] of matches.slice(0,state.pickLimit).entries()){
      const card=node('article','pick-card');
      const heading=node('div','pick-card-top');heading.append(node('span','pick-provider',x.provider),node('span','pick-vol','VOL '+x.volatility));card.append(heading);
      if(x.image_url && /^https:\/\/cdn-ltm\.betflag\.it\/casino\/image\/game\//.test(x.image_url)){
        const photo=node('img','pick-image');
        photo.src=x.image_url;photo.alt='Immagine slot '+x.game;photo.loading='lazy';photo.decoding='async';
        photo.referrerPolicy='no-referrer';
        card.append(photo);
      }
      card.append(node('h3','pick-name',(i===0&&state.pickSort==='rtp'?'★ Prima scelta · ':'')+x.game));
      const number=node('div','pick-rtp');number.append(node('strong','',pct.format(x.rtp)+'%'),node('small','','RTP teorico'));card.append(number);
      const properties=node('div','pick-properties');
      properties.append(node('span','','Storico: '+x.history.days+' giornate disponibili'));
      if(x.history.latest){
        properties.append(node('span','','Ultimo RTP osservato: '+pct.format(x.history.latest.observed)+'% · '+x.history.latest.day));
        properties.append(node('span','','Intervallo storico osservato: '+pct.format(x.history.min)+'–'+pct.format(x.history.max)+'% (non predittivo)'));
      }
      const rate=x.conversion;
      properties.append(node('span','pick-conversion',rate.pct==null?'Contributo al turnover: non verificato':'Contributo al turnover: '+rate.pct+'% · '+rate.kind));
      if(rate.date)properties.append(node('span','','Regola SLOT Betflag · snapshot '+rate.date+' · applicabilità al bonus da controllare'));
      card.append(properties);
      const button=node('button','pick-open','Apri scheda nel catalogo →');
      button.type='button';
      button.onclick=()=>{
        state.snapshot=null;state.snapshotDay='';state.archiveMode=(state.latest.daily_providers||{})[x.provider]?'daily':'rolling';
        $('rangeMode').value=state.archiveMode==='daily'?'daily':'rolling';
        state.provider=x.provider;state.term=x.game;state.quality='';state.page=0;
        $('gameSearch').value=x.game;$('qualityFilter').value='';
        view('games');$('providerFilter').value=x.provider;
      };
      card.append(button);root.append(card);
    }
    if(!matches.length)root.append(node('div','empty','Nessuna slot con contribuzione ≥ 90% disponibile per questi filtri.'));
    const footer=$('pickFooter');clear(footer);
    if(matches.length>state.pickLimit){
      const more=node('button','pick-more','Mostra altre '+Math.min(18,matches.length-state.pickLimit)+' slot ↓');
      more.onclick=()=>{state.pickLimit+=18;renderPicks();};footer.append(more);
    }
  }

  function populateProviders(){
    const select=$('providerFilter');const old=select.value;
    clear(select);const all=node('option','','Tutti i provider');all.value='';select.append(all);
    const names=[...new Set(allProviders().map(p=>p.provider))].sort((a,b)=>a.localeCompare(b,'it'));
    for(const name of names){const opt=node('option','',name);opt.value=name;select.append(opt)}
    if([...select.options].some(o=>o.value===old))select.value=old;else {select.value='';state.provider='';}
  }
  function currentRows(){ const term=state.term.toLocaleLowerCase('it-IT');return rowsAll().filter(r=>
    (!state.provider||r.provider===state.provider)&&(!state.quality||r.status===state.quality)&&
    (!term||r.game.toLocaleLowerCase('it-IT').includes(term)||r.provider.toLocaleLowerCase('it-IT').includes(term))
  ).sort((a,b)=>a.provider.localeCompare(b.provider,'it')||a.game.localeCompare(b.game,'it')); }
  function renderGames(){
    $('latestView').hidden=!state.snapshot;
    populateProviders();
    const available=allProviders();
    $('quickSlots').textContent=num.format(available.reduce((sum,p)=>sum+(p.rows?.length||0),0));
    $('quickProviders').textContent=num.format(new Set(available.map(p=>p.provider)).size);
    $('quickPeriod').textContent=state.snapshot?'Storico selezionato':state.archiveMode==='daily'?'Giornaliero':'Intervallo';
    const unverified=available.filter(p=>p.status!=='COUNT_VERIFIED').length;
    $('quickQuality').textContent=available.length ? (unverified ? 'Da verificare ('+unverified+')' : 'Verificata') : 'Nessun dato';
    const rows=currentRows(), total=Math.max(1,Math.ceil(rows.length/state.pageSize));state.page=Math.max(0,Math.min(state.page,total-1));
    $('gamesCount').textContent=num.format(rows.length)+' righe'+(state.snapshot ? ' · snapshot storico '+dt(state.snapshot.collected_utc) : (state.archiveMode === 'daily' ? ' · ultimi RTP giornalieri' : ' · ultime finestre mobili'));
    const tbody=$('gamesBody');clear(tbody);
    if(!rows.length){const tr=node('tr'),td=node('td','tableempty','Nessuna slot corrisponde ai filtri o nessuna acquisizione disponibile.');td.colSpan=7;tr.append(td);tbody.append(tr)}
    for(const r of rows.slice(state.page*state.pageSize,(state.page+1)*state.pageSize)){
      const tr=node('tr');tr.append(node('td','',r.provider),node('td','',r.game));
      tr.append(node('td','mono',pct.format(r.observed_pct)+'%'),node('td','mono',pct.format(r.theoretical_pct)+'%'));
      const diff=r.observed_pct-r.theoretical_pct;
      tr.append(node('td','mono '+(diff>0?'positive':diff<0?'negative':''),(diff>0?'+':'')+pct.format(diff)+' pp'));
      tr.append(node('td','mono',(r.from||'?')+' / '+(r.to||'?')));
      const badge=node('td');badge.append(spanTag(r.status));tr.append(badge);tbody.append(tr);
    }
    $('pageLabel').textContent='Pagina '+(state.page+1)+' di '+total;
    $('prevPage').disabled=state.page===0;$('nextPage').disabled=state.page>=total-1;
  }
  function csvExport(){
    const rows=currentRows();if(!rows.length){window.alert('Nessuna riga da esportare.');return;}
    const columns=['Provider','Slot','RTP osservato (%)','RTP teorico (%)','Scostamento (pp)','Dal','Al','Qualità','Fonte'];
    const escapeCSV=(v)=>{
      let val=text(v);
      if(/^[\s]*[=+@-]/.test(val) && !/^-?\d+(?:[.,]\d+)?$/.test(val))val="'"+val;
      return '"'+val.replaceAll('"','""')+'"';
    };
    const lines=[columns,...rows.map(r=>[r.provider,r.game,pct.format(r.observed_pct),pct.format(r.theoretical_pct),pct.format(r.observed_pct-r.theoretical_pct),r.from,r.to,r.status,r.source_url||''])];
    const csv='\ufeff'+lines.map(x=>x.map(escapeCSV).join(';')).join('\r\n');
    const objectUrl=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=objectUrl;link.download='betflag-rtp-'+new Date().toISOString().slice(0,10)+'.csv';
    link.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),4000);
  }
  function historyKind(p){
    if(p.window_type==='daily'||p.window_type==='range') return p.window_type;
    const from=dateISO(p.date_from),to=dateISO(p.date_to);
    if(from&&to) return from===to?'daily':'range';
    return 'unverified';
  }
  function historyMatches(p,mode,day,provider){
    if(provider && p.provider!==provider) return false;
    if(mode!=='all' && historyKind(p)!==mode) return false;
    if(day && !includesDay(p,day)) return false;
    return true;
  }
  async function renderHistory(){
    const providerSelect=$('historyProvider');const selectedProvider=providerSelect.value;
    const unique=[...new Set((state.index.runs||[]).flatMap(r=>(r.providers||[]).map(p=>p.provider)))].sort((a,b)=>a.localeCompare(b,'it'));
    clear(providerSelect);
    const any=node('option','','Tutti i provider');any.value='';providerSelect.append(any);
    for(const name of unique){const option=node('option','',name);option.value=name;providerSelect.append(option);}
    providerSelect.value=unique.includes(selectedProvider)?selectedProvider:'';
    const mode=$('historyMode').value,day=$('historyDay').value,provider=providerSelect.value;
    const matching=(state.index.runs||[]).filter(r=>(r.providers||[]).some(p=>historyMatches(p,mode,day,provider)));
    const select=$('runFilter');const current=select.value;clear(select);
    if(!matching.length){
      const opt=node('option','','Nessun risultato');opt.value='';select.append(opt);
      $('runMeta').textContent='Nessuna acquisizione per i filtri selezionati.';
      clear($('historyResults'));$('historyResults').append(node('div','empty','Non ci sono acquisizioni registrate per questo giorno, intervallo o provider.'));
      return;
    }
    for(const run of matching){
      const selectedEntries=(run.providers||[]).filter(p=>historyMatches(p,mode,day,provider));
      const kinds=[...new Set(selectedEntries.map(historyKind))];
      const label=kinds.length===1 ? (kinds[0]==='daily'?'Giornaliero':kinds[0]==='range'?'Intervallo':'Non verificato') : 'Periodi misti';
      const dates=[...new Set(selectedEntries.map(p=>p.date_from && p.date_to ? (p.date_from===p.date_to?p.date_from:p.date_from+'–'+p.date_to) : 'date non note'))];
      const when=dates.length===1?dates[0]:dates.length+' periodi';
      const opt=node('option','',label+' · '+when+' · '+selectedEntries.length+' provider · acquisito '+dt(run.collected_utc));
      opt.value=run.run_id;select.append(opt);
    }
    if(matching.some(r=>r.run_id===current))select.value=current;
    const selected=matching.find(r=>r.run_id===select.value)||matching[0];
    const visible=(selected.providers||[]).filter(p=>historyMatches(p,mode,day,provider));
    $('runMeta').textContent=num.format(visible.length)+' risultati nel lotto · '+num.format(selected.ok)+' provider con dati su '+num.format(selected.total)+' esaminati';
    const root=$('historyResults');clear(root);
    const list=node('div','run-grid');
    for(const p of visible){
      const item=node('div','history-item'),info=node('div');
      const period=(p.date_from && p.date_to)?(p.date_from===p.date_to?p.date_from:p.date_from+' → '+p.date_to):'periodo non verificato';
      info.append(node('h3','',p.provider+' · '+period),node('p','',num.format(p.count)+' righe · '+(p.message||'Nessuna nota')));
      item.append(info,spanTag(p.status));list.append(item);
    }
    root.append(list);
    const button=node('button','btn-main','Apri le slot di questa acquisizione →');button.style.marginTop='20px';
    button.onclick=async()=>{
      button.disabled=true;button.textContent='Caricamento…';
      try{
        const response=await fetch('./data/'+selected.path,{cache:'no-store'});
        if(!response.ok)throw new Error('HTTP '+response.status);
        const snapshot=await response.json();if(!Array.isArray(snapshot.providers))throw new Error('Formato snapshot non valido');
        state.snapshot=snapshot;state.snapshotDay=day;state.page=0;state.provider=provider;state.term='';state.quality='';
        $('gameSearch').value='';$('qualityFilter').value='';
        view('games');$('gamesCount').title='Dati storici';
      }catch(err){window.alert('Non riesco ad aprire lo snapshot: '+err.message)}
      finally{button.disabled=false;button.textContent='Apri le slot di questa acquisizione →'}
    };
    root.append(button);
  }
  function renderContributions(){
    const container=$('contributionsList');clear(container);
    const rules=state.contributions.rules||[];
    if(rules.length){
      const summary=node('div','callout','Tabella SLOT del '+state.contributions.snapshot_date+
        ': '+rules.filter(x=>x.type==='exact_game').length+' eccezioni per provider, anche sotto il 90%. Per le slot non elencate la regola generale è 100%, salvo fonte incompleta; OCTOPLAY da verificare. Non è un RTP.');
      container.append(summary);
    }
    const items=state.contributions.items||[];
    if(!items.length){if(!rules.length)container.append(node('div','empty','Nessuna regola caricata.'));return;}
    const table=node('div','table-wrap'),grid=node('table');const thead=node('thead'),hr=node('tr');
    ['Provider / categoria','Contributo','Bonus','Validità','Fonte'].forEach(c=>hr.append(node('th','',c)));thead.append(hr);grid.append(thead);
    const tbody=node('tbody');for(const item of items){const tr=node('tr');
      tr.append(node('td','',item.provider||item.category||'—'),node('td','',item.contribution_pct==null?'—':pct.format(item.contribution_pct)+'%'),node('td','',item.bonus||'—'),node('td','',item.validity||'—'));
      const td=node('td'),url=text(item.source_url);
      if(/^https:\/\//.test(url)){const a=node('a','','Apri fonte ↗');a.href=url;a.rel='noopener noreferrer';a.target='_blank';td.append(a)}else td.textContent='Fonte non verificata';tr.append(td);tbody.append(tr);
    }grid.append(tbody);table.append(grid);container.append(table);
  }
  async function json(path, fallback){try{const response=await fetch('./data/'+path,{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);return await response.json();}catch(err){console.warn('Caricamento '+path,err);return fallback;}}
  async function init(){
    makeRepoLink();
    document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>view(b.dataset.view));
    $('dailyReload').onclick=()=>{void loadPublishedDaily();};
    $('dailyDate').onchange=e=>{state.dailyDate=e.target.value;state.dailyProvider='';state.dailyPage=0;renderDaily();};
    $('dailyProvider').onchange=e=>{state.dailyProvider=e.target.value;state.dailyPage=0;renderDaily();};
    $('dailySearch').oninput=e=>{state.dailyTerm=e.target.value;state.dailyPage=0;renderDaily();};
    $('dailyPrev').onclick=()=>{state.dailyPage--;renderDaily();};
    $('dailyNext').onclick=()=>{state.dailyPage++;renderDaily();};
    $('picksSearchAll').onclick=()=>view('games');
    $('historyImport').onchange=e=>{void historyImport([...e.target.files]);};
    $('pickMode').onchange=e=>{state.pickMode=e.target.value;state.pickLimit=18;renderPicks();};
    $('pickProvider').onchange=e=>{state.pickProvider=e.target.value;state.pickLimit=18;renderPicks();};
    $('pickSearch').oninput=e=>{state.pickTerm=e.target.value;state.pickLimit=18;renderPicks();};
    $('pickSort').onchange=e=>{state.pickSort=e.target.value;state.pickLimit=18;renderPicks();};
    $('showGames').onclick=()=>view('games');$('goHistory').onclick=()=>view('history');
    $('quickHistory').onclick=()=>view('history');
    $('quickBonus').onclick=()=>view('contributions');
    document.addEventListener('keydown',e=>{
      if(e.key==='/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')){e.preventDefault();view('games');$('gameSearch').focus();}
      if(e.key==='Escape' && document.activeElement===$('gameSearch')){$('gameSearch').value='';state.term='';state.page=0;renderGames();$('gameSearch').blur();}
    });
    $('menuToggle').onclick=()=>document.querySelector('.sidebar').classList.toggle('open');
    $('rangeMode').onchange=e=>{
      state.archiveMode=e.target.value==='daily'?'daily':'rolling';
      state.snapshot=null;state.snapshotDay='';state.provider='';state.page=0;renderGames();
    };
    $('providerFilter').onchange=e=>{state.provider=e.target.value;state.page=0;renderGames();};
    $('gameSearch').oninput=e=>{state.term=e.target.value;state.page=0;renderGames();};
    $('qualityFilter').onchange=e=>{state.quality=e.target.value;state.page=0;renderGames();};
    $('csvExport').onclick=csvExport;
    $('latestView').onclick=()=>{state.snapshot=null;state.snapshotDay='';state.page=0;state.provider='';state.quality='';state.term='';$('gameSearch').value='';$('qualityFilter').value='';renderGames();};
    $('prevPage').onclick=()=>{state.page--;renderGames();};$('nextPage').onclick=()=>{state.page++;renderGames();};
    $('runFilter').onchange=renderHistory;
    $('historyMode').onchange=renderHistory;
    $('historyDay').onchange=renderHistory;
    $('historyProvider').onchange=renderHistory;
    $('historyClear').onclick=()=>{ $('historyMode').value='all';$('historyDay').value='';$('historyProvider').value='';renderHistory(); };
    const data=await Promise.all([json('latest.json',{providers:{}}),json('index.json',{runs:[]}),json('contributions.json',{items:[]}),json('slot-volatility.json',{items:[]}),json('slot-eligibility.json',{by_provider:[],totals:{}})]);
    [state.latest,state.index,state.contributions,state.volatility,state.eligibility]=data;
    if(!state.latest.providers || typeof state.latest.providers!=='object') state.latest.providers={};
    if(!state.latest.daily_providers || typeof state.latest.daily_providers!=='object') state.latest.daily_providers={};
    if(!Array.isArray(state.index.runs))state.index.runs=[];
    await historyRestore();
    renderOverview();renderContributions();renderGames();renderEligibility();renderPicks();
    void loadPublishedDaily().catch(error=>{console.warn('Archivio giornaliero',error);$('dailyMessage').textContent='Impossibile leggere i lotti pubblicati: '+error.message;});
    const legend=$('legendList');for(const [key,def] of Object.entries(STATUS)){const item=node('div','legend-item');item.append(spanTag(key),node('p','',def[1]));legend.append(item);}
    const params=new URLSearchParams(location.search); if(['picks','daily','overview','games','history','contributions','guide'].includes(params.get('tab')))view(params.get('tab'));
  }
  init();
})();
