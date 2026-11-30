/* Independent browser refresh of quarterly vacancies from Statistics Denmark. */
(() => {
'use strict';
const card = document.getElementById('ledige-stillinger');
if (!card) return;
const fmt = (v, d=0) => Number(v).toLocaleString('da-DK', {minimumFractionDigits:d,maximumFractionDigits:d});
const periodLabel = p => p.slice(-1)+'. kvartal '+p.slice(0,4);
let years = 3;
let rows = [
{period:'2026K1',total:68399,rate:2.1,private:51957,privateRate:2.2},
{period:'2026K2',total:76199,rate:2.3,private:59418,privateRate:2.5},
{period:'2026K3',total:68535,rate:2.1,private:54251,privateRate:2.3}
];
function decode(payload) {
 const ds=payload.dataset, dims=ds.dimension, ids=dims.id, sizes=dims.size;
 const idx = code => dims[code].category.index;
 const periods=Object.keys(idx('Tid')).sort();
 function value(period,sector,unit) {
  const coords={Tid:period,REGION:'001',SEKTOR:sector,ENHED:unit,ContentsCode:'LSK12'};
  let flat=0;
  ids.forEach((id,i)=>{
   const position=idx(id)[coords[id]];
   if (!Number.isInteger(position)) throw new Error('Ukendt tabeldimension');
   flat=flat*sizes[i]+position;
  });
  const v=Array.isArray(ds.value)?ds.value[flat]:ds.value[String(flat)];
  return typeof v==='number'&&Number.isFinite(v)?v:null;
 }
 const result=periods.map(period=>({period,total:value(period,'1000','LS'),rate:value(period,'1000','ALS'),private:value(period,'1040','LS'),privateRate:value(period,'1040','ALS')}));
 for(const r of result) {
  if(!/^\d{4}K[1-4]$/.test(r.period)) throw new Error('Ugyldig periode');
  for(const k of ['total','rate','private','privateRate']) if(r[k]!==null && (!Number.isFinite(r[k])||r[k]<0)) throw new Error('Ugyldigt tal');
  if(r.total!==null&&r.private!==null&&r.private>r.total) throw new Error('Sektorer passer ikke');
  if((r.rate??0)>100||(r.privateRate??0)>100) throw new Error('Ugyldig andel');
 }
 const available=result.filter(r=>[r.total,r.rate,r.private,r.privateRate].every(Number.isFinite));
 if(!available.length) throw new Error('Ingen komplette kvartaler');
 return available;
}
function render() {
 const last=rows.at(-1);
 card.querySelector('.eyebrow span').textContent=periodLabel(last.period);
 for(const [key,d] of [['total',0],['private',0],['rate',1],['privateRate',1]]) card.querySelector('[data-vacancy="'+key+'"]').textContent=fmt(last[key],d);
 const body=card.querySelector('tbody');body.replaceChildren();
 for(const r of [...rows].reverse()){
  const tr=document.createElement('tr');
  [periodLabel(r.period),fmt(r.total),fmt(r.rate,1)+' %',fmt(r.private),fmt(r.privateRate,1)+' %'].forEach((v,i)=>{const c=document.createElement(i?'td':'th');if(!i)c.scope='row';c.textContent=v;tr.appendChild(c);});
  body.appendChild(tr);
 }
 const serial=p=>Number(p.slice(0,4))*4+Number(p.slice(-1))-1;
 const end=serial(last.period),start=end-years*4;
 const shown=rows.filter(r=>serial(r.period)>=start);
 const max=Math.max(...shown.map(r=>r.total),1);
 const step=Math.max(1000,Math.ceil(max/50000)*10000),top=Math.ceil(max/step)*step;
 let svg='';
 for(let v=0;v<=top;v+=step){const y=130-120*v/top;svg+='<path d="M0 '+y+'h520" stroke="#d5dfdc"/><text x="528" y="'+(y+4)+'">'+fmt(v)+'</text>';}
 for(const [key,color]of [['total','#006d66'],['private','#9b4730']]){
  let prev=null;
  const points=shown.map(r=>{const s=serial(r.period),move=prev===null||s!==prev+1;prev=s;return(move?'M':'L')+(520*(s-start)/(end-start)).toFixed(2)+' '+(130-120*r[key]/top).toFixed(2);});
  svg+='<path d="'+points.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3"/>';
 }
 card.querySelector('svg').innerHTML=svg;
 const startPeriod=Math.floor(start/4)+'K'+(start%4+1);
 card.querySelector('.axis span:first-child').textContent=periodLabel(startPeriod);
 card.querySelector('.axis span:last-child').textContent=periodLabel(last.period);
}
document.querySelectorAll('.global-periods button[data-years]').forEach(button=>button.addEventListener('click',()=>{years=Number(button.dataset.years);render();}));
render();
const query=new URLSearchParams({REGION:'001',ENHED:'LS,ALS',SEKTOR:'1000,1040',Tid:'*',lang:'da'});
fetch('https://api.statbank.dk/v1/data/LSK12/JSONSTAT?'+query,{cache:'no-store'})
.then(r=>{if(!r.ok)throw new Error('Kilden svarede ikke');return r.json();})
.then(data=>{const fresh=decode(data);if(fresh.at(-1).period<rows.at(-1).period)throw new Error('Kilden er ældre end de gemte tal');rows=fresh;render();card.querySelector('[data-vacancy-status]').textContent='Kontrolleret direkte hos Danmarks Statistik ved indlæsning.';})
.catch(()=>{card.querySelector('[data-vacancy-status]').textContent='Seneste kildehentning mislykkedes. Gemte tal vises; genindlæs siden for at prøve igen.';});
})();
