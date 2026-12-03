"""Estrattore best-effort di sole tabelle RTP pubbliche, senza elusione di restrizioni.

Questo modulo NON è stato collaudato sul sito live nel nostro ambiente: il DOM
Betflag potrebbe cambiare, servire una differente pagina pubblica o non permettere
un'acquisizione automatica. Gli errori vanno mostrati, mai nascosti.
"""
from __future__ import annotations

from datetime import datetime
import re
import time
import math
from typing import Iterator

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

SOURCES = (
    # Identificato direttamente dalla diagnostica del browser dell'utente, 2026-12-03.
    'https://www.betflag.it/RtpTable.aspx',
    'https://info.betflag.it/info-giochi/return-to-player-rtp/',
    'https://www.betflag.it/mobile/RtpTable.aspx',
)

# Legge TUTTE le righe nel DOM della tabella, non solo quelle in viewport.
EXTRACT_JS = r'''() => {
  const txt = e => (e?.innerText || e?.textContent || '').replace(/\s+/g,' ').trim();
  const up = e => txt(e).toUpperCase();
  const matches = [];
  for (const t of document.querySelectorAll('table')) {
    const trs = [...t.querySelectorAll('tr')];
    const cells = [...(t.querySelector('thead tr')?.children || trs[0]?.children || [])];
    const headers = cells.map(up);
    const g = headers.findIndex(h => h.includes('NOME GIOCO') || h.includes('GAME NAME'));
    const th = headers.findIndex(h => h.includes('RTP TEORICO') || h.includes('THEORETICAL RTP'));
    const r = headers.findIndex((h,i) => i!==th && (h==='RTP' || h.includes('RTP EFFETTIVO') || h.includes('RTP REALE') || h.includes('ACTUAL RTP')));
    if(g<0 || th<0 || r<0)continue;
    const rows = [];
    for (const tr of trs){
      const columns = [...tr.children].filter(e => /^(TD|TH)$/.test(e.tagName));
      if(columns.length<=Math.max(g,r,th))continue;
      const game = txt(columns[g]);
      const observed = txt(columns[r]);
      const theoretical = txt(columns[th]);
      if(game && /\d/.test(observed) && /\d/.test(theoretical) && !/NOME GIOCO/i.test(game))
        rows.push({game,observed,theoretical});
    }
    matches.push({rows,headers,dom_rows:trs.length});
  }
  matches.sort((a,b)=>b.rows.length-a.rows.length);
  return matches[0] || {rows:[],headers:[],dom_rows:0};
}'''

CONTROLS_JS = r'''() => ({
  selects: [...document.querySelectorAll('select')].map((e,index)=>({
    index,id:e.id||'',name:e.name||'',selected:e.selectedOptions?.[0]?.textContent?.trim()||'',
    selected_value:e.value,
    options:[...e.options].map(o=>({value:o.value,label:(o.textContent||'').trim(),disabled:o.disabled}))
  })),
  inputs:[...document.querySelectorAll('input')].map((e,index)=>({
    index,type:e.type,id:e.id||'',name:e.name||'',class_name:e.className||'',
    value:e.value||'',placeholder:e.placeholder||'',readonly:e.readOnly
  }))
})'''

NEXT_JS = r'''() => {
  const all=[...document.querySelectorAll('a,button,input[type=button]')];
  for(let i=0;i<all.length;i++){
    const e=all[i];
    const s=(e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent||'').trim().toLowerCase();
    if(!['next','successiva','successivo','avanti','›','»','>'].includes(s))continue;
    if(!e.closest('[class*=pag], [id*=pag], nav[aria-label*=pag], .dataTables_paginate'))continue;
    if(e.disabled||e.getAttribute('aria-disabled')==='true'||e.closest('.disabled,[aria-disabled=true]'))continue;
    if(e.getClientRects().length===0)continue;
    return i;
  }
  return null;
}'''

COUNT_JS = r'''() => {
  const s=(document.body?.innerText||'').slice(-2500);
  const patterns=[/\b(?:of|di)\s+(\d[\d.,]*)\s+(?:entries|elementi|risultati|righe)\b/i,
                  /(?:visualizzat[ie]|showing)\s+\d+\s*(?:-|a|to)\s*\d+\s+(?:di|of)\s+(\d[\d.,]*)/i];
  for(const p of patterns){const m=s.match(p);if(m)return m[1];}
  return null;
}'''

EMPTY_JS = r'''() => {
  const s=(document.body?.innerText||'').toLowerCase();
  return /nessun (?:risultato|gioco|dato) (?:trovato|disponibile)|no matching records|no data available/.test(s);
}'''


