/* Integration layer: never writes storage during initialization or calculation. */
const TaxUI = (() => {
  const el=id=>document.getElementById(id);
  const set=(id,value)=>{const node=el(id);if(node)node.textContent=String(value);};
  const gbp=n=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(n);
  const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  function recordsForYear(data,year,now=new Date()) {
    TaxAudit.taxRules(year);
    const start=`${year}-04-06`,end=`${year+1}-04-05`,today=dateKey(now);
    const cutoff=end<today?end:today;
    const get=(key,field)=>{
      if(!Array.isArray(data[key]))throw Error('Missing or invalid '+key+' records. Export a backup; no records have been changed.');
      return data[key].filter(x=>{TaxAudit.taxYearOf(x.date);return x.date.slice(0,10)>=start&&x.date.slice(0,10)<=cutoff;}).map(x=>{
        if(typeof x[field]!=='number'||!Number.isFinite(x[field])||x[field]<0)throw Error('Invalid '+key+' record. Review it without deleting the backup.');
        return x;
      });
    };
    const income=get('income','amount'),expenses=get('expenses','amount'),mileage=get('mileage','miles');
    const sum=(arr,key)=>arr.reduce((s,x)=>s+x[key],0);
    // Reconfirmation if any expense or mileage record changes, including categories or descriptions.
    const snapshot=JSON.stringify([expenses.map(x=>[x.id,x.date,x.category,x.amount,x.description]),mileage.map(x=>[x.id,x.date,x.miles,x.start,x.end])]);
    return {turnover:sum(income,'amount'),recordedExpenses:sum(expenses,'amount'),recordedMiles:sum(mileage,'miles'),snapshot,cutoff};
  }
  function payeForYear(data,year){
    if(Array.isArray(data.paye)){
      const records=data.paye.filter(p=>Number(p.taxYear)===year);
      if(records.length>1)throw Error('Multiple PAYE totals for this tax year. Reconcile them before calculating.');
      const p=records[0]||{grossIncome:0,taxPaid:0,niPaid:0};
      for(const k of ['grossIncome','taxPaid','niPaid'])if(p[k]!==undefined&&(typeof p[k]!=='number'||!Number.isFinite(p[k])||p[k]<0))throw Error('Invalid PAYE amount; review the original record.');
      return p;
    }
    if(data.paye&&typeof data.paye==='object')return {grossIncome:0,taxPaid:0,niPaid:0,legacyUnassigned:true};
    return {grossIncome:0,taxPaid:0,niPaid:0};
  }
  function getOptions(data,year){return data.taxAuditOptions?.[year]||null;}
  function validateCosts(o,l){
    if(o.method==='actual'&&o.allowableExpenses>l.recordedExpenses+1e-7)throw Error('Allowable expenses exceed recorded expenses. Log missing costs first.');
    if(o.method==='mileage'&&(o.businessMiles>l.recordedMiles+1e-7||o.nonVehicleExpenses>l.recordedExpenses+1e-7))throw Error('Confirmed miles or other costs exceed recorded totals. Log missing records first.');
  }
  function estimate(data,year,now=new Date()){
    const ledger=recordsForYear(data,year,now),paye=payeForYear(data,year),options=getOptions(data,year);
    const base={ledger,paye,options,result:null,profit:null,warnings:[]};
    if(paye.legacyUnassigned)return {...base,warnings:['An unlabelled legacy PAYE record exists. Assign it to its verified tax year in the PAYE section before calculating any year.']};
    if(!options)return {...base,warnings:['Confirm tax region and allowable deductions in Reports. No automatic deduction has been made.']};
    if(options.payeSnapshot!==JSON.stringify(paye))return {...base,warnings:[...base.warnings,'PAYE totals changed; review and reconfirm your tax settings.']};
    if(options.snapshot!==ledger.snapshot)return {...base,warnings:[...base.warnings,'Expense or mileage records changed. Review and reconfirm the allowable totals in Reports.']};
    validateCosts(options,ledger);
      const business=TaxAudit.businessProfit({...options,year,turnover:ledger.turnover});
    const result=TaxAudit.calculateTax({...options,year,profit:business.profit,grossIncome:paye.grossIncome??0,taxPaid:paye.taxPaid??0,niPaid:paye.niPaid??0});
    return {...base,profit:business,result,warnings:[...base.warnings,...result.warnings]};
  }
  const controls=['region','method','allowableExpenses','businessMiles','nonVehicleExpenses','class1Main','weeks','otherEarnedIncome','otherTaxPaid','previousPayments','eligible','voluntaryClass2','class2Exempt','class4Exempt','ceased'];
  const checks=new Set(['eligible','voluntaryClass2','class2Exempt','class4Exempt','ceased']);
  const optional=new Set(['class1Main','weeks']);
  const strings=new Set(['region','method']);
  function inputOptions(){
    const values={};
    for(const k of controls){const node=el('ta_'+k);if(!node)throw Error('Missing tax setting '+k);if(!node.checkValidity())throw Error('Invalid value for '+k);if(checks.has(k))values[k]=node.checked;else if(strings.has(k))values[k]=node.value;else if(node.value===''){if(!optional.has(k)&&['otherEarnedIncome','otherTaxPaid','previousPayments'].includes(k))values[k]=0;}else values[k]=Number(node.value);}
    return values;
  }
  function loadControls(app,force=false){
    const y=app.selectedTaxYear;
    if(!force&&app._taxAuditLoadedYear===y)return;
    app._taxAuditLoadedYear=y;set('ta_feedback','');
    const opts=getOptions(app.store.data,y)||{};
    for(const k of controls){const node=el('ta_'+k);if(!node)continue;if(checks.has(k))node.checked=opts[k]===true;else node.value=opts[k]??'';}
  }
  function saveOptions(app){
    const y=app.selectedTaxYear,ledger=recordsForYear(app.store.data,y),paye=payeForYear(app.store.data,y),o=inputOptions();
    if(!['rest','scotland'].includes(o.region))throw Error('Choose taxpayer region.');
    if(paye.legacyUnassigned)throw Error('Assign the legacy PAYE record to its verified year first.');
    validateCosts(o,ledger);
    const p=TaxAudit.businessProfit({...o,year:y,turnover:ledger.turnover});
    TaxAudit.calculateTax({...o,year:y,profit:p.profit,grossIncome:paye.grossIncome??0,taxPaid:paye.taxPaid??0,niPaid:paye.niPaid??0});
    o.snapshot=ledger.snapshot;
    o.payeSnapshot=JSON.stringify(paye);
    const previous=app.store.data.taxAuditOptions;
    app.store.commit({...app.store.data,taxAuditOptions:{...previous,[y]:o}});
    app.renderTaxCalculator();app.renderDashboard();app.renderPeriodStats();app.renderMileage();
  }
  function setup(app){
    const current=app.getCurrentTaxYear();
    app.selectedTaxYear=[2023,2024,2025,2026].includes(current)?current:null;
    if(el('taxYear'))el('taxYear').value=app.selectedTaxYear??'';
    el('ta_save')?.addEventListener('click',()=>{try{saveOptions(app);set('ta_feedback','Calculation settings saved for selected year.');}catch(e){set('ta_feedback',e.message);}});
  }
  function dueText(result){return !result?'Review settings':(result.complete?'':'Provisional: ')+(result.total<0?gbp(-result.total)+' net repayment':gbp(result.total));}
  function dashboard(app){
    try{
      if(app.store.readOnly)throw Error(app.store.loadError);
      const x=estimate(app.store.data,app.getCurrentTaxYear()),r=x.result;
      set('ytdGross',gbp(x.ledger.turnover+(x.paye.grossIncome??0)));
      set('ytdNet',gbp(x.ledger.turnover+(x.paye.grossIncome??0)-x.ledger.recordedExpenses));
      set('taxDue',dueText(r));
      // The header reserve is an annual average, not a deadline-based forecast.
      set('weeklyTaxSave',r?.complete?(Math.max(0,r.total-(x.options?.previousPayments??0))/52).toFixed(2):'—');
      const percent=r?(r.personalAllowance===0?100:Math.min(100,Math.max(0,r.combinedIncome/r.personalAllowance*100))):0;
      set('allowancePercent',r?Math.round(percent)+'%':'—');if(el('allowanceProgress'))el('allowanceProgress').style.width=percent+'%';
      set('ta_dashboardWarning',x.warnings.join(' ')||'Recorded year-to-date figures, not a full-year forecast.');
    }catch(e){set('taxDue','Unavailable');set('weeklyTaxSave','—');set('ta_dashboardWarning',e.message);}
  }
  function period(app,range,totalIncome,totalExpenses){
    set('periodIncome',gbp(totalIncome));set('periodExpenses',gbp(totalExpenses));set('periodNet',gbp(totalIncome-totalExpenses));
    try{set('periodTax',app.currentPeriod==='year'?dueText(estimate(app.store.data,app.getCurrentTaxYear()).result):'See annual estimate');}catch(e){set('periodTax','Unavailable');}
  }
  function mileage(app){
    try{const y=app.getCurrentTaxYear(),x=recordsForYear(app.store.data,y),o=getOptions(app.store.data,y);
      set('yearMiles',Math.round(x.recordedMiles));
      const confirmed=o?.method==='mileage'&&o.eligible&&o.snapshot===x.snapshot;
      set('mileageAllowance',confirmed?gbp(TaxAudit.mileageAllowance(o.businessMiles,y)):'Unconfirmed');
      const fuel=app.store.data.expenses.filter(e=>e.category==='fuel'&&TaxAudit.taxYearOf(e.date)===y&&e.date.slice(0,10)<=x.cutoff).reduce((sum,e)=>sum+e.amount,0);
      set('actualFuelCost',gbp(fuel));set('bestClaim',o?.method||'Choose eligible method in Reports');set('mileageTaxSaving',confirmed?gbp(TaxAudit.mileageAllowance(o.businessMiles,y)):'—');
    }catch(e){set('mileageAllowance','Unavailable');set('bestClaim',e.message);}
  }
  function report(app){
    loadControls(app);
    const ids=['taxGrossIncome','taxExpenses','taxableProfit','personalAllowance','incomeTax','niClass2','niClass4','totalTaxDue','dailyTax','weeklyTax','monthlyTax','annualIncome','annualExpenses','annualProfit','annualMiles','ta_poaFirst','ta_poaSecond','ta_balance','ta_january'];
    ids.forEach(id=>set(id,'—'));if(el('payeBreakdown'))el('payeBreakdown').style.display='none';set('ta_status','Select a supported tax year.');set('ta_ledger','');set('expenseBreakdownNote','');
    try{
      if(app.store.readOnly)throw Error(app.store.loadError);
      if(!app.selectedTaxYear)return;
      const x=estimate(app.store.data,app.selectedTaxYear),r=x.result,p=x.profit,l=x.ledger;
      set('ta_ledger',`Recorded to ${l.cutoff}: turnover ${gbp(l.turnover)}, expenses ${gbp(l.recordedExpenses)}, odometer miles ${l.recordedMiles}. Confirm eligible amounts below.`);
      set('taxGrossIncome',gbp(l.turnover));set('annualIncome',gbp(l.turnover+(x.paye.grossIncome??0)+(x.options?.otherEarnedIncome??0)));set('annualExpenses',gbp(l.recordedExpenses));set('annualMiles',Math.round(l.recordedMiles));
      set('ta_status',[...x.warnings,'Earned income estimate only. Current year uses recorded figures, not a full-year forecast. Payments on account are estimates, not an HMRC bill.'].join(' '));
      if(!r){set('totalTaxDue','Review settings');return;}
      set('taxExpenses',gbp(p.deductions));set('expenseBreakdownNote','Confirmed tax deduction method: '+x.options.method);set('taxableProfit',gbp(p.profit));set('annualProfit',gbp(p.profit));set('personalAllowance',gbp(r.personalAllowance));
      set('incomeTax',gbp(r.incomeTax));set('niClass2',r.class2NeedsWeeks?'Unresolved':gbp(r.niClass2));set('niClass4',r.mixedUnresolved?'Up to '+gbp(r.niClass4):gbp(r.niClass4));set('totalTaxDue',dueText(r));
      if(el('payeBreakdown'))el('payeBreakdown').style.display='block';set('selfEmploymentDisplay',gbp(p.profit));set('payeIncomeDisplay',gbp(x.paye.grossIncome??0));set('ta_otherIncomeDisplay',gbp(x.options.otherEarnedIncome??0));set('combinedIncomeDisplay',gbp(r.combinedIncome));set('personalAllowanceInCalc',gbp(r.personalAllowance));set('taxableAmount',gbp(r.taxable));set('calculatedIncomeTax',gbp(r.totalIncomeTax));set('payeTaxPaidDisplay',gbp((x.paye.taxPaid??0)+(x.options.otherTaxPaid??0)));set('payeNIPaidDisplay',gbp(x.paye.niPaid??0));
      if(!r.complete)return;
      const reserve=Math.max(0,r.poa.balance),days=(Date.UTC(app.selectedTaxYear+1,3,6)-Date.UTC(app.selectedTaxYear,3,6))/86400000;
      set('dailyTax',gbp(reserve/days));set('weeklyTax',gbp(reserve/52));set('monthlyTax',gbp(reserve/12));
      set('ta_poaFirst',`${gbp(r.poa.first)} on ${r.poa.januaryDate}`);set('ta_poaSecond',`${gbp(r.poa.second)} on ${r.poa.julyDate}`);set('ta_balance',gbp(r.poa.balance));set('ta_january',gbp(r.poa.januaryNet));
    }catch(e){set('totalTaxDue','Unavailable');set('ta_status',e.message);}
  }
  return {recordsForYear,payeForYear,estimate,setup,loadControls,saveOptions,dashboard,period,mileage,report};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TaxUI;
