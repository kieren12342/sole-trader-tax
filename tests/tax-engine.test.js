'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../tax-engine.js');
const calc=(profit,opts={})=>T.calculateTax({year:2026,profit,region:'rest',...opts});
const eq=(actual,expected)=>assert.equal(actual,expected);
test('Class 4 lower/upper thresholds and rates, all years',()=>{
 for(const year of [2023,2024,2025,2026]){
  eq(T.class4NI({year,profit:12570}),0);
  eq(T.class4NI({year,profit:50270}),year===2023?3393:2262);
  eq(T.class4NI({year,profit:60000}),year===2023?3587.60:2456.60);
 }
 eq(calc(30000).total,4531.80);eq(calc(20000).niClass4,445.80);eq(calc(60000).total,13888.60);
});
test('Personal allowance taper and additional-rate boundary',()=>{
 eq(calc(100000).personalAllowance,12570);eq(calc(110000).personalAllowance,7570);
 eq(calc(110000).totalIncomeTax,33432);eq(calc(125140).personalAllowance,0);
 eq(calc(125140).totalIncomeTax,42516);eq(calc(150000).totalIncomeTax,53703);
});
test('Scottish band differences by tax year, including advanced rate',()=>{
 // At £30,000: taxable £17,430; apply the official Scottish bands independently.
 const expected={2023:3507.50,2024:3497.33,2025:3482.82,2026:3451.07};
 for(const [year,v] of Object.entries(expected))eq(calc(30000,{year:Number(year),region:'scotland'}).totalIncomeTax,v);
 eq(T.incomeTax(62430,2026,'scotland'),19482.05);
 eq(T.incomeTax(62431,2026,'scotland'),19482.50);
});
test('Historical compulsory Class 2: strictly above lower profits threshold, actual weeks',()=>{
 eq(calc(12570,{year:2023,weeks:52}).niClass2,0);eq(calc(12571,{year:2023,weeks:20}).niClass2,69);
 eq(calc(30000,{year:2023,weeks:53}).niClass2,182.85);eq(calc(30000,{year:2023}).complete,false);
 for(const year of [2024,2025,2026])eq(calc(30000,{year}).niClass2,0);
});
test('Class 2 voluntary and treated-paid thresholds across all four years',()=>{
 for(const [year,small,weekly] of [[2023,6725,3.45],[2024,6725,3.45],[2025,6845,3.5],[2026,7105,3.65]]){
  const opts={year,voluntaryClass2:true,weeks:52};eq(calc(small-1,opts).niClass2,Math.round(weekly*5200)/100);
  eq(calc(small,opts).niClass2,0);eq(calc(small,opts).class2TreatedAsPaid,true);
  eq(calc(small-1,{year}).class2TreatedAsPaid,false);eq(calc(small-1,{year,voluntaryClass2:true}).complete,false);
 }
});
test('Regulation 100: no reduction, partial reduction, additional-rate-only',()=>{
 eq(T.class4NI({year:2026,profit:30000,class1Main:1000}),1045.80);
 eq(T.class4NI({year:2026,profit:30000,class1Main:1800}),656.60);
 eq(T.class4NI({year:2026,profit:60000,class1Main:1800}),1256.60);
 eq(T.class4NI({year:2026,profit:60000,class1Main:3000}),948.60);
 eq(T.class4NI({year:2023,profit:60000,class1Main:3000,class2Paid:182.85}),1254.27);
});
test('Mixed PAYE uses one allowance; Class 1 total is not a tax credit',()=>{
 let x=calc(30000,{grossIncome:30000,taxPaid:3486,niPaid:1600,class1Main:1300});
 eq(x.totalIncomeTax,11432);eq(x.niClass4,989.93);eq(x.total,8935.93);
 x=calc(30000,{grossIncome:30000,taxPaid:3486,niPaid:1600});eq(x.complete,false);eq(x.niClass4,1045.80);eq(x.poa,null);
 eq(calc(0,{grossIncome:10000,taxPaid:500,niPaid:1000}).total,-500);
 eq(calc(0,{grossIncome:10000,niPaid:1000}).total,0);
 eq(calc(30000,{grossIncome:30000,taxPaid:3486,niPaid:0}).complete,false);
});
test('Mileage uses business miles and correct year; no deduction without confirmation',()=>{
 eq(T.mileageAllowance(10000,2026),5500);eq(T.mileageAllowance(11000,2026),5750);
 for(const year of [2023,2024,2025])eq(T.mileageAllowance(11000,year),4750);
 assert.deepEqual(T.businessProfit({year:2026,turnover:30000,method:'mileage',businessMiles:11000,nonVehicleExpenses:500,eligible:true}),{deductions:6250,profit:23750});
 assert.throws(()=>T.businessProfit({year:2026,turnover:30000,method:'actual',allowableExpenses:200}));
});
test('Trading allowance is an alternative, capped at turnover',()=>{
 for(const [turnover,profit,deductions] of [[700,0,700],[2000,1000,1000]])assert.deepEqual(T.businessProfit({year:2026,turnover,method:'trading',eligible:true,allowableExpenses:50000,businessMiles:11000}),{profit,deductions});
});
test('Payments on account: HMRC example, 1000/80% boundaries, odd penny, Class 2 excluded',()=>{
 const f=(totalIncomeTax,opts={})=>T.paymentsOnAccount({year:2026,totalIncomeTax,niClass4:0,...opts});
 let r=f(3000,{previousPayments:1800});eq(r.balance,1200);eq(r.first,1500);eq(r.second,1500);eq(r.januaryNet,2700);eq(r.januaryDate,'2028-01-31');eq(r.julyDate,'2028-07-31');
 eq(f(999.99).required,false);eq(f(1000).required,true);eq(f(5000,{taxPaid:4000}).required,true);eq(f(10000,{taxPaid:8100}).required,false);
 r=f(1000.01,{niClass2:189.80});eq(r.first,500);eq(r.second,500.01);eq(r.balance,1189.81);
 eq(f(999,{niClass2:189.80}).required,false);eq(calc(30000,{ceased:true}).poa.required,true);
});
test('Date boundaries, valid leap day, invalid or unsupported inputs',()=>{
 eq(T.taxYearOf('2026-04-05'),2025);eq(T.taxYearOf('2026-04-06'),2026);eq(T.taxYearOf('2024-02-29'),2023);
 assert.throws(()=>T.taxYearOf('2026-02-30'));assert.throws(()=>calc(10000,{year:2027}));assert.throws(()=>calc(10000,{region:'other'}));
 assert.throws(()=>calc(30000,{niPaid:50,class1Main:51}));assert.throws(()=>calc(30000,{weeks:54}));assert.throws(()=>calc(30000,{weeks:0}));assert.throws(()=>calc(NaN));
});
test('Losses do not offset PAYE automatically, NI exemptions explicit',()=>{
 const x=calc(-5000,{grossIncome:30000});eq(x.totalIncomeTax,3486);eq(x.complete,false);eq(x.poa,null);
 eq(calc(30000,{class4Exempt:true}).niClass4,0);eq(calc(30000,{year:2023,class2Exempt:true}).niClass2,0);
});