def percentage(value: str, *, theoretical: bool = False) -> float | None:
    """RTP osservato può superare il 100%; teorico è per definizione <=100%."""
    raw = str(value).strip().replace('%', '').replace('\u00a0', '').replace(' ', '')
    if ',' in raw:
        raw = raw.replace('.', '').replace(',', '.')
    try:
        num = float(raw)
    except (ValueError, TypeError):
        return None
    if not math.isfinite(num) or num < 0:
        return None
    if theoretical and num > 100:
        return None
    return round(num, 6)


def controls_frames(page):
    for frame in page.frames:
        try:
            yield frame, frame.evaluate(CONTROLS_JS)
        except Exception:
            continue


def category_select(page):
    for frame, dom in controls_frames(page):
        for item in dom['selects']:
            values = [o['label'].strip().upper() for o in item['options']]
            if 'SLOT' in values and any(x in values for x in ('CASINO', 'CASINÒ', 'GAMES', 'CASINO LIVE')):
                return frame, item
    return None, None


def choose_option(frame, index, value):
    locator = frame.locator('select').nth(index)
    try:
        locator.select_option(value=value, timeout=8000)
    except Exception:
        # La SELECT può essere nascosta da un widget CSS; il change è comunque pubblico.
        locator.evaluate('''(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));
                             e.dispatchEvent(new Event('change',{bubbles:true}));}''', value)
    if locator.input_value() != value:
        raise RuntimeError('Il menu non ha mantenuto la scelta richiesta')


def select_slots(page):
    frame, item = category_select(page)
    if not item:
        raise RuntimeError('Il menu della categoria SLOT non è stato riconosciuto')
    option = next(x for x in item['options'] if x['label'].strip().upper() == 'SLOT')
    choose_option(frame, item['index'], option['value'])
    page.wait_for_timeout(900)


def provider_select(page):
    candidates = []
    for frame, dom in controls_frames(page):
        for item in dom['selects']:
            labels = [o['label'].strip().upper() for o in item['options']]
            if 'SLOT' in labels and any(x in labels for x in ('CASINO','CASINÒ','GAMES')):
                continue  # esclude il filtro categoria
            # Indizi per riconoscere il controllo, mai un elenco chiuso di provider.
            hints = ('3 OAKS','AINSWORTH','AMUSNET','AGS','BLUEPRINT','BETSOFT','CAPECOD','BOOMING')
            hits = sum(any(h == label for label in labels) for h in hints)
            count = len(provider_options(item))
            if count < 2:
                continue
            metadata = f"{item['id']} {item['name']}".lower()
            score = hits*25 + count + (40 if any(x in metadata for x in ('provider','fornitore','software')) else 0)
            # Se in futuro cambiano i nomi, recuperiamo comunque il menu più plausibile.
            if hits >= 2 or count >= 8 or 'provider' in metadata or 'fornitore' in metadata:
                candidates.append((score, frame, item, dom))
    if not candidates:
        return None, None, None
    candidates.sort(key=lambda x:x[0],reverse=True)
    return candidates[0][1],candidates[0][2],candidates[0][3]


def provider_options(item):
    seen=set()
    options=[]
    for option in item['options']:
        value=str(option['value']).strip()
        label=option['label'].strip()
        if option['disabled'] or not value or not label or value in seen:
            continue
        if re.search(r'^(tutti|seleziona|scegli|choose|select)(\b|\s|$)', label, flags=re.I):
            continue
        seen.add(value)
        options.append({'label':label,'value':value})
    return options


def date_inputs(dom):
    found=[]
    for item in dom['inputs']:
        val=item['value'].strip()
        meta=' '.join((item['id'],item['name'],item['class_name'],item['placeholder'])).lower()
        if item['type'] not in ('hidden','submit','button') and (
            item['type']=='date' or re.fullmatch(r'\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2}',val)
            or 'date' in meta or 'data' in meta
        ):
            found.append(item)
    return found


def dates_in_page(dom):
    fields=date_inputs(dom)
    return (fields[0]['value'] if len(fields)>0 else None,
            fields[1]['value'] if len(fields)>1 else None)


def normalized_date(raw):
    if not raw:
        return None
    for fmt in ('%d/%m/%Y','%Y-%m-%d'):
        try:
            return datetime.strptime(raw,fmt).strftime('%Y-%m-%d')
        except ValueError:
            pass
    return None


