"""Browser DOM integration against the patched HTML and scripts, without network or a real origin.
Run: python tests/browser-integration.py. Requires Playwright + installed Chromium.
Storage is a deliberately instrumented in-memory substitute for browser localStorage.
The service worker is tested separately in Node; this is not a hosted deployment test.
"""
from pathlib import Path
import datetime, json, re, os, shutil
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'index.html').read_text()
HTML=re.sub(r'<script[^>]*src="https://[^>]*></script>','',HTML)
HTML=re.sub(r'<link[^>]*(?:rel="manifest"|rel="stylesheet")[^>]*>','',HTML)
HTML=re.sub(r'<script>\s*// Register service worker.*?</script>','',HTML,flags=re.S)
HTML=HTML.replace('</head>','<style>.tab-content{display:none}.tab-content.active{display:block}</style></head>')
for name in ['tax-engine.js','tax-ui.js','filing-core.js','filing-ui.js','app.js']:
 HTML=HTML.replace(f'<script src="{name}"></script>','<script>'+ (ROOT/name).read_text().replace('</script>','<\\/script>')+'</script>')
SEED={
 'income':[{'id':1,'date':'2026-04-05','amount':30000,'description':'Prior year'}, {'id':2,'date':'2026-04-06','amount':30000,'description':'Current year'}, {'id':3,'date':'2027-04-05','amount':99999,'description':'Future record'}, {'id':4,'date':'2024-01-01','amount':30000,'description':'2023/24'}],
 'expenses':[{'id':1,'date':'2026-04-06','amount':1000,'category':'fuel','description':'fuel'}, {'id':2,'date':'2026-05-06','amount':700,'category':'insurance','description':'insurance'}, {'id':3,'date':'2026-06-06','amount':500,'category':'office','description':'office'}],
 'mileage':[{'id':1,'date':'2026-04-06','start':50000,'end':61000,'miles':11000,'fuel':0,'mpg':0,'fullTank':False}],
 'paye':[{'taxYear':2026,'grossIncome':30000,'taxPaid':3486,'niPaid':1600,'extra':'preserve'}, {'taxYear':2025,'grossIncome':10000,'taxPaid':0,'niPaid':0}],
 'settings':{'personalAllowance':12570,'niRate':0.09,'vehicleCostPerMile':0.45},'unknownMetadata':{'keep':True}}
RAW=json.dumps(SEED,indent=2)
KEY='soleTraderData'

