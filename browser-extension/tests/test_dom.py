from pathlib import Path
from playwright.sync_api import sync_playwright

SRC=Path(__file__).resolve().parents[1]/'extension'/'page_task.js'

HTML='''<!doctype html><html><body>
<select id="Content_body_DropDownListSection"><option value="">Scegli</option><option value="slot" selected>SLOT</option><option value="casino">CASINO</option></select>
<select id="Content_body_DropDownListProvider">
<option value="1084" selected>3 OAKS</option><option value="1037">AGS</option><option value="160">AINSWORTH</option></select>
<input id="dataDa" type="text" value="02/09/2026"><input id="dataA" type="text" value="01/12/2026">
<input id="Content_body_FilterButton" type="button" value="Filtra" onclick="window.filterClicks=(window.filterClicks||0)+1">
<table><thead><tr><th>NOME GIOCO</th><th>RTP</th><th>RTP TEORICO</th></tr></thead><tbody>
<tr><td>Phoenix Xing</td><td>218,18%</td><td>94,12%</td></tr>
<tr><td>Riches of the Pharaoh</td><td>295%</td><td>94,14%</td></tr>
<tr><td>Cash Cow Bonus Wheel</td><td>0%</td><td>94%</td></tr>
</tbody></table>
</body></html>'''

with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page=browser.new_page()
    # All tests use a synthetic in-memory DOM. Never contact Betflag.
    test_source=SRC.read_text().replace("location.hostname !== 'www.betflag.it' || !/^\\/RtpTable\\.aspx$/i.test(location.pathname)", "false")
    assert 'if (false)' in test_source, 'Local test guard replacement failed'
    page.set_content(HTML)
    page.add_script_tag(content=test_source)
    page.evaluate("""() => {
      const a=document.getElementById('dataDa'), b=document.getElementById('dataA');
      a.readOnly=true;b.readOnly=true;
      const fmt=d=>String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear();
      a._flatpickr={config:{mode:'range'},setDate:(values,fire)=>{
        a.value=fmt(values[0]); b.value=fmt(values[1]);
      }};
    }""")
    call=lambda action,extra=None: page.evaluate('x=>betflagPageTask(x)', {'action':action,**(extra or {})})
    status=call('inspect')
    assert status['category']=='SLOT' and status['provider_value']=='1084' and len(status['providers'])==3
    assert call('provider',{'value':'1037','label':'AGS'})['status']=='CHANGED'
    assert call('dates',{'from':'2026-11-30','to':'2026-11-30'})['status']=='CHANGED'
    assert call('submit',{'value':'1037','label':'AGS','from':'2026-11-30','to':'2026-11-30'})['status']=='CLICKED'
    assert page.evaluate('window.filterClicks')==1
    result=call('capture',{'value':'1037','label':'AGS','from':'2026-11-30','to':'2026-11-30'})
    assert result['status']=='CAPTURED_UNVERIFIED'
    assert result['count']==3
    assert result['rows'][0]['observed_pct']==218.18
    assert result['rows'][1]['observed_pct']==295
    assert result['rows'][2]['observed_pct']==0
    assert call('capture',{'value':'1084','label':'3 OAKS','from':'2026-11-30','to':'2026-11-30'})['status']=='FILTER_MISMATCH'
    page.evaluate('document.querySelector("tbody").innerHTML += `<tr><td>Phoenix Xing</td><td>218%</td><td>94%</td></tr>`')
    result=call('capture',{'value':'1037','label':'AGS','from':'2026-11-30','to':'2026-11-30'})
    assert result['status']=='PARTIAL_UNVERIFIED' and result['duplicateCount']==1
    page.set_content(HTML)
    page.add_script_tag(content=test_source)
    assert call('inspect')['status']=='OK'
    diag=call('diagnose')
    assert diag['status']=='DIAGNOSE'
    assert diag['date_field_names_empty'] is True
    assert diag['date_fields'][0]['id']=='dataDa'
    assert diag['date_fields'][1]['id']=='dataA'
    browser.close()
print('PASS: form ASP.NET simulato, selezione provider/date, click FILTRA, 295%, 0%, duplicati e navigazione')
