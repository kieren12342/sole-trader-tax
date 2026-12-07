'use strict';
// Ordinary UK resident individual; earned income only; 2023/24–2026/27.
const TaxAudit = (() => {
  const rules = Object.freeze({
    2023: Object.freeze({rate:.09, small:6725, weekly:3.45, mileage:.45, scot:[2162,13118,31092,125140], scotRates:[.19,.20,.21,.42,.47]}),
    2024: Object.freeze({rate:.06, small:6725, weekly:3.45, mileage:.45, scot:[2306,13991,31092,62430,125140], scotRates:[.19,.20,.21,.42,.45,.48]}),
    2025: Object.freeze({rate:.06, small:6845, weekly:3.50, mileage:.45, scot:[2827,14921,31092,62430,125140], scotRates:[.19,.20,.21,.42,.45,.48]}),
    2026: Object.freeze({rate:.06, small:7105, weekly:3.65, mileage:.55, scot:[3967,16956,31092,62430,125140], scotRates:[.19,.20,.21,.42,.45,.48]})
  });
  const money=n=>Math.sign(n)*Math.round((Math.abs(n)+1e-9)*100)/100;
  const positive=(n,name)=>{if(typeof n!=='number'||!Number.isFinite(n)||n<0)throw new RangeError('Invalid '+name);return n;};
  function taxRules(year){if(!Number.isInteger(year)||!Object.hasOwn(rules,year))throw new RangeError('Unsupported tax year');return rules[year];}
  function taxYearOf(date){
    const s=typeof date==='string'?date.slice(0,10):`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new RangeError('Invalid date');
    return Number(s.slice(0,4))-(s.slice(5)<'04-06'?1:0);
  }
  function mileageAllowance(miles,year){positive(miles,'business miles');return money(Math.min(miles,10000)*taxRules(year).mileage+Math.max(0,miles-10000)*.25);}
  function businessProfit({year,turnover,method,allowableExpenses,businessMiles,nonVehicleExpenses,eligible=false}){
    taxRules(year);positive(turnover,'turnover');
    if(eligible!==true)throw new RangeError('Confirm the deduction method and eligibility');
    let deductions;
    switch(method){
      case 'actual': deductions=positive(allowableExpenses,'allowable expenses');break;
      case 'mileage': deductions=mileageAllowance(businessMiles,year)+positive(nonVehicleExpenses,'non-vehicle expenses');break;
      case 'trading': deductions=Math.min(turnover,1000);break;
      default:throw new RangeError('Select a deduction method');
    }
    return {deductions:money(deductions),profit:money(turnover-deductions)};
  }
  function incomeTax(taxable,year,region){
    const r=taxRules(year);positive(taxable,'taxable income');
    if(!['rest','scotland'].includes(region))throw new RangeError('Confirm taxpayer region');
    const bands=region==='scotland'?r.scot:[37700,125140];
    const rates=region==='scotland'?r.scotRates:[.2,.4,.45];
    let sum=0,prev=0;
    bands.forEach((end,i)=>{sum+=Math.max(0,Math.min(taxable,end)-prev)*rates[i];prev=end;});
    return money(sum+Math.max(0,taxable-prev)*rates.at(-1));
  }
  // Regulation 100: annual maximum on Class 4. Main-rate Class 1 only, not total NI.
  // The 2024 Act substitutes 6% and 100/6, and Class 2 is removed from the maximum.
  function class4NI({year,profit,class1Main,class2Paid=0,exempt=false}){
    const r=taxRules(year);
    if(!Number.isFinite(profit))throw new RangeError('Invalid profit');
    const band=Math.min(Math.max(0,profit-12570),37700),upper=Math.max(0,profit-50270);
    if(exempt)return 0;
    if(class1Main===undefined)return money(band*r.rate+upper*.02);
    positive(class1Main,'main-rate Class 1');positive(class2Paid,'Class 2 paid');
    const ceiling=Math.max(0,37700*r.rate+(year===2023?53*r.weekly-class2Paid:0)-class1Main);
    const mainProfit=Math.min(band,ceiling/r.rate);
    return money(mainProfit*r.rate+(band-mainProfit+upper)*.02);
  }
  function paymentsOnAccount({year,totalIncomeTax,niClass4,taxPaid=0,niClass2=0,previousPayments=0}){
    taxRules(year);[totalIncomeTax,niClass4,taxPaid,niClass2,previousPayments].forEach(n=>positive(n,'tax payment'));
    const relevant=money(totalIncomeTax+niClass4-taxPaid);
    const gross=money(totalIncomeTax+niClass4);
    // HMRC public guidance and SAM1010: more than 80%, not equal; Class 2 excluded.
    const required=relevant>=1000&&!(gross>0&&taxPaid*5>gross*4);
    const first=required?Math.floor(Math.round(relevant*100)/2)/100:0;
    const second=required?money(relevant-first):0;
    const balance=money(relevant+niClass2-previousPayments);
    return {required,first,second,balance,januaryNet:money(balance+first),januaryDate:`${year+2}-01-31`,julyDate:`${year+2}-07-31`};
  }
  function calculateTax({year,profit,grossIncome=0,taxPaid=0,niPaid=0,region='rest',weeks,voluntaryClass2=false,class1Main,otherEarnedIncome=0,otherTaxPaid=0,class2Exempt=false,class4Exempt=false,previousPayments=0,ceased=false}){
    const r=taxRules(year);if(!Number.isFinite(profit))throw new RangeError('Invalid profit');
    if(!['rest','scotland'].includes(region))throw new RangeError('Confirm taxpayer region');
    [grossIncome,taxPaid,niPaid,otherEarnedIncome,otherTaxPaid,previousPayments].forEach(n=>positive(n,'income or payment'));
    if(weeks!==undefined&&(!Number.isInteger(weeks)||weeks<1||weeks>53))throw new RangeError('Invalid contribution weeks');
    if(class1Main!==undefined){positive(class1Main,'main-rate Class 1');if(class1Main>niPaid)throw new RangeError('Main-rate Class 1 exceeds total employee NI');}
    const warnings=[];
    const combinedIncome=Math.max(0,profit)+grossIncome+otherEarnedIncome;
    const personalAllowance=Math.max(0,12570-Math.max(0,combinedIncome-100000)/2);
    const taxable=Math.max(0,combinedIncome-personalAllowance);
    const totalIncomeTax=incomeTax(taxable,year,region);
    const class2Required=!class2Exempt&&year===2023&&profit>12570;
    const class2Voluntary=!class2Exempt&&profit<r.small&&voluntaryClass2;
    const class2NeedsWeeks=(class2Required||class2Voluntary)&&weeks===undefined;
    const niClass2=(class2Required||class2Voluntary)&&weeks!==undefined?money(weeks*r.weekly):0;
    const fullClass4=class4NI({year,profit,exempt:class4Exempt});
    const mixedUnresolved=fullClass4>0&&(grossIncome>0||niPaid>0)&&(class1Main===undefined||class2NeedsWeeks);
    const niClass4=class4NI({year,profit,class1Main:mixedUnresolved?undefined:class1Main,class2Paid:niClass2,exempt:class4Exempt});
    if(mixedUnresolved)warnings.push('Class 4 before Regulation 100 adjustment: enter verified main-rate employee Class 1 NICs and any required Class 2 weeks.');
    if(class2NeedsWeeks)warnings.push('Class 2 contribution weeks missing; provisional total excludes unresolved Class 2.');
    if(profit<0)warnings.push('Trading loss relief not claimed automatically; specialist review required.');
    if(ceased)warnings.push('Trade ceased: HMRC may not require further returns or instalments; check your account or claim a reduction. Standard estimate shown.');
    const credit=taxPaid+otherTaxPaid,netTax=money(totalIncomeTax-credit);
    const complete=!mixedUnresolved&&!class2NeedsWeeks&&profit>=0;
    const poa=complete?paymentsOnAccount({year,totalIncomeTax,niClass4,taxPaid:credit,niClass2,previousPayments,ceased}):null;
    return {combinedIncome,personalAllowance,taxable,totalIncomeTax,incomeTax:netTax,niClass2,niClass4,total:money(netTax+niClass2+niClass4),warnings,complete,class2Required,class2Voluntary,class2NeedsWeeks,mixedUnresolved,class2TreatedAsPaid:!class2Exempt&&profit>=r.small&&!class2Required,poa};
  }
  return {taxRules,taxYearOf,mileageAllowance,businessProfit,incomeTax,class4NI,paymentsOnAccount,calculateTax};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TaxAudit;
