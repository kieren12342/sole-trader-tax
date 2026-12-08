'use strict';
/* Local-only filing preparation. All money sums use integer pennies. No API calls. */
const FilingCore = (() => {
  const YEARS = Object.freeze([2023, 2024, 2025, 2026]);
  const KEY = 'filingV1';
  const MAX_FILE = 512 * 1024, MAX_ATTACH = 1536 * 1024;
  const TYPES = ['income','expenses','mileage'];
  const MIME = Object.freeze({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'});
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clean = (v,n=300) => typeof v==='string' && v.length<=n && !v.includes('\0');
  const requireThat = (ok,msg) => {if(!ok) throw Error(msg);};
  const integer = v => Number.isSafeInteger(v) && v>=0;
  const yearLabel = y => `${y}/${String(y+1).slice(-2)}`;
  function dateOK(v){return typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;}
  function yearOf(v){requireThat(dateOK(v),'Invalid ledger date');return +v.slice(0,4)-(v.slice(5)<'04-06'?1:0);}
  function today(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  function pennies(n){requireThat(typeof n==='number' && Number.isFinite(n) && n>=0,'Invalid money amount');const p=Math.round(n*100);requireThat(integer(p) && Math.abs(n-p/100)<1e-7,'Money must be recorded to whole pennies');return p;}
  function add(a,b){const c=a+b;requireThat(Number.isSafeInteger(c),'Total exceeds safe money range');return c;}
  const pounds=p=>p==null?'':(p/100).toFixed(2);
  const format=p=>p==null?'Not reviewed':new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(p/100);
  // Internal identifiers are not HMRC JSON field names. Stable labels, with tax-year-specific rules.
  const categories = Object.freeze({goods:'Goods / stock / materials',cis:'Construction subcontractors',staff:'Staff costs',travel:'Car, van and travel',premises:'Rent, rates, power and insurance',repairs:'Property and equipment repairs',office:'Phone, stationery and office',advertising:'Advertising',entertainment:'Business entertainment (disallowable)',interest:'Loan interest',financial:'Bank and financial charges',professional:'Accountancy, legal and professional fees',other:'Other business expenses',capital:'Capital items / separate tax review',private:'Personal / non-business (excluded)'});
  const incomeCategories = Object.freeze({turnover:'Turnover (sales, fees, takings)',otherIncome:'Other business income',private:'Non-trade income (excluded)'});
  const hints = Object.freeze({fuel:'travel',vehicle_maintenance:'travel',food:'travel',tools:'capital',clothes:'other',insurance:'premises',phone:'office',office:'office',other:'other'});
  function rules(year){requireThat(YEARS.includes(year),'Unsupported filing year (supported: 2023/24–2026/27)');return {year,label:yearLabel(year),start:`${year}-04-06`,end:`${year+1}-04-05`,deadline:`${year+2}-01-31`,keepUntil:`${year+7}-01-31`,cashDefault:year>=2024,mtd:year>=2026,firstCarVanPence:year>=2026?55:45,laterCarVanPence:25,motorcyclePence:24,version:`uk-se-${year}-v1`,categories,incomeCategories};}
  function periods(year){const r=rules(year);return [{id:'annual',label:'Annual',start:r.start,end:r.end,deadline:r.deadline}, ...[0,1,2,3].map(i=>({id:`q${i+1}`,label:`Q${i+1} cumulative`,start:r.start,end:[`${year}-07-05`,`${year}-10-05`,`${year+1}-01-05`,r.end][i],deadline:[`${year}-08-07`,`${year}-11-07`,`${year+1}-02-07`,`${year+1}-05-07`][i]}))];}
  const empty=()=>({version:1,reviews:{},receipts:[],yearSettings:{}});
  function recordKey(type,id){requireThat(TYPES.includes(type)&&integer(id),'Invalid record identifier');return `${type}:${id}`;}
  function snapshot(type,x){return JSON.stringify([type,x.id,x.date,type==='mileage'?x.miles:x.amount,x.description??'',x.category??'',x.start??null,x.end??null,x.fuel??null,x.mpg??null,x.fullTank??null]);}
  function signatureYear(s){try{const a=JSON.parse(s);return Array.isArray(a)&&TYPES.includes(a[0])&&integer(a[1])&&dateOK(a[2])?yearOf(a[2]):null;}catch{return null;}}
  function signatureMatchesKey(s,k){try{const a=JSON.parse(s);return signatureYear(s)!==null && recordKey(a[0],a[1])===k;}catch{return false;}}
  function validTrade(s){return clean(s,80)&&s===s.trim()&&s.length>0;}
  function attachmentBytes(a){
    requireThat(obj(a)&&own(MIME,a.mime)&&clean(a.name,160)&&a.name.length>0&&typeof a.base64==='string'&&a.base64.length<=Math.ceil(MAX_FILE/3)*4&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(a.base64),'Invalid receipt attachment');
    const bin=atob(a.base64), bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
    requireThat(bytes.length>0&&bytes.length<=MAX_FILE,'Receipt file must be 512 KiB or smaller');
    const signature=a.mime==='application/pdf'?[37,80,68,70,45]:a.mime==='image/jpeg'?[255,216,255]:[137,80,78,71,13,10,26,10];
    requireThat(signature.every((v,i)=>bytes[i]===v),'Receipt content does not match PDF/JPEG/PNG');return bytes;
  }
  function validateReview(k,r){
    requireThat(obj(r)&&clean(r.snapshot,20000)&&signatureMatchesKey(r.snapshot,k)&&YEARS.includes(r.year)&&signatureYear(r.snapshot)===r.year&&r.rulesVersion===rules(r.year).version&&validTrade(r.trade)&&clean(r.note,500)&&clean(r.reviewedAt,40),'Invalid filing review');
    const [type]=k.split(':'), a=JSON.parse(r.snapshot), original=a[3];
    if(type==='mileage'){
      requireThat(typeof r.businessMiles==='number'&&Number.isFinite(r.businessMiles)&&r.businessMiles>=0&&typeof original==='number'&&r.businessMiles<=original&&clean(r.vehicle,100)&&clean(r.note,500)&&(r.businessMiles===0||(r.vehicle.trim()&&r.note.trim())),'Invalid mileage review (vehicle and journey purpose required for business miles)');
    }else{
      requireThat(own(type==='income'?incomeCategories:categories,r.category)&&integer(r.businessPence)&&r.businessPence<=pennies(original),'Invalid categorised business amount');
      if(r.category==='private')requireThat(r.businessPence===0,'Excluded records must have zero business amount');
      if(type==='expenses'){
        requireThat(integer(r.allowablePence)&&r.allowablePence<=r.businessPence,'Allowable amount exceeds business amount');
        if(['private','capital','entertainment'].includes(r.category))requireThat(r.allowablePence===0,'This category must be excluded from ordinary allowable expenses');
      }
    }
  }
  function validate(ext){
    if(ext==null)return empty();
    requireThat(obj(ext)&&ext.version===1&&obj(ext.reviews)&&Array.isArray(ext.receipts)&&obj(ext.yearSettings),'Unsupported or damaged filing records. Original backup must be preserved.');
    for(const [k,r] of Object.entries(ext.reviews))validateReview(k,r);
    for(const [y,s] of Object.entries(ext.yearSettings))requireThat(YEARS.includes(+y)&&String(+y)===y&&obj(s)&&['cash','traditional'].includes(s.basis),'Invalid filing accounting basis');
    const ids=new Set();let size=0;
    for(const r of ext.receipts){
      requireThat(obj(r)&&clean(r.id,80)&&/^[A-Za-z0-9_-]+$/.test(r.id)&&!ids.has(r.id)&&clean(r.recordKey,80)&&r.recordKey.startsWith('expenses:')&&clean(r.snapshot,20000)&&signatureMatchesKey(r.snapshot,r.recordKey)&&signatureYear(r.snapshot)===r.year&&YEARS.includes(r.year)&&dateOK(r.date)&&clean(r.supplier,160)&&r.supplier.trim()&&clean(r.reference,300)&&clean(r.note,500)&&integer(r.totalPence)&&clean(r.createdAt,40),'Invalid receipt record');ids.add(r.id);
      requireThat(r.reference.trim()||r.attachment,'Supply a receipt reference or a file');
      if(r.attachment!=null){attachmentBytes(r.attachment);size=add(size,r.attachment.base64.length);}
    }
    requireThat(size<=MAX_ATTACH,'Receipt attachment storage limit reached. Use external references and keep original files backed up.');return ext;
  }
  function extension(data){return validate(data[KEY]);}
  function getRecord(data,key){const [type,id]=key.split(':');requireThat(TYPES.includes(type)&&/^\d+$/.test(id)&&recordKey(type,+id)===key,'Invalid record key');const matches=data[type].filter(x=>x.id===+id);requireThat(matches.length===1,'Record missing or duplicate ID; no changes made');return {type,record:matches[0]};}
  function review(data,key,input,expected){
    const {type,record}=getRecord(data,key),s=snapshot(type,record);requireThat(s===expected,'Ledger entry changed. Reload the filing review.');
    const y=yearOf(record.date), ext=extension(data), r={snapshot:s,year:y,rulesVersion:rules(y).version,trade:String(input.trade??'').trim(),note:String(input.note??''),reviewedAt:new Date().toISOString()};
    if(type==='mileage'){r.vehicle=String(input.vehicle??'').trim();r.businessMiles=input.businessMiles;}
    else{r.category=input.category;r.businessPence=input.businessPence;if(type==='expenses')r.allowablePence=input.allowablePence;}
    const next={...ext,reviews:{...ext.reviews,[key]:r}};validate(next);return {...data,[KEY]:next};
  }
  function setBasis(data,year,basis){rules(year);const ext=extension(data),next={...ext,yearSettings:{...ext.yearSettings,[year]:{basis}}};validate(next);return {...data,[KEY]:next};}
  function addReceipt(data,key,input,expected,id){const {type,record}=getRecord(data,key);requireThat(type==='expenses'&&snapshot(type,record)===expected,'Receipt target changed. Reload the filing review.');const ext=extension(data),r={id,recordKey:key,snapshot:expected,year:yearOf(record.date),date:input.date,supplier:String(input.supplier??'').trim(),reference:String(input.reference??'').trim(),note:String(input.note??''),totalPence:input.totalPence,attachment:input.attachment??null,createdAt:new Date().toISOString()};const next={...ext,receipts:[...ext.receipts,r]};validate(next);return {...data,[KEY]:next};}
  function reattachReceipt(data,id,key,expected){const {type,record}=getRecord(data,key);requireThat(type==='expenses'&&snapshot(type,record)===expected,'Receipt target changed');const ext=extension(data),r=ext.receipts.find(x=>x.id===id);requireThat(r,'Receipt not found');const next={...ext,receipts:ext.receipts.map(x=>x.id===id?{...x,recordKey:key,snapshot:expected,year:yearOf(record.date),linkHistory:[...(Array.isArray(x.linkHistory)?x.linkHistory:[]),{recordKey:x.recordKey,snapshot:x.snapshot,year:x.year}]}:x)};validate(next);return {...data,[KEY]:next};}
  function removeReceipt(data,id){const ext=extension(data);requireThat(ext.receipts.some(x=>x.id===id),'Receipt not found');return {...data,[KEY]:{...ext,receipts:ext.receipts.filter(x=>x.id!==id)}};}
  function classify(data,year,asOf=today()){
    const r=rules(year),ext=extension(data);requireThat(dateOK(asOf),'Invalid report date');
    const cutoff=r.end<asOf?r.end:asOf,rows=[],future=[],issues=[],keys=new Map();
    for(const type of TYPES){requireThat(Array.isArray(data[type]),'Missing ledger');for(const x of data[type]){const key=recordKey(type,x.id);keys.set(key,(keys.get(key)||0)+1);}}
    for(const type of TYPES)for(const x of data[type]){
      if(yearOf(x.date)!==year)continue;
      const key=recordKey(type,x.id),s=snapshot(type,x),stored=ext.reviews[key];
      const row={type,key,snapshot:s,date:x.date,original:x,review:null,status:'Unreviewed',suggested:type==='expenses'?(own(hints,x.category)?hints[x.category]:'other'):type==='income'?'turnover':null,recordedPence:null};
      if(type!=='mileage')try{row.recordedPence=pennies(x.amount);}catch(e){row.status='Invalid amount';}
      if(type==='mileage'&&(!Number.isFinite(x.miles)||x.miles<0))row.status='Invalid miles';
      if(keys.get(key)!==1)row.status='Duplicate ID';
      else if(row.status==='Unreviewed'&&stored){if(stored.snapshot===s&&stored.year===year){row.review=stored;row.status='Reviewed';}else row.status='Changed since review';}
      if(x.date>cutoff){future.push(row);continue;}rows.push(row);
    }
    rows.sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type)||a.key.localeCompare(b.key));
    const receipts=ext.receipts.filter(x=>x.year===year).map(x=>{const match=rows.find(row=>row.key===x.recordKey&&row.snapshot===x.snapshot&&row.status!=='Duplicate ID');return {...x,status:match?'Linked':future.some(row=>row.key===x.recordKey&&row.snapshot===x.snapshot&&row.status!=='Duplicate ID')?'Future-dated':'Missing or changed expense'};});
    const orphanReviews=Object.entries(ext.reviews).filter(([k,v])=>v.year===year&&![...rows,...future].some(row=>row.key===k&&row.snapshot===v.snapshot));
    const missing=rows.filter(x=>x.status!=='Reviewed');if(missing.length)issues.push(`${missing.length} ledger record(s) require review; excluded from reviewed category totals.`);
    if(future.length)issues.push(`${future.length} future-dated ledger record(s) excluded from totals and retained in export.`);
    const missingEvidence=rows.filter(x=>x.type==='expenses'&&x.review?.businessPence>0&&!receipts.some(e=>e.recordKey===x.key&&e.status==='Linked'));
    if(missingEvidence.length)issues.push(`${missingEvidence.length} business expense(s) without a linked receipt record. Check other evidence.`);
    if(receipts.some(x=>x.status!=='Linked'))issues.push('Some receipts refer to changed, removed or future-dated expenses. Resolve links; evidence is retained.');
    if(orphanReviews.length)issues.push('Stale or orphaned filing reviews retained in accountant data.');
    const basis=ext.yearSettings[year]?.basis??null;
    if(!basis)issues.push('Confirm accounting basis before using the figures.');
    if(basis==='traditional')issues.push('Traditional accounts need accrual, stock and year-end adjustments outside this ledger.');
    if(asOf<r.end)issues.push('Tax year still open; this is a year-to-date draft.');
    if(rows.length===0)issues.push('No ledger records in this reporting period; verify completeness.');
    const trades=[...new Set(rows.filter(x=>x.review&&(x.type==='mileage'?x.review.businessMiles>0:x.review.category!=='private')).map(x=>x.review.trade))].sort();
    const recordedTotals={income:0,expenses:0,miles:0};for(const row of rows){if(row.type==='mileage'){if(Number.isFinite(row.original.miles)&&row.original.miles>=0)recordedTotals.miles+=row.original.miles;}else if(row.recordedPence!=null)recordedTotals[row.type]=add(recordedTotals[row.type],row.recordedPence);}
    return {year,rules:r,asOf,cutoff,basis,rows,future,receipts,orphanReviews,issues,trades,recordedTotals};
  }
  function summarise(report){
    const result=[];const ps=periods(report.year).filter(p=>p.id==='annual'||report.rules.mtd);
    for(const p of ps)for(const trade of report.trades){
      const end=p.end<report.cutoff?p.end:report.cutoff;
      const income={turnover:0,otherIncome:0},business={},allowable={};let incomeTotal=0,businessTotal=0,allowableTotal=0,excludedCapital=0,recordedBusinessMiles=0;
      for(const row of report.rows){const x=row.review;if(!x||x.trade!==trade||row.date>end)continue;
        if(row.type==='income'&&x.category!=='private'){income[x.category]=add(income[x.category],x.businessPence);incomeTotal=add(incomeTotal,x.businessPence);}
        if(row.type==='expenses'&&x.category!=='private'){
          if(x.category==='capital'){excludedCapital=add(excludedCapital,x.businessPence);continue;}
          business[x.category]=add(business[x.category]??0,x.businessPence);allowable[x.category]=add(allowable[x.category]??0,x.allowablePence);businessTotal=add(businessTotal,x.businessPence);allowableTotal=add(allowableTotal,x.allowablePence);
        }
        if(row.type==='mileage')recordedBusinessMiles+=x.businessMiles;
      }
      result.push({...p,trade,cutoff:end,periodComplete:report.asOf>=p.end,income,business,allowable,incomeTotal,businessTotal,allowableTotal,excludedCapital,recordedBusinessMiles,ordinaryProfit:add(incomeTotal,-allowableTotal)});
    }return result;
  }
  function buildReport(data,year,asOf=today(),estimateFn=null){
    const report=classify(data,year,asOf);report.summaries=summarise(report);
    report.paye=Array.isArray(data.paye)?data.paye.filter(p=>Number(p.taxYear)===year):[];
    if(!Array.isArray(data.paye)&&data.paye)report.issues.push('Legacy PAYE record has no confirmed year; see original backup.');
    if(report.paye.length>1)report.issues.push('Multiple PAYE records for the selected year; reconcile before filing.');
    if(report.paye.some(p=>['grossIncome','taxPaid','niPaid'].some(k=>p[k]==null)))report.issues.push('PAYE record has missing fields. Confirm against P60/P45; blanks are not verified zeros.');
    if(!report.paye.length)report.issues.push('No year-specific PAYE entry; verify employment income and tax with P60/P45, including a genuine zero where applicable.');
    report.estimate=null;
    if(estimateFn)try{const x=estimateFn(data,year);report.estimate={profit:x.profit,result:x.result,options:x.options,warnings:x.warnings};if(!x.result||!x.result.complete)report.issues.push('Tax estimate missing or provisional. Review calculation settings in Reports.');if(x.warnings?.length)report.issues.push(...x.warnings);if(report.trades.length!==1||report.rows.some(r=>r.type==='income'&&r.review&&(r.review.category!=='turnover'||r.review.businessPence!==r.recordedPence)))report.issues.push('Existing tax estimator aggregates raw income across trades; do not use it as a filing figure where these classifications differ.');if(x.options?.method!=='actual')report.issues.push('Ordinary expense totals do not apply mileage/trading allowance; reconcile the selected deduction method separately.');if(x.options?.method==='actual'&&report.summaries.filter(p=>p.id==='annual').reduce((a,s)=>a+s.allowableTotal,0)!==Math.round(x.options.allowableExpenses*100))report.issues.push('Reviewed allowable expense total differs from confirmed tax estimate settings. Reconcile before filing.');}catch(e){report.issues.push('Tax estimate unavailable: '+e.message);}
    if(report.rows.some(x=>x.review?.category==='capital'))report.issues.push('Capital items excluded from ordinary expense totals. Review cash-basis treatment or capital allowances separately.');
    if(report.rows.some(x=>x.type==='mileage'&&x.review?.businessMiles>0))report.issues.push('Mileage logged separately; no automatic mileage deduction added to category totals. Check vehicle eligibility and avoid double claims.');
    report.status='DRAFT — review and transfer to compatible filing software';return report;
  }
  // Prevent spreadsheet formula injection; all untrusted strings are escaped and quoted.
  function csvCell(v){if(v==null)return '';if(typeof v==='number'){requireThat(Number.isFinite(v),'Invalid CSV number');return String(v);}let s=String(v);if(/^[\s\u0000-\u001f\u007f\u200b\ufeff]*[=+\-@]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  const csv=rows=>'\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
  const num=p=>p==null?null:p/100;
  function ledgerCSV(report){return csv([['Tax year','Ledger type','Record ID','Date','Description','Original category','Recorded GBP','Filing status','Trade','Filing category','Business GBP','Ordinary allowable GBP','Non-business GBP','Review note'],...[...report.rows,...report.future].map(r=>[yearLabel(report.year),r.type,r.original.id,r.date,r.original.description??'',r.original.category??'',num(r.recordedPence),report.future.includes(r)?'Future dated — excluded':r.status,r.review?.trade,r.review?.category,num(r.review?.businessPence),num(r.review?.allowablePence),r.review&&r.recordedPence!=null?num(r.recordedPence-r.review.businessPence):null,r.review?.note])]);}
  function categoryCSV(report){const rows=[['Tax year','Trade','Period','From','Period end','Data through','Deadline','Period closed','Type','Category','Business GBP','Ordinary allowable GBP']];for(const p of report.summaries){const base=[yearLabel(report.year),p.trade,p.label,p.start,p.end,p.cutoff,p.deadline,p.periodComplete?'Yes':'No'];for(const [k,v] of Object.entries(p.income))rows.push([...base,'Income',incomeCategories[k],num(v),null]);for(const [k,v] of Object.entries(p.business))rows.push([...base,'Expense',categories[k],num(v),num(p.allowable[k])]);rows.push([...base,'Total','Income',num(p.incomeTotal),null],[...base,'Total','Ordinary expenses',num(p.businessTotal),num(p.allowableTotal)],[...base,'Separate review','Capital items (not included)',num(p.excludedCapital),null],[...base,'Draft','Income less ordinary allowable costs',num(p.ordinaryProfit),null]);}return csv(rows);}
  function mileageCSV(report){return csv([['Tax year','Record ID','Date','Recorded miles','Odometer start','Odometer end','Fuel','MPG','Status','Trade','Vehicle','Business miles','Journey purpose / route'],...[...report.rows,...report.future].filter(r=>r.type==='mileage').map(r=>[yearLabel(report.year),r.original.id,r.date,r.original.miles,r.original.start,r.original.end,r.original.fuel,r.original.mpg,report.future.includes(r)?'Future dated — excluded':r.status,r.review?.trade,r.review?.vehicle,r.review?.businessMiles,r.review?.note])]);}
  const filenameFor=r=>r.attachment?`receipts/${r.id}.${MIME[r.attachment.mime]}`:'';
  function receiptCSV(report){return csv([['Tax year','Receipt ID','Linked ledger ID','Receipt date','Supplier','Total GBP','Reference','Notes','Link status','Original filename','Pack file'],...report.receipts.map(r=>[yearLabel(r.year),r.id,r.recordKey,r.date,r.supplier,num(r.totalPence),r.reference,r.note,r.status,r.attachment?.name,filenameFor(r)])]);}
  function payeCSV(report){return csv([['Tax year','Gross employment income GBP','PAYE tax paid GBP','Employee NI paid GBP'],...report.paye.map(r=>[yearLabel(report.year),r.grossIncome??null,r.taxPaid??null,r.niPaid??null])]);}
  function htmlEscape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function reportHTML(r){const e=htmlEscape;const lines=r.summaries.map(p=>`<tr><td>${e(p.trade)}</td><td>${e(p.label)}${p.periodComplete?'':' (open)'}</td><td>${e(p.cutoff)}</td><td>${e(format(p.incomeTotal))}</td><td>${e(format(p.businessTotal))}</td><td>${e(format(p.allowableTotal))}</td><td>${e(format(p.ordinaryProfit))}</td></tr>`).join('');
    const annual=r.summaries.filter(p=>p.id==='annual').map(p=>`<h3>${e(p.trade)}</h3><table><thead><tr><th>Category</th><th>Business total</th><th>Ordinary allowable</th></tr></thead><tbody>${Object.entries(p.income).map(([k,v])=>`<tr><td>${e(incomeCategories[k])}</td><td>${e(format(v))}</td><td>—</td></tr>`).join('')}${Object.entries(p.business).map(([k,v])=>`<tr><td>${e(categories[k])}</td><td>${e(format(v))}</td><td>${e(format(p.allowable[k]))}</td></tr>`).join('')}<tr><td>Capital (separate review)</td><td>${e(format(p.excludedCapital))}</td><td>—</td></tr></tbody></table>`).join('');
    const est=r.estimate?.result;return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Filing preparation ${e(yearLabel(r.year))}</title><style>body{font:14px/1.55 system-ui,sans-serif;max-width:1050px;margin:32px auto;padding:0 20px;color:#152331}h1{margin-bottom:0}h2{margin-top:28px;border-bottom:1px solid #a3b0b9}table{border-collapse:collapse;width:100%;margin:10px 0 20px}td,th{padding:8px;border-bottom:1px solid #ccd4da;text-align:left;vertical-align:top}th{background:#edf1f4}td:nth-child(n+4){text-align:right}small{color:#4d5e69}li{margin-bottom:4px}@media print{body{margin:0;padding:0;font-size:10pt}tr{break-inside:avoid}h2,h3{break-after:avoid}}</style></head><body><h1>Self-employment filing preparation</h1><p><strong>${e(r.status)}</strong></p><p>Tax year ${e(yearLabel(r.year))} · ${e(r.rules.start)} to ${e(r.rules.end)} · data through ${e(r.cutoff)} · basis: ${e(r.basis??'Unconfirmed')}<br>Prepared ${e(r.asOf)}. Normal online deadline ${e(r.rules.deadline)}. Keep records until at least ${e(r.rules.keepUntil)} (exceptions apply).</p><h2>Review checklist</h2><ul>${r.issues.map(x=>`<li>${e(x)}</li>`).join('')||'<li>No ledger warnings detected; still verify completeness and tax adjustments.</li>'}<li>Not an HMRC return, tax computation or API submission. Review capital allowances, losses, reliefs, other income, VAT and accounting adjustments.</li></ul><h2>Annual and cumulative quarterly summaries</h2><p>Recorded ledger totals before review: income ${e(format(r.recordedTotals.income))}, expenses ${e(format(r.recordedTotals.expenses))}, ${e(r.recordedTotals.miles)} miles. </p><p>Reviewed records only; business expenses before tax adjustments and ordinary allowable expenses shown separately. Quarterly rows are cumulative, not additive. Mileage and trading allowances are not included here.</p><table><thead><tr><th>Trade</th><th>Period</th><th>Through</th><th>Income</th><th>Business costs</th><th>Ordinary allowable</th><th>Draft ordinary profit</th></tr></thead><tbody>${lines||'<tr><td colspan="7">No reviewed trades</td></tr>'}</tbody></table><h2>Annual category detail</h2>${annual||'<p>No reviewed categories.</p>'}<h2>PAYE (separate from business turnover)</h2><table><tr><th>Gross pay</th><th>Tax paid</th><th>Employee NI</th></tr>${r.paye.map(p=>`<tr><td>${e(p.grossIncome==null?'Not recorded':format(Math.round(p.grossIncome*100)))}</td><td>${e(p.taxPaid==null?'Not recorded':format(Math.round(p.taxPaid*100)))}</td><td>${e(p.niPaid==null?'Not recorded':format(Math.round(p.niPaid*100)))}</td></tr>`).join('')||'<tr><td colspan="3">No confirmed record</td></tr>'}</table><h2>Existing tax estimate (not reconciled to filing reviews)</h2>${est?`<p>Net income tax: ${e(format(Math.round(est.incomeTax*100)))}; Class 2: ${e(format(Math.round(est.niClass2*100)))}; Class 4: ${e(format(Math.round(est.niClass4*100)))}; estimated liability: ${e(format(Math.round(est.total*100)))}. ${est.complete?'Engine inputs complete within supported scope.':'Provisional.'}</p>`:'<p>Not available.</p>'}<p>${r.rows.length} in-period ledger records; ${r.future.length} future records excluded; ${r.receipts.length} receipt records. See accountant pack for transaction-level data and evidence.</p><small>Generated locally. Confidential financial data. Save as PDF using your browser’s print command if needed.</small></body></html>`;}
  function packet(report){return {format:'sole-trader-accountant-v1',...report,rules:{...report.rules},receipts:report.receipts.map(r=>{const {attachment,...rest}=r;return {...rest,attachment:attachment?{name:attachment.name,mime:attachment.mime,file:filenameFor(r)}:null};})};}
  // Small uncompressed ZIP (UTF-8 names; CRC32, no dependency or executable attachments).
  function zip(entries){const enc=new TextEncoder(),chunks=[],central=[];let offset=0;const crc32=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};const block=(n)=>{const b=new Uint8Array(n),v=new DataView(b.buffer);return {b,w:(o,x)=>v.setUint16(o,x,true),d:(o,x)=>v.setUint32(o,x,true)};};let centralSize=0;const names=new Set();for(const [name,value] of entries){requireThat(!names.has(name)&&/^[a-zA-Z0-9._/-]+$/.test(name)&&!name.startsWith('/')&&!name.split('/').includes('..'),'Invalid archive filename');names.add(name);const n=enc.encode(name),b=typeof value==='string'?enc.encode(value):value,c=crc32(b),l=block(30),h=block(46);l.d(0,0x04034b50);l.w(4,20);l.w(6,0x800);l.w(12,33);l.d(14,c);l.d(18,b.length);l.d(22,b.length);l.w(26,n.length);h.d(0,0x02014b50);h.w(4,20);h.w(6,20);h.w(8,0x800);h.w(14,33);h.d(16,c);h.d(20,b.length);h.d(24,b.length);h.w(28,n.length);h.d(42,offset);chunks.push(l.b,n,b);central.push(h.b,n);offset+=30+n.length+b.length;centralSize+=46+n.length;}requireThat(entries.length<=65535&&offset+centralSize<0xffffffff,'Archive too large');const end=block(22);end.d(0,0x06054b50);end.w(8,entries.length);end.w(10,entries.length);end.d(12,centralSize);end.d(16,offset);const out=new Uint8Array(offset+centralSize+22);let cursor=0;for(const a of [...chunks,...central,end.b]){out.set(a,cursor);cursor+=a.length;}return out;}
  function accountantZIP(r){return zip([['READ-ME.txt','CONFIDENTIAL — draft filing preparation, not a submitted tax return. Amounts in JSON ending in Pence are integer GBP pennies. CSV values are GBP; quarterly rows are cumulative. Use compatible software or an accountant; check all figures and adjustments. Original full backup is separate.\n'],['report.html',reportHTML(r)],['ledger.csv',ledgerCSV(r)],['categories.csv',categoryCSV(r)],['mileage.csv',mileageCSV(r)],['receipts.csv',receiptCSV(r)],['paye.csv',payeCSV(r)],['accountant-data.json',JSON.stringify(packet(r),null,2)],...r.receipts.filter(x=>x.attachment).map(x=>[filenameFor(x),attachmentBytes(x.attachment)])]);}
  return {YEARS,KEY,MAX_FILE,MAX_ATTACH,MIME,yearLabel,yearOf,dateOK,today,pennies,pounds,format,rules,periods,recordKey,snapshot,validate,extension,getRecord,review,setBasis,addReceipt,reattachReceipt,removeReceipt,attachmentBytes,buildReport,ledgerCSV,categoryCSV,mileageCSV,receiptCSV,payeCSV,reportHTML,accountantZIP,csv};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FilingCore;
