const W={charts:{},rows:[],stores:[]};
const slots=Array.from({length:48},(_,i)=>i*30), label=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`, peak=m=>(m>=660&&m<810)||(m>=1020&&m<1170), ratio=(a,b)=>b>0?a/b:null, total=(r,k)=>r.reduce((a,b)=>a+Number(b[k]||0),0), num=v=>v==null?'—':Number(v).toFixed(2);
function setDefaultAnalysisDates(now=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const part=type=>parts.find(p=>p.type===type).value;const today=part('year')+'-'+part('month')+'-'+part('day');const yesterday=add(today,-1);$('wfFrom').value=yesterday;$('wfTo').value=yesterday;}setDefaultAnalysisDates();sel('wfStart',slots.map(m=>[m,label(m)]));sel('wfEnd',slots.map(m=>m+30).map(m=>[m,label(m)]));$('wfStart').value='540';$('wfEnd').value='1380';
function selectedSlots(){return slots.filter(m=>m>=Number($('wfStart').value)&&m<Number($('wfEnd').value));}
function timeChanged(e){let a=Number($('wfStart').value),b=Number($('wfEnd').value);if(a>=b){if(e.target.id==='wfStart')$('wfEnd').value=String(a+30);else $('wfStart').value=String(b-30);}queue();}
$('wfStart').addEventListener('change',timeChanged);$('wfEnd').addEventListener('change',timeChanged);
function chart(id,labels,sets,opts={}){W.charts[id]?.destroy();if(['wfPeople','wfTplh'].includes(id)){const fit=w=>s=>{s.width=w};const scales=opts.scales||{};opts={...opts,interaction:{mode:'index',intersect:false},scales:{...scales,x:{...scales.x,offset:true,ticks:{...scales.x?.ticks,autoSkip:false,maxRotation:90}},y:{...scales.y,position:'left',beginAtZero:true,afterFit:fit(68)},yRate:{...scales.yRate,position:'right',afterFit:fit(78),...(id==='wfPeople'?{min:0,max:100,ticks:{display:false},grid:{display:false},border:{display:false}}:{})}},onHover:(event,active,ch)=>{const peer=W.charts[id==='wfPeople'?'wfTplh':'wfPeople'];if(!peer)return;const index=active[0]?.index;const elements=index==null?[]:peer.data.datasets.flatMap((d,datasetIndex)=>d.data[index]==null||!peer.isDatasetVisible(datasetIndex)?[]:[{datasetIndex,index}]);peer.setActiveElements(elements);peer.update('none');}};sets=sets.map(s=>({...s,tension:0}));}W.charts[id]=new Chart($(id),{type:'line',data:{labels,datasets:sets.map((s,i)=>({borderColor:['#2563eb','#d97706','#64748b','#0d9488'][i%4],backgroundColor:['#3979bc','#d99a36','#94a3b8','#0d9488'][i%4],pointRadius:2,tension:.15,...s}))},options:{responsive:true,animation:false,plugins:{datalabels:{display:false}},...opts},plugins:window.ChartDataLabels?[ChartDataLabels]:[]});}
const cache=new Map();let controller;
async function rpc(name,args,signal){let key=JSON.stringify([name,args]);let hit=cache.get(key);if(hit&&Date.now()-hit.at<120000)return hit.data;if(hit)cache.delete(key);let {data,error}=await sb.rpc(name,args).abortSignal(signal);if(error)throw error;if(!Array.isArray(data))throw Error('資料回傳格式錯誤');if(!signal.aborted){cache.set(key,{data,at:Date.now()});while(cache.size>24)cache.delete(cache.keys().next().value);}return data;}
const coverage=rows=>total(rows,'coverage');
function marketWeekDates(anchor){const offset=(new Date(anchor+'T12:00:00').getDay()+6)%7;const monday=add(anchor,-offset);return Array.from({length:7},(_,i)=>add(monday,i));}
async function fetchMarketWeek(dates,getTC,getH){if(!dates.length)return {tc:[],h:[],py:[],ph:[]};let prev=dates.map(d=>add(d,-364));let [tc,h,py,ph]=await Promise.all([getTC(dates),getH(dates),getTC(prev),getH(prev)]);return {tc,h,py,ph};}
function mergeMarketWeek(week,raw,extra){const now=new Set(week),prev=new Set(week.map(d=>add(d,-364)));return Object.fromEntries(['tc','h','py','ph'].map(k=>[k,[...raw[k].filter(x=>(k==='tc'||k==='h'?now:prev).has(x.date)),...extra[k]]]));}
const indexes=new WeakMap();function indexed(rows){if(!indexes.has(rows)){let map=new Map();for(let v of rows){let k=v.date+'|'+v.minute;if(!map.has(k))map.set(k,[]);map.get(k).push(v);}indexes.set(rows,map);}return indexes.get(rows);}
function activeTab(){return document.querySelector('#tabs button.active')?.dataset.tab||'market';}
const weekdayChoices=[...document.querySelectorAll('.wf-weekday-choice')];function selectedWeekdays(){return $('wfWeekdayAll').checked?new Set([0,1,2,3,4,5,6]):new Set(weekdayChoices.filter(el=>el.checked).map(el=>Number(el.value)));}function updateWeekdayLabel(){let selected=selectedWeekdays();let text=$('wfWeekdayAll').checked?'全選':weekdayChoices.filter(el=>el.checked).map(el=>'週'+'日一二三四五六'[Number(el.value)]).join('、')||'請選擇星期';$('wfWeekdayText').textContent=text;$('wfWeekdayText').title=text;}function resetWeekdays(){$('wfWeekdayAll').checked=true;weekdayChoices.forEach(el=>el.checked=false);$('wfWeekdayMenu').open=false;updateWeekdayLabel();}function weekdayChanged(e){if(e.target.id==='wfWeekdayAll'){if(e.target.checked)weekdayChoices.forEach(el=>el.checked=false);}else if(e.target.checked){$('wfWeekdayAll').checked=false;}updateWeekdayLabel();queue();}function eligible(d,selected=selectedWeekdays()){let day=new Date(d+'T12:00:00').getDay();return selected.has(day)&&(!$('wfHoliday').checked||!special.some(s=>s.event_date===d&&(!s.center_id||!$('center').value||s.center_id===$('center').value)));}function hideAnalysisViews(){for(let id of ['market','workforce','groupDemand','trend','orderSlots'])$(id).classList.add('wf-unavailable');}
async function runWF(){let ticket=++W.ticket;try{controller?.abort();controller=new AbortController();let signal=controller.signal;let a=$('wfFrom').value,b=$('wfTo').value;if(!a||!b||a>b)throw Error('日期不正確');let c=$('center').value,g=$('group').value,r=$('restaurant').value;let rr=restaurants.filter(x=>x.active!==false&&(!c||String(x.center_id)===c)&&(!g||groups.some(y=>String(y.restaurant_id)===String(x.id)&&y.group_name===g))&&(!r||String(x.id)===r));let ids=new Set(rr.map(x=>String(x.id))),cc=new Set(rr.map(x=>String(x.center_id)));if((new Date(b)-new Date(a))/86400000>730)throw Error('請縮小日期範圍');let ri=[...ids].sort(),ci=g||r?[]:[...cc].sort();let selected=selectedWeekdays();if(!selected.size)throw Error('請至少勾選一個星期，或選擇全選。');let days=[];for(let d=a;d<=b;d=add(d,1))if(eligible(d,selected))days.push(d);if(!days.length)throw Error('日期區間內沒有符合所選星期及假日條件的日期，請調整篩選。');let tab=activeTab();if(tab==='orderSlots'){let first=Number($('wfStart').value),last=Number($('wfEnd').value);let data=ri.length?await rpc('wf_order_slots15',{p_dates:days,p_ids:ri.map(Number),p_start:first,p_end:last},signal):[];if(ticket!==W.ticket)return;W.slotData=data;W.slotMinutes=Array.from({length:(last-first)/15+1},(_,i)=>first+i*15);W.days=days;W.stores=rr;W.loading=false;$('orderSlots').classList.remove('wf-unavailable');renderOrderSlots();return;}let bounds={p_start:Number($('wfStart').value),p_end:Number($('wfEnd').value)}, prev=days.map(d=>add(d,-364)), gm=new Map(groups.map(x=>[String(x.restaurant_id),x.group_name])), groupKey=s=>(centers.find(c=>String(c.id)===String(s.center_id))?.name||s.center_id)+' / '+(gm.get(String(s.id))||'未分組');let tc=[],h=[],py=[],ph=[],ga=[],dem=[],weekRaw=null,weekDays=tab==='market'?marketWeekDates(b):[];let getTC=ds=>ri.length&&ds.length?rpc('wf_v6_tc',{p_dates:ds,p_ids:ri,...bounds,p_store:false},signal):Promise.resolve([]),getH=ds=>ci.length&&ds.length?rpc('wf_v6_labor',{p_dates:ds,p_ids:ci,...bounds},signal):Promise.resolve([]);let demandPromise=ri.length&&days.length?(tab==='workforce'?rpc('wf_demand_market',{p_dates:days,p_ids:ri.map(Number),...bounds},signal):tab==='groupDemand'?rpc('wf_v11_demand',{p_dates:days,p_ids:rr.map(s=>String(s.id)),p_keys:rr.map(groupKey),...bounds},signal):Promise.resolve([])):Promise.resolve([]);let d25Promise=['workforce','groupDemand'].includes(tab)&&ri.length&&days.length?rpc('wf_d25_summary',{p_dates:days,p_ids:ri.map(Number)},signal).then(data=>({data,error:null}),e=>({data:[],error:e.message})):Promise.resolve({data:[],error:null});let basePromise=tab==='groupDemand'?(ri.length&&days.length?rpc('wf_v6_group',{p_dates:days,p_ids:rr.map(s=>String(s.id)),p_keys:rr.map(groupKey),...bounds},signal):Promise.resolve([])).then(data=>{ga=data;}):tab!=='admin'?Promise.all([getTC(days),getH(days),tab==='workforce'?[]:getTC(prev),tab==='workforce'?[]:getH(prev)]).then(data=>{[tc,h,py,ph]=data;}):Promise.resolve();let [,demand,d25Result]=await Promise.all([basePromise,demandPromise,d25Promise]);if(ticket!==W.ticket)return;dem=demand;W.d25=d25Result.data;W.d25Error=d25Result.error;W.dem=dem;W.raw={tc,h,py,ph};W.weekRaw=weekRaw;W.weekDays=weekDays;W.tc=tc;W.h=h;W.py=py;W.ph=ph;W.ga=ga;W.days=days;W.stores=rr;W.cc=cc;W.noLabor=!!(g||r);W.loading=false;$(tab).classList.remove('wf-unavailable');renderWF();if(tab==='market'){const selectedDates=new Set(days),missing=weekDays.filter(d=>!selectedDates.has(d));try{let rest=await fetchMarketWeek(missing,getTC,getH);if(ticket!==W.ticket||signal.aborted)return;W.weekRaw=mergeMarketWeek(weekDays,W.raw,rest);renderMarket(true);}catch(e){if(ticket===W.ticket&&!signal.aborted)$('marketNote').textContent='週圖載入失敗：'+e.message+'。營運摘要仍可使用。';}}}catch(e){if(ticket===W.ticket){W.loading=false;W.days=null;hideAnalysisViews();$('wfStatus').textContent=e.message;}}}
function completeTC(rows,d,m){let x=(indexed(rows).get(d+'|'+m)||[]);return W.stores.length&&coverage(x)===W.stores.length?x:null;}
function completeH(rows,d,m){let x=(indexed(rows).get(d+'|'+m)||[]);return !W.noLabor&&W.cc.size&&x.length===W.cc.size?total(x,'hours'):null;}
function metric(ds,tc,h,ms){let self=0,third=0,hrs=0,paired=0,n=0,hn=0,an=0,actualSelf=0,actualThird=0,pairedActual=0;for(let d of ds)for(let m of ms){let t=completeTC(tc,d,m),v=completeH(h,d,m);if(t){self+=total(t,'self_tc');third+=total(t,'third_tc');n++;}if(t&&total(t,'actual_coverage')===W.stores.length){an++;actualSelf+=total(t,'actual_self_tc');actualThird+=total(t,'actual_third_tc');if(v!==null)pairedActual+=total(t,'actual_self_tc');}if(v!==null){hrs+=v;hn++;}}return {self,third,hrs,n,hn,an,actualSelf,actualThird,tplh:hn===an&&an===ds.length*ms.length?ratio(pairedActual,hrs):null,rate:n===ds.length*ms.length?ratio(third,self+third):null};}
function renderWF(){let ds=W.days,ms=selectedSlots();if(!ds||W.loading)return;let tab=activeTab();$('wfStatus').textContent=`已載入 ${ds.length} 天資料；缺漏不當零。`;if(tab==='admin')return;if(tab==='orderSlots'){renderOrderSlots();return;}if(tab==='groupDemand'){renderGroup();renderD25(ms);return;}if(tab==='market'){renderMarket();return;}let p=Number($('wfPeak').value),o=Number($('wfOff').value);if(![p,o].every(v=>v>=0&&v<=100)||!ms.every(m=>target(m)>0)){ $("wfStatus").textContent="請輸入有效 TPLH 與第三方比例";return;}let rows=ms.map(m=>{let x=metric(ds,W.tc,W.h,[m]),ok=x.n===ds.length&&ds.length>0,t=ok?(x.self+x.third)/ds.length:null;return {...x,m,t,actual:x.hn===ds.length&&ds.length?2*x.hrs/ds.length:null,all:demandStaff("market","all",m,false),net:demandStaff("market","all",m,true)};});let x=metric(ds,W.tc,W.h,ms);$('wfStatus').textContent=`選定 ${ds.length} 天；完整 TC 時段 ${x.n}/${ds.length*ms.length}；工時配對 ${x.hn}。缺漏不當零。人力需求依原預計送達時間；實際TPLH依同半小時實際送達自送TC／工時。實際送達資料未完整須重新匯入。${W.noLabor?' Group／餐廳無對應層級總工時，不顯示實際人力及 TPLH。':''}`;$('wfCards').innerHTML=[['自送TC（已完整時段）',x.self],['第三方TC（已完整時段）',x.third],['TPLH（含值班）',num(x.tplh)],['第三方使用率',x.rate===null?'—':num(x.rate*100)+'%']].map(([k,v])=>`<div class="stat">${k}<b>${v}</b></div>`).join('');let labs=ms.map(label);if(tab==='workforce'){renderD25(ms);chart('wfPeople',labs,[{label:'實際等效人數（含值班）',data:rows.map(r=>r.actual)},{label:'全部自送需求（含值班）',data:rows.map(r=>r.all)},{label:'扣除預計第三方需求（含值班）',data:rows.map(r=>r.net),borderDash:[5,3]}]);chart('wfTplh',labs,[{type:'bar',label:'實際送達 TPLH（含值班）',data:rows.map(r=>r.tplh),yAxisID:'y',order:2,backgroundColor:rows.map(r=>r.tplh==null?'#94a3b8':r.tplh>=target(r.m)?'#0d9488':'#3979bc'),borderColor:'#3979bc',datalabels:{display:ctx=>Number.isFinite(ctx.dataset.data[ctx.dataIndex]),formatter:v=>Number(v).toFixed(2),anchor:'end',align:'top',color:'#334155',font:{size:10}}},{type:'line',label:'TPLH目標',data:ms.map(target),yAxisID:'y',borderColor:'#dc2626',borderDash:[5,3],pointRadius:0,stepped:'after',order:0},{type:'line',label:'第三方使用率 %',data:rows.map(r=>r.rate===null?null:r.rate*100),yAxisID:'yRate',order:1,borderColor:'#d97706',backgroundColor:'#d97706',pointRadius:2,tension:0,spanGaps:false,datalabels:{display:false}}],{layout:{padding:{top:20}},interaction:{mode:'index',intersect:false},scales:{y:{position:'left',beginAtZero:true,grace:'15%',title:{display:true,text:'TPLH'}},yRate:{position:'right',min:0,max:100,grid:{drawOnChartArea:false},ticks:{callback:v=>v+'%'},title:{display:true,text:'第三方使用率 %'}}},plugins:{datalabels:{display:false},tooltip:{callbacks:{label:c=>c.dataset.label+': '+(c.raw==null?'—':Number(c.raw).toFixed(2)+(c.dataset.yAxisID==='yRate'?'%':'')),afterBody:items=>{let r=rows[items[0]?.dataIndex];if(!r)return [];let ok=r.n===ds.length&&ds.length>0,hok=ok&&r.hn===ds.length;return ['原預計總 TC（期間合計）：'+(ok?num(r.self+r.third):'—'),'原預計自送 TC：'+(ok?num(r.self):'—'),'原預計第三方 TC：'+(ok?num(r.third):'—'),'實際自送 TC：'+(r.an===ds.length?num(r.actualSelf):'—'),'實際第三方 TC：'+(r.an===ds.length?num(r.actualThird):'—'),'工時（含值班）：'+(hok?num(r.hrs):'—')];}}}}});$('wfTable').innerHTML=table(['時段','原預計平均TC','實際平均自送TC','實際TPLH','第三方%','實際人數（含值班）','全部需求（含值班）','扣除第三方需求（含值班）'],rows.map(r=>[label(r.m),num(r.t),num(r.an===ds.length&&ds.length?r.actualSelf/ds.length:null),num(r.tplh),num(r.rate===null?null:r.rate*100),num(r.actual),num(r.all),num(r.net)]));return;}let daily=ds.map(d=>metric([d],W.tc,W.h,ms)),prev=ds.map(d=>metric([add(d,-364)],W.py,W.ph,ms));chart('wfTrend',ds,[{label:'今年 TPLH（含值班）',data:daily.map(x=>x.tplh)},{label:'去年 TPLH（含值班）',data:prev.map(x=>x.tplh)}]);chart('wfTrendThird',ds,[{label:'今年第三方 %',data:daily.map(x=>x.rate===null?null:x.rate*100)},{label:'去年第三方 %',data:prev.map(x=>x.rate===null?null:x.rate*100)}]);}
W.ticket=0;
const target=m=>Number($(peak(m)?'wfTargetP':'wfTargetO').value), need=(v,m)=>v==null?null:v*2*(1-Number($(peak(m)?'wfPeak':'wfOff').value)/100)/target(m);
function demandStaff(kind,id,m,net=true){let x=W.dem?.find(x=>x.kind===kind&&String(x.id)===String(id)&&x.minute===m);if(!x||!x.days||(kind==="market"&&Number(x.days)!==W.days.length))return null;let a=Number(x.peak_tc),b=Number(x.off_tc);return 2*(a/target(660)*(net?1-Number($("wfPeak").value)/100:1)+b/target(0)*(net?1-Number($("wfOff").value)/100:1));}
function renderGroup(){if(!W.days)return;let ms=selectedSlots(),mode=$('groupMetric').value,buckets=new Map(),stores=W.stores.slice().sort(storeSort);for(let s of stores){let c=centerName(s.center_id),g=groupCode(s),k=c+' / '+g;if(!buckets.has(k))buckets.set(k,{name:c+' / '+groupTitle(c,g),key:k});}let idx=new Map(W.ga.map(x=>[`${x.kind}|${x.id}|${x.minute}`,x]));function avg(kind,id,m){let x=idx.get(`${kind}|${id}|${m}`);return x&&x.tc!=null?Number(x.tc):null;}let gs=[...buckets.values()].map(s=>({...s,kind:"group",id:s.key,v:ms.map(m=>avg('group',s.key,m))})),rs=stores.map(s=>({kind:"store",id:s.id,name:centerName(s.center_id)+' / '+groupTitle(centerName(s.center_id),groupCode(s))+' / '+s.restaurant_name,v:ms.map(m=>avg('store',s.id,m))}));let valid=ms.every(m=>target(m)>0&&Number($(peak(m)?'wfPeak':'wfOff').value)>=0&&Number($(peak(m)?'wfPeak':'wfOff').value)<=100);let staff=(s,i)=>valid?demandStaff(s.kind,s.id,ms[i]):null;let val=(s,v,i)=>mode==='staff'?staff(s,i):v;function heat(id,items){let max=Math.max(1,...items.flatMap(s=>s.v.map((v,i)=>val(s,v,i))).filter(v=>v!=null));$(id).innerHTML='<table><thead><tr><th>'+({tc:'平均 TC',staff:'需求人數',both:'TC / 人'}[mode])+'</th>'+ms.map(m=>`<th>${label(m)}</th>`).join('')+'</tr></thead><tbody>'+items.map(s=>`<tr><td>${safe(s.name)}</td>`+s.v.map((v,i)=>`<td style="background:rgba(37,99,235,${Math.min(.55,(val(s,v,i)||0)/max*.55)})">${mode==='both'?num(v)+' / '+num(staff(s,i)):num(val(s,v,i))}</td>`).join('')+'</tr>').join('')+'</tbody></table>';}heat('groupHeat',gs);heat('wfHeat',rs);if(!valid)$('wfStatus').textContent='請輸入有效 TPLH 與第三方比例；TC 仍可檢視。';}
function renderMarketCombo(id,labels,rows){const chartPalette=[['#3979bc','#2563eb'],['#d99a36','#b7791f'],['#0d9488','#047857'],['#a855f7','#7e22ce']];const marketSets=[['x','tplh','今年 TPLH'],['y','tplh','去年 TPLH'],['x','rate','今年 3rd%'],['y','rate','去年 3rd%']].map(([z,k,name],i)=>{let isRate=k==='rate',color=chartPalette[i][1];return {type:isRate?'line':'bar',label:name,yAxisID:isRate?'yRate':'y',order:isRate?0:2,data:rows.map(c=>c[z][k]==null?null:c[z][k]*(isRate?100:1)),backgroundColor:chartPalette[i][0],borderColor:color,...(isRate?{borderWidth:2.5,pointRadius:4,pointHoverRadius:6,tension:0,spanGaps:false,borderDash:z==='y'?[6,4]:[],pointBackgroundColor:color}:{borderWidth:0,barPercentage:.78,categoryPercentage:.75}),datalabels:{display:ctx=>Number.isFinite(ctx.dataset.data[ctx.dataIndex])&&(isRate||ctx.dataset.data[ctx.dataIndex]>=.2),formatter:v=>Number(v).toFixed(isRate?1:2)+(isRate?'%':''),anchor:'end',align:isRate?(z==='y'?'bottom':'top'):'start',offset:isRate?4:3,color:isRate?color:(z==='y'?'#422006':'#fff'),backgroundColor:isRate?'rgba(255,255,255,.88)':undefined,borderRadius:3,padding:2,font:{size:11,weight:'bold'},clip:false}};});chart(id,labels,marketSets,{maintainAspectRatio:!$(id).parentElement.classList.contains('market-chart-frame'),resizeDelay:100,interaction:{mode:'index',intersect:false},layout:{padding:{top:16,bottom:8}},scales:{x:{ticks:{autoSkip:false}},y:{position:'left',beginAtZero:true,title:{display:true,text:'TPLH'},suggestedMax:2.5},yRate:{position:'right',beginAtZero:true,suggestedMax:30,title:{display:true,text:'3rd%'},grid:{drawOnChartArea:false},ticks:{callback:v=>v+'%'}}},plugins:{legend:{labels:{sort:(a,b)=>a.datasetIndex-b.datasetIndex}},tooltip:{callbacks:{label:ctx=>ctx.dataset.label+': '+Number(ctx.parsed.y).toFixed(ctx.dataset.yAxisID==='yRate'?1:2)+(ctx.dataset.yAxisID==='yRate'?'%':'')}}}});}
function renderMarket(weekOnly=false){if(!W.raw)return;let ds=W.days,raw=W.raw,ms=selectedSlots(),allowed=new Set(ms);function calc(st,cc,dates,tc,h){let ids=new Set(st.map(s=>String(s.id))), dd=new Set(dates),t=[],l=[];for(let d of dates)for(let m of ms){for(let x of indexed(tc).get(d+'|'+m)||[])if(cc.has(String(x.restaurant_id)))t.push(x);for(let x of indexed(h).get(d+'|'+m)||[])if(cc.has(String(x.center_id)))l.push(x);}let ok=dates.length>0&&ids.size>0&&coverage(t)===ids.size*dates.length*ms.length,hok=cc.size>0&&l.length===cc.size*dates.length*ms.length&&!W.noLabor;let self=ok?total(t,'self_tc'):null,third=ok?total(t,'third_tc'):null,hrs=hok?total(l,'hours'):null;return {self,third,tc:ok?self+third:null,hrs,tplh:ok&&hok&&total(t,'actual_coverage')===ids.size*dates.length*ms.length?ratio(total(t,'actual_self_tc'),hrs):null,rate:ok?ratio(third,self+third):null};}if(!weekOnly){let prev=ds.map(d=>add(d,-364)),x=calc(W.stores,W.cc,ds,raw.tc,raw.h),y=calc(W.stores,W.cc,prev,raw.py,raw.ph);let f=(v,k)=>v==null?'—':num(v*(k==='rate'?100:1))+(k==='rate'?'%':'');$('marketCards').innerHTML=[['總 TC','tc'],['自送 TC','self'],['第三方 TC','third'],['總工時（含值班）','hrs'],['TPLH','tplh'],['第三方使用率','rate']].map(([n,k])=>`<div class="stat">${n}<b>${f(x[k],k)}</b><small>去年 ${f(y[k],k)}</small></div>`).join('');let cs=centers.slice().sort(centerSort).filter(c=>W.cc.has(String(c.id))).map(c=>{let st=W.stores.filter(s=>String(s.center_id)===String(c.id)),cc=new Set([String(c.id)]);return {name:c.name,x:calc(st,cc,ds,raw.tc,raw.h),y:calc(st,cc,prev,raw.py,raw.ph)}});$('marketTable').innerHTML=table(['中心','總TC','工時','TPLH','去年TPLH','第三方%','去年第三方%'],cs.map(c=>[c.name,f(c.x.tc,'tc'),f(c.x.hrs,'hrs'),f(c.x.tplh,'tplh'),f(c.y.tplh,'tplh'),f(c.x.rate,'rate'),f(c.y.rate,'rate')]));const singleCenter=cs.length===1;const centerName=singleCenter?cs[0].name:'';$('marketSummaryTitle').textContent=singleCenter?centerName+'｜營運摘要（去年對應星期）':'中心比較｜去年對應星期';$('marketCompareChart').classList.toggle('hidden',singleCenter);$('marketTrendTitle').textContent=singleCenter?centerName+'｜每日 TPLH／3rd%（週一至週日）':'市場每日變化｜週一至週日';$('marketTrend').setAttribute('aria-label',singleCenter?centerName+' TPLH 與 3rd% 每週比較圖':'市場每日 TPLH 與 3rd% 每週比較圖');if(singleCenter){W.charts.marketTplh?.destroy();delete W.charts.marketTplh;}else{renderMarketCombo('marketTplh',cs.map(c=>c.name),cs);}}let wd=W.weekDays,wr=W.weekRaw;if(!wd?.length||!wr){W.charts.marketTrend?.destroy();delete W.charts.marketTrend;($('marketTrendChart')||$('marketTrend')).classList.add('hidden');$('marketNote').textContent='週圖載入中…';return;}($('marketTrendChart')||$('marketTrend')).classList.remove('hidden');const weekLabels=wd.map((d,i)=>d.slice(5).replace('-','/')+'（'+'一二三四五六日'[i]+'）');const weekRows=wd.map(d=>({x:calc(W.stores,W.cc,[d],wr.tc,wr.h),y:calc(W.stores,W.cc,[add(d,-364)],wr.py,wr.ph)}));renderMarketCombo('marketTrend',weekLabels,weekRows);$('marketNote').textContent=wd[0]+' ～ '+wd[6]+'｜依結束日期所在週（週一至週日），中心與時段依上方篩選；缺漏不顯示為零，去年為往前364天。';}
let timer;function queue(delay=150){clearTimeout(timer);W.ticket++;controller?.abort();if(activeTab()==='weeklyTracking'){W.loading=false;return;}W.loading=true;hideAnalysisViews();$('wfStatus').textContent='載入分析資料…';if(typeof delay==='number'&&delay===0)runWF();else timer=setTimeout(runWF,150);}window.wfReset=()=>{clearTimeout(timer);W.ticket++;controller?.abort();cache.clear();W.days=null;W.raw=null;W.weekRaw=null;W.weekDays=[];W.d25=[];W.slotData=[];W.slotMinutes=[];};window.wfReady=()=>{setDefaultAnalysisDates();resetWeekdays();$('wfPeak').value='0';$('wfOff').value='0';queue(0);};['center','group','restaurant','wfFrom','wfTo','wfHoliday'].forEach(id=>$(id).addEventListener('change',queue));$('wfWeekdayAll').addEventListener('change',weekdayChanged);weekdayChoices.forEach(el=>el.addEventListener('change',weekdayChanged));document.addEventListener('click',e=>{let menu=$('wfWeekdayMenu');if(menu.open&&!menu.contains(e.target))menu.open=false;});$('wfWeekdayMenu').addEventListener('keydown',e=>{if(e.key==='Escape'&&$('wfWeekdayMenu').open){$('wfWeekdayMenu').open=false;$('wfWeekdayMenu').querySelector('summary').focus();e.preventDefault();e.stopPropagation();}});updateWeekdayLabel();['wfPeak','wfOff','wfTargetP','wfTargetO'].forEach(id=>$(id).addEventListener('input',()=>{if(W.days)renderWF()}));$('tabs').addEventListener('click',e=>{if(e.target.closest('button[data-tab]'))queue();});
async function matrix(file){if(!file)throw Error('請選擇檔案');await ensureExcel();let w=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});return XLSX.utils.sheet_to_json(w.Sheets[w.SheetNames[0]],{header:1,defval:'',raw:true});}
function daystr(v){return datetime(v)?.slice(0,10)}function norm(v){return String(v??'').trim().replace(/\s/g,'').replace(/外送中心$/,'');}function minute(v){let m=String(v).match(/^(\d{2})(\d{2})\s*-/);return m?+m[1]*60+ +m[2]:null;}
async function saveRows(t,rows,status){cache.clear();for(let i=0;i<rows.length;i+=480){let {error}=await sb.from(t).upsert(rows.slice(i,i+480));if(error)throw error;$(status).textContent=`匯入 ${Math.min(i+480,rows.length)}/${rows.length}`;}$(status).textContent='匯入完成';cache.clear();queue();}
function parseLabor(a, centers){
 const clean=v=>String(v??'').trim(), header=a.findIndex(r=>r.map(clean).includes('STR_SN')&&r.map(clean).includes('TimeSlot'));
 if(header<1)throw Error('找不到 STR_SN／TimeSlot 雙層表頭');
 const h=a[header].map(clean), si=h.indexOf('STR_SN'), ti=h.indexOf('TimeSlot'), cols=[];let d=null;
 for(let i=0;i<h.length;i++){let v=a[header-1][i];if(clean(v)){let x=daystr(v);d=/^\d{4}-\d{2}-\d{2}$/.test(x||'')?x:null;}if(d&&['工時','工時_PY'].includes(h[i]))cols.push({i,d:h[i]==='工時_PY'?add(d,-364):d,py:h[i]==='工時_PY'});}
 if(!cols.length)throw Error('找不到日期／工時欄位');if(new Set(cols.map(x=>x.d)).size!==cols.length)throw Error('重複日期工時欄位');
 let map=new Map(),seen=new Set(),current=null,summary=new Map();
 for(let j=header+1;j<a.length;j++){let r=a[j],name=clean(r[si]),time=clean(r[ti]);if(name){current=null;if(!/^(total|合計|總計)$/i.test(name))current=name;}if(!time||/^(total|合計|總計)$/i.test(time))continue;let m=minute(time);if(m===null||!slots.includes(m))throw Error('第 '+(j+1)+' 列時段錯誤：'+time);if(!current)throw Error('第 '+(j+1)+' 列缺少中心');let matches=centers.filter(x=>norm(x.name)===norm(current));if(matches.length!==1)throw Error('中心無法唯一對應：'+current);let c=matches[0];
 for(let col of cols){let k=col.d+'|'+c.id,key=k+'|'+m;if(seen.has(key))throw Error('重複工時：'+key);seen.add(key);let raw=clean(r[col.i]),v=raw===''?0:Number(raw);if(!Number.isFinite(v)||v<0)throw Error('第 '+(j+1)+' 列工時錯誤');if(!map.has(k)){map.set(k,slots.map(minute=>({date:col.d,center_id:String(c.id),minute,hours:0})));summary.set(k,{name:c.name,date:col.d,py:col.py,hours:0});}map.get(k)[m/30].hours=v;summary.get(k).hours+=v;}}
 if(!map.size)throw Error('沒有工時');return {rows:[...map.values()].flat(),summary:[...summary.values()],hasPY:cols.some(c=>c.py)};
}
$('laborImport').onclick=async()=>{let writing=false;try{let result=parseLabor(await matrix($('laborFile').files[0]),centers);let lines=result.summary.map(x=>`${x.name} ${x.date}${x.py?' (PY)':''}：${x.hours.toFixed(2)} 小時`);$('laborStatus').textContent=lines.join('\n');if(!confirm(`共 ${result.summary.length} 中心日期；${result.hasPY?'PY依364天歸屬':'無PY欄位，不匯入去年工時'}。\n${lines.join('\n')}\n確認為完整匯出，空白及未列時段為零並覆蓋上述中心日期？`))return;writing=true;await saveRows('wf_labor',result.rows,'laborStatus');}catch(e){$('laborStatus').textContent=(writing?'未完成（可能部分寫入）：':'檢查未通過，未寫入：')+e.message;}};
function parseDmsOrders(a,stores){
 const headers=['到達時間','實際送達時間','實際抵達時間','抵達時間','實際到達時間','實際送達','送達時間'];
 const arrivalHeader=headers.find(h=>a.some(r=>Object.prototype.hasOwnProperty.call(r,h)));
 if(!arrivalHeader)throw Error('找不到實際送達時間欄位，請確認 DMS 匯出表頭');
 const hasD25=a.some(r=>Object.prototype.hasOwnProperty.call(r,'D25'));
 const records=new Map(),dates=new Set(),bad=new Set();let unknown=0,skip=0,duplicate=0,crossActual=0,crossPlaced=0;
 const parseTime=v=>{
  const t=datetime(v);if(!t||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(t))return null;
  const date=t.slice(0,10),h=Number(t.slice(11,13)),m=Number(t.slice(14,16)),s=Number(t.slice(17,19)||0);
  if(h>23||m>59||s>59)return null;
  const stamp=Date.parse(date+'T'+t.slice(11,16)+':'+String(s).padStart(2,'0')+'+08:00');
  if(!Number.isFinite(stamp)||new Date(stamp+28800000).toISOString().slice(0,10)!==date)return null;
  return {date,min:Math.floor((h*60+m)/30)*30,bin:Math.ceil((h*60+m+s/60)/15)*15,stamp};
 };
 for(let i=0;i<a.length;i++){
  const r=a[i];if(r['訂單']!=='已送達'){skip++;continue;}
  const id=String(r['reg order id']??'').trim(),code=id.split('-')[0];
  if(!id)throw Error('第 '+(i+2)+' 列訂單編號空白');
  const s=stores.find(x=>String(x.restaurant_code).toUpperCase()===code.toUpperCase())||stores.find(x=>norm(x.restaurant_name)===norm(r.ID));
  if(!s){bad.add(String(r.ID));continue;}
  const dt=parseTime(r['原預計送達時間']);if(!dt)throw Error('第 '+(i+2)+' 列原預計送達時間錯誤');
  const v=String(r['自動/手動']??'').trim();dates.add(dt.date);
  if(!['自動','手動','第三方'].includes(v)){unknown++;continue;}
  const at=parseTime(r[arrivalHeader]);if(!at)throw Error('第 '+(i+2)+' 列實際送達時間缺漏或格式錯誤');
  const placed=parseTime(r['落單時間']);let hit=null;
  if(hasD25&&placed){const flag=String(r.D25??'').trim().toUpperCase();if(v==='第三方'){const elapsed=(at.stamp-placed.stamp)/60000;if(elapsed>=0)hit=elapsed<=26;}else if(flag==='Y'||flag==='N')hit=flag==='Y';}
  const fact={order_id:id,source_day:dt.date,restaurant_id:Number(s.id),promised_min:dt.min,promised_15:dt.bin,actual_day:at.date,actual_min:at.min,is_third:v==='第三方',placed_day:placed?.date??null,placed_min:placed?.min??null,d25_hit:hit};
  if(records.has(id)){if(JSON.stringify(records.get(id))!==JSON.stringify(fact))throw Error('訂單編號重複但統計內容不一致：'+id+'，請先核對');duplicate++;continue;}
  records.set(id,fact);if(at.date!==dt.date)crossActual++;if(placed&&placed.date!==dt.date)crossPlaced++;
 }
 if(bad.size)throw Error('餐廳未對應：'+[...bad].join('、'));
 if(!records.size)throw Error('沒有有效訂單');
 const orders=[...records.values()],sourceDates=[...dates].sort(),validDates=new Set(orders.map(x=>x.source_day));
 if(sourceDates.some(d=>!validDates.has(d)))throw Error('部分日期沒有已辨識配送類型的訂單，無法確認完整性');
 return {orders,dates:sourceDates,hasD25,unknown,skip,duplicate,crossActual,crossPlaced};
}
$('orderImport').onclick=async()=>{
 const button=$('orderImport'),status=$('orderStatus');
 let progress=$('orderProgress');if(!progress){progress=document.createElement('progress');progress.id='orderProgress';progress.max=100;progress.style.width='100%';status.before(progress);status.style.whiteSpace='pre-wrap';}
 if(button.disabled)return;button.disabled=true;
 let p=null,staged=0,phase='validation',summary='';
 const show=(msg,pct)=>{status.textContent=pct+'%｜'+msg;progress.hidden=false;progress.value=pct;};
 const fmt=n=>Number(n).toLocaleString();
 async function rpcRetry(name,args){
  let last;
  for(let i=0;i<2;i++){
   try{const {data,error}=await sb.rpc(name,args);if(!error)return data;last=error;
    if(error.code&&!['57014','PGRST003','PGRST000','PGRST001','PGRST002'].includes(error.code))throw Object.assign(Error(error.message),{permanent:true});
   }catch(e){if(e.permanent)throw e;last=e;}
   if(i===0)await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw Error(last?.message||'資料庫沒有回應');
 }
 try{
  if(profile?.role!=='op_admin')throw Error('僅 OP 管理員可匯入');
  show('讀取與驗證 Excel…',0);
  p=parseDmsOrders(await readExcel($('orderFile').files[0]),restaurants);
  const expected=Object.fromEntries(p.dates.map(d=>[d,0]));
  for(const o of p.orders)expected[o.source_day]++;
  summary='有效 '+fmt(p.orders.length)+' 筆；檔內重複已排除 '+fmt(p.duplicate)+' 筆；跨日實際送達 '+fmt(p.crossActual)+' 筆；落單跨日 '+fmt(p.crossPlaced)+' 筆；未知配送類型 '+fmt(p.unknown)+' 筆；其他狀態 '+fmt(p.skip)+' 筆。';
  const daily=p.dates.map(d=>d+'：'+fmt(expected[d])+' 筆').join('\n');
  show(summary+'\n'+daily,0);
  if(!confirm(summary+'\n原預計日期：\n'+daily+'\n確認為上述日期全市場完整檔案？分批暫存不會修改正式資料；全部通過後才會一次交易覆蓋確認日期，並依各自日期重算實際送達及 D25。未有新版完整訂單索引的相鄰日期仍會保留原彙總並待補計。')){show('已取消匯入，未寫入正式資料。',0);return;}
  const job=crypto.randomUUID(),size=500,batches=Math.ceil(p.orders.length/size);
  phase='staging';
  for(let k=0;k<batches;k++){
   const rows=p.orders.slice(k*size,(k+1)*size);
   show('分批暫存 '+(k+1)+'/'+batches+'｜'+fmt(staged)+'/'+fmt(p.orders.length)+' 筆（正式入庫 0 筆）\n'+summary,Math.floor(90*staged/p.orders.length));
   const n=await rpcRetry('wf_stage_dms_batch',{p_job:job,p_batch:k,p_orders:rows});
   if(Number(n)!==rows.length)throw Error('第 '+(k+1)+' 批驗證筆數不符');
   staged+=rows.length;
   show('已暫存 '+fmt(staged)+'/'+fmt(p.orders.length)+' 筆｜'+(k+1)+'/'+batches+' 批（正式入庫 0 筆）\n'+summary,Math.floor(90*staged/p.orders.length));
  }
  phase='commit';
  show('暫存完成 '+fmt(staged)+' 筆；正在正式入庫並核對訂單索引、30 分鐘 TC 與 15 分鐘 TC…\n'+summary,90);
  const data=await rpcRetry('wf_commit_dms_batches',{p_job:job,p_dates:p.dates,p_expected:expected,p_batches:batches,p_total:p.orders.length,p_has_d25:p.hasD25});
  if(Number(data?.orders)!==p.orders.length||p.dates.some(d=>['orders','tc30','tc15'].some(key=>Number(data?.verified?.[d]?.[key])!==expected[d])))throw Error('正式入庫回報驗證不符，請重新查核');
  const pendingActual=data?.pending_actual||[],pendingD25=data?.pending_d25||[];
  const pending=[pendingActual.length?'實際送達待補計日期：'+pendingActual.join('、'):'',p.hasD25&&pendingD25.length?'D25 待補計日期：'+pendingD25.join('、'):''].filter(Boolean);
  show('匯入完成｜100% 已通過資料庫核對\n成功 '+fmt(data.orders)+' 筆（新增 '+fmt(data.new_orders)+'、既有訂單重算 '+fmt(data.existing_orders)+'）；失敗 0 筆；檔內重複略過 '+fmt(p.duplicate)+' 筆。\n'+summary+'\n'+daily+(pending.length?'\n提醒：'+pending.join('；')+'。保留這些日期既有彙總，待完整日期匯入後補計。':''),100);
  cache.clear();queue();
 }catch(e){
  if(phase==='staging')show('暫存中斷，正式入庫 0 筆；已暫存 '+fmt(staged)+' 筆；失敗／未完成 '+fmt(p.orders.length)+' 筆。\n請重新上傳原完整 Excel，不會覆蓋歷史資料。\n'+e.message+'\n'+summary,Math.floor(90*staged/p.orders.length));
  else if(phase==='commit')show('正式入庫未確認成功：已暫存 '+fmt(staged)+' 筆；已確認成功 0 筆；未確認 '+fmt(p.orders.length)+' 筆。\n若交易失敗，正式資料整筆回滾；若網路中斷，請安全重傳相同完整檔案核對。\n'+e.message+'\n'+summary,90);
  else show('檢查未通過，尚未寫入：'+e.message,0);
 }finally{button.disabled=false;}
};

$('groupMetric').addEventListener('change',()=>{if(!W.loading&&activeTab()==='groupDemand')renderGroup()});$('groupNameCenter').onchange=editGroupNames;$('saveGroupNames').onclick=()=>{let c=cn(centerName($('groupNameCenter').value));for(let el of $('groupNameRows').querySelectorAll('input'))groupOverrides[c+'|'+el.dataset.group]=el.value.trim();try{localStorage.setItem('wf_group_names_v8',JSON.stringify(groupOverrides));updateFilters();alert('已儲存於此瀏覽器');}catch(e){alert('無法儲存：'+e.message)}};

function layoutFilters(){let tab=activeTab();$("analysisFilters").classList.toggle("hidden",["admin","weeklyTracking"].includes(tab));document.querySelector(".scenario-row").classList.toggle("hidden",!["workforce","groupDemand"].includes(tab));}$("tabs").addEventListener("click",layoutFilters);layoutFilters();

function renderD25(ms){let panel=$('wfD25Panel');if(!panel){panel=document.createElement('div');panel.id='wfD25Panel';panel.className='card';panel.innerHTML='<h3>D25｜依落單時間</h3><p>自送依 DMS Y/N；第三方 26 分鐘內。無有效資料顯示 —。</p><select id="wfD25Type"><option value="all">全部外送</option><option value="self">自有外送</option><option value="third">第三方</option></select> <select id="wfD25Step"><option value="30">半小時</option><option value="60">每小時</option></select> 目標 % <input id="wfD25Target" type="number" min="0" max="100" value="57" style="width:75px"><div id="wfD25Status"></div><canvas id="wfD25Chart"></canvas>';$(activeTab()).appendChild(panel);for(let id of ['wfD25Type','wfD25Step','wfD25Target'])$(id).onchange=()=>renderD25(selectedSlots());}let host=$(activeTab());if(panel.parentElement!==host)host.appendChild(panel);let type=$('wfD25Type').value,step=Number($('wfD25Step').value),goal=Number($('wfD25Target').value),bins=new Map();for(let m of ms)bins.set(Math.floor(m/step)*step,[0,0]);for(let r of W.d25||[]){if(!ms.includes(Number(r.minute)))continue;let a=bins.get(Math.floor(r.minute/step)*step);if(type!=='third'){a[0]+=Number(r.self_tc||0);a[1]+=Number(r.self_hit||0);}if(type!=='self'){a[0]+=Number(r.third_tc||0);a[1]+=Number(r.third_hit||0);}}let values=[...bins.values()].map(([n,h])=>n?100*h/n:null);$('wfD25Status').textContent=W.d25Error?'D25 讀取失敗，請重新切換頁面或日期再試。':values.every(v=>v===null)?'無有效 D25 資料，請匯入原始 DMS 報表。':'';chart('wfD25Chart',[...bins.keys()].map(label),[{type:'bar',label:'D25 %',data:values,backgroundColor:values.map(v=>v===null?'#94a3b8':v>=goal?'#0d9488':'#dc2626')},{type:'line',label:'目標 %',data:values.map(()=>goal),borderColor:'#64748b',borderDash:[5,3],pointRadius:0}],{layout:{padding:{top:20}},plugins:{datalabels:{display:c=>c.dataset.type==='bar'&&c.dataset.data[c.dataIndex]!=null,anchor:'end',align:'end',offset:2,clip:false,color:'#334155',font:{size:11,weight:'bold'},formatter:v=>v.toFixed(1)+'%'}},scales:{y:{min:0,max:100,ticks:{callback:v=>v+'%'}}}});}

function renderOrderSlots(){
 if(activeTab()!=='orderSlots'||W.loading||!W.days)return;
 const days=W.days.length,minutes=W.slotMinutes||[],stores=W.stores.slice().sort(storeSort),mode=$('slotMode').value,type=$('slotDelivery').value;
 const idx=new Map((W.slotData||[]).map(r=>[String(r.restaurant_id)+'|'+r.minute,r]));
 const value=(s,m)=>{const r=idx.get(String(s.id)+'|'+m);if(!r||Number(r.days)!==days)return null;const n=(type==='third'?0:Number(r.self_tc))+(type==='self'?0:Number(r.third_tc));return mode==='avg'?n/days:n;};
 const allSum=vs=>vs.length&&vs.every(v=>v!==null)?vs.reduce((a,b)=>a+b,0):null;
 const rows=stores.map(s=>({name:(String(s.restaurant_code||'')+' '+s.restaurant_name).trim(),group:centerName(s.center_id)+' / '+groupTitle(centerName(s.center_id),groupCode(s)),values:minutes.map(m=>value(s,m))}));
 const totals=minutes.map((m,i)=>allSum(rows.map(r=>r.values[i])));
 const max=rows.reduce((a,r)=>r.values.reduce((b,v)=>Math.max(b,v||0),a),1);
 const missing=rows.reduce((n,r)=>n+r.values.filter(v=>v===null).length,0);
 const f=v=>v===null?'—':mode==='avg'?(Number.isInteger(v)?String(v):v.toFixed(2)):v.toLocaleString('zh-TW');
 const cell=(v,heat=true)=>v===null?'<td class="slot-missing" title="所選日期資料未完整">—</td>':`<td class="${v===0?'slot-zero':''}"${heat&&v>0?' style="background:rgba(37,99,235,'+Math.min(.6,.08+v/max*.52)+')"':''}>${f(v)}</td>`;
 const heads=['餐廳',...minutes.map(label),'合計'];
 $('slotTable').innerHTML=rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+safe(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr><td title="'+safe(r.group)+'">'+safe(r.name)+'</td>'+r.values.map(v=>cell(v)).join('')+cell(allSum(r.values),false)+'</tr>').join('')+'</tbody><tfoot><tr><td>範圍合計</td>'+totals.map(v=>cell(v,false)).join('')+cell(allSum(totals),false)+'</tr></tfoot></table>':'<p class="subtle" style="padding:12px">篩選範圍內沒有餐廳。</p>';
 $('wfStatus').textContent='已選定 '+days+' 天、'+stores.length+' 家餐廳。';
 $('slotNote').textContent=(mode==='avg'?'每日平均 TC＝期間訂單數 ÷ 所選日期天數。':'顯示所選日期的訂單數合計。')+' 顏色越深代表單量越高；0 為已匯入且無訂單，— 為日期資料未完整。'+(missing?' 缺漏 '+missing.toLocaleString()+' 格。':'');
 $('slotExport').disabled=!rows.length;
 const scope={from:$('wfFrom').value,to:$('wfTo').value,center:$('center').selectedOptions[0]?.textContent||'全市場',group:$('group').selectedOptions[0]?.textContent||'全部 Group',restaurant:$('restaurant').selectedOptions[0]?.textContent||'全部餐廳',weekday:$('wfWeekdayText').textContent,excludeHoliday:$('wfHoliday').checked,start:label(minutes[0]),end:label(minutes[minutes.length-1]),dates:W.days.slice(),type:$('slotDelivery').selectedOptions[0]?.textContent||type,mode:mode==='avg'?'每日平均 TC':'期間合計 TC'};
 $('slotExport').onclick=async()=>{
  const btn=$('slotExport');if(btn.disabled||W.loading||activeTab()!=='orderSlots')return;
  const handler=btn.onclick;btn.disabled=true;
  try{
   const ExcelJS=await ensureStyledExcel();
   const wb=buildOrderSlotWorkbook(ExcelJS,{rows,minutes,totals,scope,mode});
   const bytes=await wb.xlsx.writeBuffer();
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const a=document.createElement('a');a.href=url;a.download='時段訂單統計_'+scope.from+'_'+scope.to+'_'+(mode==='avg'?'平均':'合計')+'.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){err(e)}finally{if(!W.loading&&activeTab()==='orderSlots'&&btn.onclick===handler)btn.disabled=false;}
 };
}
$('slotDelivery').addEventListener('change',renderOrderSlots);
$('slotMode').addEventListener('change',renderOrderSlots);

let styledExcelPromise;
function ensureStyledExcel(){
 if(window.ExcelJS)return Promise.resolve(window.ExcelJS);
 if(!styledExcelPromise)styledExcelPromise=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';s.integrity='sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz';s.crossOrigin='anonymous';
  s.onload=()=>window.ExcelJS?resolve(window.ExcelJS):reject(Error('Excel 匯出元件未正確載入'));
  s.onerror=()=>{s.remove();reject(Error('Excel 匯出元件載入失敗，請確認網路連線後再試。'));};document.head.appendChild(s);
 }).catch(e=>{styledExcelPromise=null;throw e;});
 return styledExcelPromise;
}
function buildOrderSlotWorkbook(ExcelJS,{rows,minutes,totals,scope,mode}){
 const wb=new ExcelJS.Workbook();
 const ws=wb.addWorksheet('時段訂單統計',{views:[{state:'frozen',xSplit:3,ySplit:1,topLeftCell:'D2',activeCell:'D2',showGridLines:false,zoomScale:90}]});
 const sum=vs=>vs.length&&vs.every(v=>v!==null)?vs.reduce((a,b)=>a+b,0):null;
 const raw=v=>v===null?'—':v;
 const headers=['餐廳','中心 / Group','合計',...minutes.map(label)];
 ws.columns=[{width:23},{width:21},{width:10},...minutes.map(()=>({width:7.3}))];
 ws.addRow(headers);
 for(const r of rows)ws.addRow([r.name,r.group,raw(sum(r.values)),...r.values.map(raw)]);
 ws.addRow(['範圍合計','',raw(sum(totals)),...totals.map(raw)]);
 const max=rows.reduce((a,r)=>r.values.reduce((b,v)=>Math.max(b,Math.round(v||0)),a),1);
 const fill=argb=>({type:'pattern',pattern:'solid',fgColor:{argb}});
 const grid={style:'thin',color:{argb:'FFDCE3EC'}},divider={style:'medium',color:{argb:'FF91A6BF'}};
 const palette=['FFE6EFFC','FFC9DEF7','FF9BBFEF','FF6098DC','FF275EAA'];
 for(let i=1;i<=ws.rowCount;i++){
  const row=ws.getRow(i),head=i===1,foot=i===ws.rowCount,groupStart=!head&&!foot&&i>2&&rows[i-2].group!==rows[i-3].group;
  row.height=head?26:foot?24:19;
  for(let c=1;c<=headers.length;c++){
   const cell=row.getCell(c),time=c>=4,major=time&&minutes[c-4]%60===0,missing=cell.value==='—',v=typeof cell.value==='number'?cell.value:null;
   let bg=i%2===0?'FFF8FAFC':'FFFFFFFF',fg='FF16243B';
   if(head){bg='FF344862';fg='FFFFFFFF';}
   else if(foot){bg='FFDCE8F6';fg='FF173A68';}
   else if(missing){bg='FFF0F2F5';fg='FF8795A8';}
   else if(c===3){bg='FFEBF2FA';fg='FF173A68';}
   else if(time&&v!==null){if(Math.round(v)===0){fg='FF8290A1';}else{const k=Math.min(4,Math.max(0,Math.ceil(Math.round(v)/max*5)-1));bg=palette[k];if(k>=3)fg=k===4?'FFFFFFFF':'FF102D55';}}
   cell.fill=fill(bg);
   cell.font={name:'Microsoft JhengHei',size:10,bold:head||foot||c===3,color:{argb:fg}};
   cell.alignment={vertical:'middle',horizontal:head||c>=3?'center':'left',wrapText:false,indent:!head&&c<=2?1:0};
   cell.border={top:groupStart||foot?divider:grid,bottom:grid,left:major||c===3?divider:grid,right:grid};
   if(v!==null)cell.numFmt='#,##0';
  }
 }
 const info=wb.addWorksheet('分析條件',{views:[{state:'frozen',ySplit:1,showGridLines:false}]});
 info.columns=[{width:24},{width:76}];
 info.addRows([['分析條件','設定'],['開始日期',scope.from],['結束日期',scope.to],['中心',scope.center],['Group',scope.group],['餐廳',scope.restaurant],['星期篩選',scope.weekday],['排除已標記假日',scope.excludeHoliday?'是':'否'],['開始時段',scope.start],['結束時段',scope.end],['配送類型',scope.type],['顯示方式',scope.mode],['統計基準','原預計送達時間'],['有效篩選日期天數',scope.dates.length],['餐廳數',rows.length],['時段定義','每 15 分鐘，表頭為區間結束時間。'],['閱讀方式','藍色越深代表顯示單量越高；— 為資料未完整；0 為零或平均四捨五入後為零。'],['平均計算','每日平均 TC＝期間訂單數 ÷ 所選日期天數。整數顯示、原始平均值保留精度；合計依原始值計算。'],[],['實際納入日期'],...scope.dates.map(d=>[d])]);
 info.eachRow((row,n)=>{row.height=n===17||n===18?36:21;for(let c=1;c<=2;c++){let cell=row.getCell(c);let header=n===1||n===20;cell.fill=fill(header?'FF344862':c===1?'FFEBF2FA':n%2===0?'FFF8FAFC':'FFFFFFFF');cell.font={name:'Microsoft JhengHei',size:10,bold:header||c===1,color:{argb:header?'FFFFFFFF':'FF16243B'}};cell.alignment={vertical:'middle',horizontal:'left',wrapText:true,indent:1};cell.border={top:grid,bottom:grid,left:grid,right:grid};}});
 return wb;
}
