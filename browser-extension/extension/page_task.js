'use strict';
// Executed inside a Betflag frame through chrome.scripting.executeScript.
// This function must remain self-contained: Chrome serializes it independently.
function betflagPageTask(command) {
  const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const txt = e => norm(e?.innerText || e?.textContent || '');
  const url = location.origin + location.pathname;
  const result = {status:'NO_FORM',url};
  if (location.hostname !== 'www.betflag.it' || !/^\/RtpTable\.aspx$/i.test(location.pathname)) {
    return {status:'WRONG_PAGE',url};
  }
  const category = document.getElementById('Content_body_DropDownListSection');
  const provider = document.getElementById('Content_body_DropDownListProvider');
  const from = document.getElementById('dataDa');
  const to = document.getElementById('dataA');
  const filter = document.getElementById('Content_body_FilterButton');
  if (!category || !provider || !from || !to || !filter) return result;
  const options = [...provider.options].filter(o => !o.disabled && o.value && o.textContent.trim() &&
      !/^(?:tutti|seleziona|scegli|choose|select)(?:\b|\s|$)/i.test(o.textContent.trim()))
    .map(o => ({value:o.value,label:norm(o.textContent)}));
  const selected = el => norm(el.selectedOptions?.[0]?.textContent);
  const basics = {status:'OK',url,category:selected(category),provider:selected(provider),
    provider_value:provider.value,date_from:from.value,date_to:to.value,providers:options,
    page_epoch:(typeof performance!=='undefined'?performance.timeOrigin:null)};
  const action = command?.action || 'inspect';
  if (action === 'inspect') return basics;
  if (action === 'diagnose') {
    const fields=[from,to].map(el=>({
      id:el.id,name:el.name||'',type:el.type,readOnly:el.readOnly,
      disabled:el.disabled,value:el.value,defaultValue:el.defaultValue,
      classList:[...el.classList].slice(0,15),
      dataset_keys:Object.keys(el.dataset).slice(0,20),
      onchange_inline:Boolean(el.getAttribute('onchange')),
      onblur_inline:Boolean(el.getAttribute('onblur')),
      calendar_button_nearby:Boolean(el.parentElement?.querySelector('button,.ui-datepicker-trigger,.input-group-addon,.fa-calendar'))
    }));
    const host=from.form||filter.form;
    const hiddenDateNames=host?[...host.querySelectorAll('input[type="hidden"]')]
      .filter(el=>/date|data|period|from|to|giorn|intervall/i.test((el.name||'')+' '+(el.id||'')))
      .slice(0,30).map(el=>({id:el.id,name:el.name})):[];
    return {...basics,status:'DIAGNOSE',date_fields:fields,
      date_field_names_empty:fields.every(x=>!x.name),
      filter_type:filter.type,filter_has_inline_onclick:Boolean(filter.getAttribute('onclick')),
      form_method:host?.method||null,form_id:host?.id||null,
      form_has_inline_onsubmit:Boolean(host?.getAttribute('onsubmit')),
      hidden_date_field_names:hiddenDateNames,
      datepicker_elements:document.querySelectorAll('.datepicker,.ui-datepicker,.air-datepicker,.daterangepicker,.flatpickr-calendar').length,
      table_rows:Math.max(0,...[...document.querySelectorAll('table')].map(t=>t.rows?.length||0))};
  }


  function changeSelect(el, value) {
    if (![...el.options].some(o => o.value === value && !o.disabled)) {
      return {status:'NOT_AVAILABLE',reason:'Opzione assente o disabilitata'};
    }
    if (el.value === value) return {status:'ALREADY'};
    el.value = value;
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
    return {status:'CHANGED'};
  }
  if (action === 'category') {
    const o=[...category.options].find(o => norm(o.textContent).toUpperCase() === 'SLOT');
    if (!o) return {...basics,status:'NOT_AVAILABLE',reason:'Categoria SLOT assente'};
    const changed = changeSelect(category,o.value);
    return {...basics,...changed};
  }
  if (action === 'provider') {
    const found=options.find(o => o.value === String(command.value) && o.label === command.label);
    if (!found) return {...basics,status:'NOT_AVAILABLE',reason:'Provider non presente nel menu corrente'};
    const changed = changeSelect(provider,found.value);
    return {...basics,...changed};
  }
  if (action === 'dates') {
    const isoToLocale=s => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
      const [y,m,d]=s.split('-');
      const parsed=new Date(`${y}-${m}-${d}T12:00:00Z`);
      if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0,10)!==s) return null;
      return `${d}/${m}/${y}`;
    };
    const a=isoToLocale(command.from),b=isoToLocale(command.to);
    if (!a || !b || command.from > command.to) return {...basics,status:'INVALID_DATE'};
    const set=(el,v,iso) => {
      const target=el.type==='date'?iso:v;
      // Datepicker widgets may commit their typed value on blur.
      el.focus();
      const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
      descriptor.set.call(el,target);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
      el.blur();
      return el.value===target;
    };
    if (!set(from,a,command.from) || !set(to,b,command.to)) return {...basics,status:'DATE_REJECTED'};
    return {...basics,status:'CHANGED',date_from:from.value,date_to:to.value};
  }
  if (action === 'submit') {
    const normalizeDate=s=>{ const x=norm(s);if(/^\d{4}-\d{2}-\d{2}$/.test(x))return x;
      const m=x.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:null;};
    if (provider.value !== String(command.value) || selected(provider) !== command.label ||
        selected(category).toUpperCase()!=='SLOT' || normalizeDate(from.value)!==command.from ||
        normalizeDate(to.value)!==command.to) return {...basics,status:'FILTER_MISMATCH'};
    // Normal click: allows the official ASP.NET form and its validation to run.
    filter.click();
    return {...basics,status:'CLICKED'};
  }
  if (action === 'capture' || action === 'probe') {
    const normalizeDate=s=>{const x=norm(s);if(/^\d{4}-\d{2}-\d{2}$/.test(x))return x;
      const m=x.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:null;};
    const match = provider.value === String(command.value) && selected(provider)===command.label &&
      selected(category).toUpperCase()==='SLOT' && normalizeDate(from.value)===command.from &&
      normalizeDate(to.value)===command.to;
    if (action === 'capture' && !match) return {...basics,status:'FILTER_MISMATCH'};
    const pct=v=>{
      const s=norm(v).replace(/%|\s/g,'');
      const n=Number(s.includes(',')?s.replace(/\./g,'').replace(',','.') :s);
      return s && Number.isFinite(n) && n>=0?n:null;
    };
    const found=[];
    for (const table of document.querySelectorAll('table')) {
      const trs=[...table.querySelectorAll('tr')];
      for (let h=0;h<Math.min(8,trs.length);h++) {
        const head=[...trs[h].children].filter(e=>/^(TD|TH)$/.test(e.tagName)).map(e=>txt(e).toUpperCase());
        const gi=head.findIndex(x=>x.includes('NOME GIOCO')||x.includes('GAME NAME'));
        const ti=head.findIndex(x=>x.includes('RTP TEORICO')||x.includes('THEORETICAL RTP'));
        const ri=head.findIndex((x,i)=>i!==ti&&(x==='RTP'||x.includes('RTP OSSERVATO')||x.includes('ACTUAL RTP')||x.includes('RTP EFFETTIVO')));
        if (gi<0||ti<0||ri<0)continue;
        const rows=[];let invalid=0;
        for (const tr of trs.slice(h+1)) {
          const cells=[...tr.children].filter(e=>/^(TD|TH)$/.test(e.tagName));
          if(cells.length<=Math.max(gi,ti,ri))continue;
          const game=txt(cells[gi]),ob=txt(cells[ri]),th=txt(cells[ti]);
          if(!game || !/\d/.test(ob) || !/\d/.test(th))continue;
          const observed_pct=pct(ob),theoretical_pct=pct(th);
          if(observed_pct===null || theoretical_pct===null || theoretical_pct>100){invalid++;continue;}
          rows.push({game,observed_pct,theoretical_pct});
        }
        found.push({rows,invalid}); break;
      }
    }
    found.sort((a,b)=>b.rows.length-a.rows.length);
    const best=found[0]||{rows:[],invalid:0};
    const next=[...document.querySelectorAll('a,button,input[type=button]')].some(e=>{
      const name=(txt(e)||norm(e.getAttribute('aria-label'))||norm(e.getAttribute('title'))).toLowerCase();
      return /^(next|successiva|successivo|avanti|›|»|>)$/.test(name) &&
         Boolean(e.closest('[class*=pag], [id*=pag],nav[aria-label*=pag],.dataTables_paginate')) &&
         !e.disabled && e.getAttribute('aria-disabled')!=='true';
    });
    const duplicateCount=best.rows.length - new Set(best.rows.map(r=>r.game)).size;
    let status=best.rows.length?'CAPTURED_UNVERIFIED':'NO_TABLE';
    if (next || duplicateCount || best.invalid)status='PARTIAL_UNVERIFIED';
    return {...basics,status:action==='probe'?'PROBE':status,rows:best.rows,count:best.rows.length,invalid:best.invalid,
      duplicateCount,pagination:next,captured_at_utc:new Date().toISOString(),
      category:'SLOT',date_from:from.value,date_to:to.value,
      source_url:url,kind:'CAPTURE',schema_version:1};
  }
  return {...basics,status:'UNKNOWN_COMMAND'};
}