def set_dates(frame, dom, start, end):
    fields=date_inputs(dom)
    if len(fields)<2:
        raise RuntimeError('Due campi data non identificati; intervallo non impostato')
    for item,val in zip(fields[:2], (start,end)):
        value=val if item['type']=='date' else datetime.strptime(val,'%Y-%m-%d').strftime('%d/%m/%Y')
        loc=frame.locator('input').nth(item['index'])
        try:
            loc.fill(value,timeout=5000)
        except Exception:
            loc.evaluate('''(e,v)=>{const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
                d.set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));
                e.dispatchEvent(new Event('change',{bubbles:true}));}''',value)
        if normalized_date(loc.input_value()) != val:
            raise RuntimeError(f'Data impostata non corrispondente ({val})')


def click_filter(frame):
    for selector in ('button:has-text("FILTRA")','input[type=submit][value*=FILTRA i]',
                     'input[type=button][value*=FILTRA i]','a:has-text("FILTRA")',
                     '[role=button]:has-text("FILTRA")'):
        try:
            loc=frame.locator(selector)
            if loc.count():
                loc.first.click(timeout=10000)
                return
        except Exception:
            continue
    raise RuntimeError('Pulsante FILTRA non riconosciuto')


def find_table_frame(page):
    match=[]
    for frame in page.frames:
        try:
            data=frame.evaluate(EXTRACT_JS)
            if data['headers']:
                match.append((len(data['rows']),frame))
        except Exception:
            continue
    return max(match,key=lambda x:x[0])[1] if match else None


def expected_count(frame):
    raw=frame.evaluate(COUNT_JS)
    if not raw:
        return None
    try:
        return int(str(raw).replace('.','').replace(',',''))
    except ValueError:
        return None


def read_all_pages(frame, page, max_pages=250):
    rows=[]
    unique=set()
    page_fingerprints=set()
    pages=0
    status='CAPTURED_UNVERIFIED'
    message='Tutte le righe DOM raccolte; nessun conteggio complessivo pubblico verificato'
    expected=None
    while True:
        for stable_step in range(35):
            data=frame.evaluate(EXTRACT_JS)
            before=len(rows)
            for item in data['rows']:
                key=(item['game'],item['observed'],item['theoretical'])
                if key not in unique:
                    unique.add(key)
                    rows.append(item)
            frame.evaluate('''() => {window.scrollTo(0,document.body.scrollHeight);
                for(const e of document.querySelectorAll('[style*="overflow"],.table-responsive'))
                  if(e.scrollHeight>e.clientHeight)e.scrollTop=e.scrollHeight;}''')
            page.wait_for_timeout(220)
            if len(rows)==before and stable_step>=3:
                break
        pages += 1
        sig=tuple((item['game'],item['observed'],item['theoretical']) for item in data['rows'])
        if sig in page_fingerprints:
            status='REVIEW_PAGINATION'
            message='Rilevata ripetizione nella paginazione'
            break
        page_fingerprints.add(sig)
        value=expected_count(frame)
        if value is not None:
            expected=value
        index=frame.evaluate(NEXT_JS)
        if index is None:
            break
        if pages>=max_pages:
            status='REVIEW_PAGINATION'
            message=f'Limite di sicurezza ({max_pages} pagine) raggiunto'
            break
        try:
            frame.locator('a,button,input[type=button]').nth(index).click(timeout=10000)
            page.wait_for_timeout(1100)
        except Exception as exc:
            status='REVIEW_PAGINATION'
            message=f'Non è stato possibile aprire la pagina successiva: {type(exc).__name__}'
            break
    valid=[]
    invalid=0
    for item in rows:
        ob,th=percentage(item['observed']),percentage(item['theoretical'], theoretical=True)
        if ob is not None and th is not None and item['game'].strip():
            valid.append({**item,'observed_pct':ob,'theoretical_pct':th})
        else:
            invalid+=1
    if invalid:
        status='REVIEW_PAGINATION'
        message=f'{invalid} righe con RTP non leggibile; verifica necessaria'
    if not valid:
        if frame.evaluate(EMPTY_JS):
            status='EMPTY_VERIFIED'
            message='La pagina mostra esplicitamente nessun risultato'
        else:
            status='EMPTY_UNVERIFIED'
            message='Nessuna riga valida; controllare pagina e selettori'
    elif status=='CAPTURED_UNVERIFIED' and expected is not None:
        if expected==len(valid):
            status='COUNT_VERIFIED'
            message='Conteggio righe coincidente con il totale pubblicato nella pagina'
        else:
            status='REVIEW_PAGINATION'
            message=f'Attese {expected} righe, lette {len(valid)}'
    return valid,pages,status,message,expected


