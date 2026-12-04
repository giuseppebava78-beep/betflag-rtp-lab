'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'..','extension','page_task.js'),'utf8');
function test(mode,linked=true) {
  const cat={value:'1',options:[{value:'1',textContent:'SLOT',disabled:false}],selectedOptions:[{textContent:'SLOT'}]};
  const pro={value:'1084',options:[{value:'1084',textContent:'3 OAKS',disabled:false}],selectedOptions:[{textContent:'3 OAKS'}]};
  const a={value:'',readOnly:true},b={value:'',readOnly:true},filter={};
  let calls=0;
  a._flatpickr={config:{mode},setDate:(dates,trigger)=>{
    calls++;assert.equal(trigger,true);
    const fmt=v=>String(v.getDate()).padStart(2,'0')+'/'+String(v.getMonth()+1).padStart(2,'0')+'/'+v.getFullYear();
    a.value=fmt(Array.isArray(dates)?dates[0]:dates);
    if(linked)b.value=fmt(Array.isArray(dates)?dates[dates.length-1]:dates);
  }};
  const els={Content_body_DropDownListSection:cat,Content_body_DropDownListProvider:pro,dataDa:a,dataA:b,Content_body_FilterButton:filter};
  const ctx={location:{origin:'https://www.betflag.it',hostname:'www.betflag.it',pathname:'/RtpTable.aspx'},
    document:{getElementById:id=>els[id]||null},Date,Number,String,Array,RegExp};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  const c={action:'dates',from:'2026-11-30',to:'2026-11-30'};
  const r=vm.runInContext('betflagPageTask('+JSON.stringify(c)+')',ctx);
  return{r,a,b,calls};
}
for(const mode of ['single','range']){
 const x=test(mode);assert.equal(x.r.status,'CHANGED');assert.equal(x.r.widget_api,'flatpickr.setDate');
 assert.equal(x.a.value,'30/11/2026');assert.equal(x.b.value,'30/11/2026');assert.equal(x.calls,1);
}
assert.equal(test('single',false).r.status,'DATE_REJECTED');
console.log('PASS Flatpickr readonly, range/single, fail closed');