def main():
 count=0
 with sync_playwright() as p:
  exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
  browser=p.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
  context=browser.new_context(timezone_id='Europe/London',service_workers='block',accept_downloads=True)
  def open_page(raw):
   page=context.new_page();page.clock.install(time=datetime.datetime(2026,12,7,12,tzinfo=datetime.timezone.utc));page.set_default_timeout(3000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.evaluate('''raw=>{const values=new Map();if(raw!==null)values.set('soleTraderData',raw);window.__writes=0;window.__failWrite=false;Object.defineProperty(window,'localStorage',{value:{getItem(k){return values.has(k)?values.get(k):null},setItem(k,v){if(window.__failWrite)throw Error('Simulated quota exceeded');window.__writes++;values.set(k,String(v))},removeItem(k){values.delete(k)}}});}''',raw)
   page.set_content(HTML);assert page.evaluate('typeof app!=="undefined"&&!!app'),errors;assert not errors,errors
   return page,errors
  def read(page):return page.evaluate("localStorage.getItem('soleTraderData')")
  def value(page,id):return page.locator('#'+id).text_content().strip()
  def reports(page):page.locator('[data-tab="reports"]').click()
  def select(page,year):page.select_option('#taxYear',str(year))
  def fill(page,id,v):page.locator('#'+id).fill(str(v))
  def settings(page,method='actual',amount=0,region='rest',main=None,weeks=None):
   page.select_option('#ta_region',region);page.select_option('#ta_method',method)
   if method=='actual':fill(page,'ta_allowableExpenses',amount)
   if method=='mileage':fill(page,'ta_businessMiles',11000);fill(page,'ta_nonVehicleExpenses',500)
   if main is not None:fill(page,'ta_class1Main',main)
   else:fill(page,'ta_class1Main','')
   if weeks is not None:fill(page,'ta_weeks',weeks)
   page.locator('#ta_eligible').check();page.locator('#ta_save').click()
  def passed(name,page,errors):
   nonlocal count
   assert not errors,(name,errors);count+=1;print(f'PASS {count}: {name}',flush=True);page.close()
  page,errors=open_page(RAW)
  assert read(page)==RAW and page.evaluate('window.__writes')==0
  assert value(page,'taxDue')=='Review settings';assert page.locator('#taxYear').input_value()=='2026';reports(page)
  assert value(page,'taxGrossIncome')=='£30,000.00';assert value(page,'annualExpenses')=='£2,200.00';assert value(page,'annualMiles')=='11000'
  assert read(page)==RAW
  passed('Old rates and all records load byte-for-byte, no automatic storage writes, correct year boundary and future cutoff',page,errors)
  page,errors=open_page(RAW);reports(page);settings(page,main=1300)
  assert value(page,'niClass4')=='£989.93',value(page,'niClass4');assert value(page,'totalTaxDue')=='£8,935.93';assert value(page,'taxDue')=='£8,935.93'
  saved=json.loads(read(page));assert all(saved[k]==SEED[k] for k in SEED);assert saved['taxAuditOptions']['2026']['class1Main']==1300
  before=read(page);select(page,2025);assert value(page,'taxGrossIncome')=='£30,000.00';assert value(page,'totalTaxDue')=='Review settings';select(page,2026);assert value(page,'totalTaxDue')=='£8,935.93';assert read(page)==before
  passed('Mixed PAYE, dashboard/report agreement, year switching and preserved unknown fields',page,errors)
  page,errors=open_page(before);reports(page);assert value(page,'totalTaxDue')=='£8,935.93';assert read(page)==before and page.evaluate('window.__writes')==0
  # Switch to mileage. The selected deduction is £5,750 + £500, never fuel/insurance again.
  settings(page,method='mileage',main=1300);assert value(page,'taxExpenses')=='£6,250.00';assert value(page,'taxableProfit')=='£23,750.00';assert value(page,'mileageAllowance')=='£5,750.00';assert value(page,'totalTaxDue')=='£6,116.80',value(page,'totalTaxDue')
  saved2=read(page);fill(page,'ta_businessMiles',12000);page.locator('#ta_save').click();assert 'exceed' in value(page,'ta_feedback');assert read(page)==saved2
  passed('Reopen saved settings; mileage rate and duplicate-cost protection; invalid miles rejected',page,errors)
  page,errors=open_page(RAW);reports(page);settings(page,main=None);assert value(page,'niClass4').startswith('Up to ');assert value(page,'totalTaxDue').startswith('Provisional');assert value(page,'ta_poaFirst')=='—'
  select(page,2023);settings(page,weeks=52);assert value(page,'niClass2')=='£179.40';assert value(page,'niClass4')=='£1,568.70';assert value(page,'totalTaxDue')=='£5,234.10';select(page,2024);settings(page);assert value(page,'totalTaxDue')=='£0.00'
  passed('Unknown main-rate PAYE NI stays provisional; compulsory historic Class 2 and year-specific tax',page,errors)
  page,errors=open_page(RAW);reports(page);select(page,2025);settings(page,region='scotland',method='trading',main=0);assert value(page,'taxExpenses')=='£1,000.00';assert value(page,'taxableProfit')=='£29,000.00';assert value(page,'personalAllowance')=='£12,570.00';assert value(page,'totalTaxDue')!='Review settings';
  passed('Scottish and trading allowance choices work in real Reports screen',page,errors)
  page,errors=open_page(before);reports(page)
  page.select_option('#payeTaxYear','2026');fill(page,'payeGrossIncome',31000);fill(page,'payeTaxPaid',3686);fill(page,'payeNIPaid',1650);page.locator('#savePAYE').click()
  assert value(page,'totalTaxDue')=='Review settings';assert 'PAYE totals changed' in value(page,'ta_status');saved=json.loads(read(page));assert saved['paye'][0]['taxYear']==2025;assert saved['paye'][1]['extra']=='preserve'
  settings(page,main=1350);assert not value(page,'totalTaxDue').startswith('Provisional')
  page.locator('[data-tab="dailylog"]').count() # existing navigation checked by DOM below
  # Add expense via original UI and ensure review invalidates deductions without rewriting records.
  daily=page.locator('[data-tab="daily"]')
  if daily.count()==0:daily=page.locator('[data-tab="daily-log"]')
  if daily.count()==0:daily=page.locator('[data-tab="dailylog"]')
  assert daily.count()==1,[x for x in page.locator('.tab-btn').all_text_contents()];daily.click();fill(page,'dailyExpenseAmount',50);fill(page,'dailyExpenseDesc','New cost');page.select_option('#dailyExpenseCategory','office');page.locator('#dailyExpenseForm button[type="submit"]').click();reports(page)
  assert 'Expense or mileage records changed' in value(page,'ta_status');assert value(page,'totalTaxDue')=='Review settings';assert len(json.loads(read(page))['expenses'])==4
  passed('Explicit PAYE save retains other years/fields, new expenses invalidate stale confirmation',page,errors)
  legacy=dict(SEED,paye={'grossIncome':10000,'taxPaid':500,'niPaid':0,'original':'yes'});legacyraw=json.dumps(legacy,indent=2)
  page,errors=open_page(legacyraw);reports(page);assert read(page)==legacyraw;assert 'unlabelled' in value(page,'ta_status').lower();assert page.locator('#savePAYE').is_disabled();page.select_option('#payeTaxYear','2024');page.once('dialog',lambda d:d.dismiss());page.locator('#ta_assignLegacy').click();assert read(page)==legacyraw
  page.once('dialog',lambda d:d.accept());page.locator('#ta_assignLegacy').click();saved=json.loads(read(page));assert saved['legacyPayeBackup']==legacy['paye'];assert saved['paye']==[dict(legacy['paye'],taxYear=2024)];assert saved['income']==legacy['income']
  passed('Legacy PAYE remains untouched until explicit year assignment; cancellation and preserved backup',page,errors)
  page,errors=open_page(RAW);reports(page);page.locator('#importFile').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{"expenses":[]}' });page.wait_for_timeout(100);assert read(page)==RAW;assert 'Import rejected' in value(page,'toast')
  page.once('dialog',lambda d:d.dismiss());page.locator('#importFile').set_input_files({'name':'valid.json','mimeType':'application/json','buffer':json.dumps(dict(SEED,unknownMetadata={'replacement':True})).encode()});page.wait_for_timeout(100);assert read(page)==RAW
  page.evaluate('window.__failWrite=true');settings(page,main=1300);assert 'quota' in value(page,'ta_feedback').lower();assert read(page)==RAW;assert page.evaluate('app.store.data.taxAuditOptions===undefined')
  passed('Invalid/cancelled import and failed storage write do not change existing data',page,errors)
  page,errors=open_page(RAW);reports(page);page.evaluate("localStorage.setItem('soleTraderData',JSON.stringify({...app.store.data,external:true}))");changed=read(page);settings(page,main=1300);assert 'another tab' in value(page,'ta_feedback');assert read(page)==changed
  passed('Stale tab cannot overwrite another tab’s ledger',page,errors)
  page,errors=open_page('{broken json');assert read(page)=='{broken json';assert page.evaluate('app.store.readOnly');assert 'untouched' in value(page,'ta_storageWarning');assert page.locator('#exportData').is_enabled();assert page.locator('#ta_save').is_disabled();assert page.evaluate('window.__writes')==0
  passed('Malformed saved data opens read-only without overwriting the original',page,errors)
  page,errors=open_page(None);assert read(page) is None;reports(page);settings(page);assert value(page,'totalTaxDue')=='£0.00';assert page.evaluate('window.__writes')==1
  passed('New ledger initializes without implicit writes; explicit confirmation works',page,errors)
  browser.close()
 print(f'{count} browser DOM integration groups passed.')
if __name__=='__main__':main()
