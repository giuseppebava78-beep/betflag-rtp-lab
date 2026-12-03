import json
from pathlib import Path
from collector.persist import record_scan
from collector.betflag import percentage


def test_italian_percentage():
    assert percentage('94,61%') == 94.61
    assert percentage('99,68%') == 99.68
    assert percentage('RTP assente') is None
    assert percentage('104,8%') == 104.8
    assert percentage('104,8%', theoretical=True) is None
    assert percentage('-1,5%') is None
    assert percentage('inf') is None


def test_two_providers_and_failed_scan_preserves_latest(tmp_path:Path):
    samples=[
        {'provider':'3 OAKS','status':'COUNT_VERIFIED','rows':[{'game':'3 Clover Pots','observed_pct':91.72,'theoretical_pct':94.69}], 'date_from':'02/09/2026','date_to':'01/12/2026'},
        {'provider':'ESEMPIO 2','status':'CAPTURED_UNVERIFIED','rows':[{'game':'Gioco demo 1','observed_pct':93.2,'theoretical_pct':95.0},{'game':'Gioco demo 2','observed_pct':96.1,'theoretical_pct':95.0}], 'date_from':'02/09/2026','date_to':'01/12/2026'}
    ]
    record_scan(tmp_path,samples,{'source_url':'test'},collected_utc='2026-12-03T18:00:00+00:00')
    cur=json.loads((tmp_path/'latest.json').read_text())
    assert len(cur['providers'])==2
    assert len(cur['providers']['ESEMPIO 2']['rows'])==2
    error=[{'provider':'3 OAKS','status':'ERROR','rows':[],'message':'simulated problem'}]
    record_scan(tmp_path,error,{'source_url':'test'},collected_utc='2026-12-04T18:00:00+00:00')
    cur=json.loads((tmp_path/'latest.json').read_text())
    assert len(cur['providers']['3 OAKS']['rows'])==1
    index=json.loads((tmp_path/'index.json').read_text())
    assert len(index['runs'])==2
    assert index['runs'][0]['providers'][0]['status']=='ERROR'
    assert len(list((tmp_path/'snapshots').glob('*.json')))==2


def test_invalid_rows_not_published(tmp_path):
    result=[{'provider':'TEST','status':'CAPTURED_UNVERIFIED','rows':[
        {'game':'good','observed_pct':90.5,'theoretical_pct':95},
        {'game':'bad','observed_pct':150,'theoretical_pct':94.5},
        {'game':'invalid','observed_pct':'foo','theoretical_pct':94.5}]}]
    record_scan(tmp_path,result,{},'2026-12-03T18:00:00+00:00')
    cur=json.loads((tmp_path/'latest.json').read_text())
    # Without verifiable dates this dataset belongs in unverified_providers,
    # never in a daily or rolling-window bucket.
    assert len(cur['unverified_providers']['TEST']['rows'])==2
    assert cur['unverified_providers']['TEST']['rows'][1]['observed_pct'] == 150


def test_invalid_duplicates(tmp_path):
    try:
        record_scan(tmp_path,[{'provider':'A','rows':[]},{'provider':'a','rows':[]}],{})
        assert False, 'duplicate not rejected'
    except ValueError:
        pass