def open_public_page(page):
    errors=[]
    for source in SOURCES:
        try:
            response=page.goto(source,wait_until='domcontentloaded',timeout=45000)
            if response and response.status in (401,403,429):
                raise RuntimeError(f'Accesso limitato: HTTP {response.status}, stop senza aggiramento')
            page.wait_for_timeout(1800)
            # I banner non essenziali vengono rifiutati quando esiste l'opzione.
            for label in ('Rifiuta tutti','Solo necessari','Solo cookie necessari'):
                try:
                    button=page.get_by_role('button',name=label,exact=True)
                    if button.count() and button.first.is_visible():
                        button.first.click(timeout=2000)
                        break
                except Exception:
                    pass
            if category_select(page)[1] or provider_select(page)[1]:
                return page.url
            raise RuntimeError('Pagina aperta, ma i menu RTP non sono visibili')
        except Exception as exc:
            errors.append(f'{source}: {type(exc).__name__}: {exc}')
            if 'Accesso limitato' in str(exc):
                break
    raise RuntimeError('Nessuna pagina RTP pubblica riconosciuta. ' + ' | '.join(errors)[:650])


def inspect_page(page):
    report=[]
    for frame,dom in controls_frames(page):
        try:
            report.append({'frame_url':frame.url, 'selects':dom['selects'],
                'date_inputs':date_inputs(dom), 'table_headers':frame.evaluate(EXTRACT_JS)['headers']})
        except Exception:
            continue
    return report


def collect_stream(*, provider_filter=None, start=None, end=None, diagnostics=False, between_ms=2800) -> Iterator[dict]:
    """Eventi: discovered, provider, diagnostic. Nessun dato inventato."""
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,args=['--no-sandbox'])
        try:
            context=browser.new_context(locale='it-IT',viewport={'width':1500,'height':1000})
            page=context.new_page()
            source_url=open_public_page(page)
            if diagnostics:
                try:
                    select_slots(page)
                except Exception:
                    pass
                yield {'type':'diagnostic','source_url':source_url,'frames':inspect_page(page)}
                return
            select_slots(page)
            frame,select,dom=provider_select(page)
            if not select:
                raise RuntimeError('Menu provider non riconosciuto: usare Diagnostica sito per verificare il DOM')
            providers=provider_options(select)
            if provider_filter:
                providers=[p for p in providers if p['label'].casefold().strip()==provider_filter.casefold().strip()]
            if not providers:
                raise RuntimeError('Nessun provider reale corrisponde alla richiesta')
            yield {'type':'discovered','total':len(providers),'site_dates':dates_in_page(dom),'source_url':source_url,
                   'providers':[x['label'] for x in providers]}
            for item in providers:
                current={'type':'provider','provider':item['label'],'provider_value':item['value'],
                         'source_url':page.url,'date_from':None,'date_to':None,
                         'rows':[],'pages':0,'status':'ERROR','message':'','expected_rows':None}
                try:
                    frame,select,dom=provider_select(page)
                    if not select:
                        raise RuntimeError('Menu provider scomparso durante la raccolta')
                    choose_option(frame, select['index'],item['value'])
                    page.wait_for_timeout(450)
                    frame,select,dom=provider_select(page)
                    if not select:
                        raise RuntimeError('Menu provider non riconosciuto dopo la selezione')
                    if start and end:
                        set_dates(frame,dom,start,end)
                    dates=dates_in_page(dom)
                    current['date_from'],current['date_to'] = dates
                    click_filter(frame)
                    try:
                        page.wait_for_load_state('networkidle',timeout=7500)
                    except PlaywrightTimeout:
                        pass
                    page.wait_for_timeout(1350)
                    frame,select,dom=provider_select(page)
                    if not select or select['selected'].strip().casefold()!=item['label'].strip().casefold():
                        raise RuntimeError('Provider selezionato incongruente dopo FILTRA')
                    actual_dates=dates_in_page(dom)
                    current['date_from'],current['date_to']=actual_dates
                    if start and end and (normalized_date(actual_dates[0])!=start or normalized_date(actual_dates[1])!=end):
                        raise RuntimeError('Le date lette non corrispondono alle date richieste')
                    table_frame=find_table_frame(page)
                    if not table_frame:
                        raise RuntimeError('Tabella NOME GIOCO / RTP / RTP TEORICO non riconosciuta')
                    rows,pages,status,message,expected=read_all_pages(table_frame,page)
                    if not (normalized_date(actual_dates[0]) and normalized_date(actual_dates[1])):
                        if status in ('COUNT_VERIFIED','CAPTURED_UNVERIFIED'):
                            status='DATE_UNVERIFIED'
                            message='Intervallo date non verificabile: '+message
                    current.update(rows=rows,pages=pages,status=status,message=message,
                                   source_url=page.url,expected_rows=expected)
                except Exception as exc:
                    current.update(status='ERROR',message=f'{type(exc).__name__}: {exc}'[:600])
                yield current
                page.wait_for_timeout(max(between_ms,1500))
        finally:
            browser.close()
