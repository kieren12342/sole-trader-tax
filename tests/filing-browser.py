"""Filing browser regression. Run from a patched checkout with Playwright + Chromium.
No external requests; synthetic ledger. Actual DataStore and UI on the full checkout.
"""
from pathlib import Path
import datetime, json, re, os, shutil, io, zipfile
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'index.html').read_text()
HTML=re.sub(r'<script[^>]*src="https://[^>]*></script>','',HTML)
HTML=re.sub(r'<link[^>]*(?:rel="manifest"|rel="stylesheet")[^>]*>','',HTML)
HTML=re.sub(r'<script>\s*// Register service worker.*?</script>','',HTML,flags=re.S)
HTML=HTML.replace('</head>','<style>.tab-content{display:none}.tab-content.active{display:block}#filing [hidden]{display:none!important}</style></head>')
for name in ['tax-engine.js','tax-ui.js','filing-core.js','filing-ui.js','app.js']:
 HTML=HTML.replace(f'<script src="{name}"></script>','<script>'+ (ROOT/name).read_text().replace('</script>','<\\/script>')+'</script>')
SEED={'income':[{'id':1,'date':'2026-04-05','amount':90,'description':'Previous year'},{'id':2,'date':'2026-04-06','amount':1000,'description':'Courier pay'}], 'expenses':[{'id':1,'date':'2026-04-06','amount':100,'category':'fuel','description':'Fuel'}], 'mileage':[{'id':1,'date':'2026-04-06','start':100,'end':200,'miles':100,'fuel':0,'mpg':0}], 'paye':[{'taxYear':2026,'grossIncome':10000,'taxPaid':0,'niPaid':0}], 'settings':{'personalAllowance':12570,'niRate':0.09,'vehicleCostPerMile':0.45},'unknown':{'keep':True}}
RAW=json.dumps(SEED,indent=2)
KEY='soleTraderData'

def main():
 with sync_playwright() as p:
  exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
  browser=p.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
  context=browser.new_context(timezone_id='Europe/London',service_workers='block',accept_downloads=True,viewport={'width':390,'height':844})
  def open_page(raw):
   page=context.new_page();page.clock.install(time=datetime.datetime(2026,12,8,12,tzinfo=datetime.timezone.utc));page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.evaluate('''raw=>{const values=new Map();if(raw!==null)values.set('soleTraderData',raw);window.__writes=0;window.__failWrite=false;Object.defineProperty(window,'localStorage',{value:{getItem(k){return values.has(k)?values.get(k):null},setItem(k,v){if(window.__failWrite)throw Error('Simulated quota exceeded');window.__writes++;values.set(k,String(v))},removeItem(k){values.delete(k)}}});}''',raw)
   page.set_content(HTML);assert page.evaluate('typeof app!=="undefined"&&!!app'),errors;assert not errors,errors
   page.locator('[data-tab="filing"]').click();return page,errors
  def raw(page):return page.evaluate("localStorage.getItem('soleTraderData')")
  def fill(page,id,v):page.locator('#fi_'+id).fill(str(v))
  def select(page,id,v):page.select_option('#fi_'+id,v)
  def text(page,id):return page.locator('#fi_'+id).inner_text()
  def check(page,errors,label):assert not errors,(label,errors);print('PASS:',label,flush=True)
  page,errors=open_page(RAW);assert raw(page)==RAW and page.evaluate('window.__writes')==0;assert '0 of 3' in text(page,'overview');check(page,errors,'old backup opens without writing; prior year excluded')
  select(page,'basis','cash');page.locator('#fi_saveBasis').click();assert json.loads(raw(page))['filingV1']['yearSettings']['2026']['basis']=='cash'
  select(page,'record','income:2');fill(page,'trade','Courier');select(page,'category','turnover');fill(page,'business',1000);page.locator('#fi_reviewForm button[type=submit]').click();assert 'review saved' in text(page,'message')
  select(page,'record','expenses:1');fill(page,'trade','Courier');select(page,'category','travel');fill(page,'business',80);fill(page,'allowable',80);page.locator('#fi_reviewForm button[type=submit]').click();assert 'review saved' in text(page,'message')
  select(page,'record','mileage:1');fill(page,'trade','Courier');fill(page,'vehicle','Van A');fill(page,'miles',80);fill(page,'note','Business route');page.locator('#fi_reviewForm button[type=submit]').click();assert '3 of 3' in text(page,'overview');assert '£920.00' in text(page,'overview');saved=json.loads(raw(page));assert all(saved[k]==SEED[k] for k in SEED);check(page,errors,'reviewed income/expense/mileage totals and original data preservation')
  select(page,'record','expenses:1');fill(page,'supplier','Fuel supplier');fill(page,'reference','REF-1');page.locator('#fi_file').set_input_files({'name':'sample.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4\nSynthetic receipt\n%%EOF'});page.locator('#fi_addReceipt').click();page.wait_for_function("document.getElementById('fi_message').textContent.includes('Receipt saved')");assert 'Linked' in text(page,'receipts');check(page,errors,'receipt attachment saved and linked')
  before=raw(page);page2,errors2=open_page(before);assert raw(page2)==before and page2.evaluate('window.__writes')==0;assert 'Linked' in text(page2,'receipts');check(page2,errors2,'receipt survives reload and full backup format')
  with page2.expect_download() as info:page2.locator('#fi_zip').click()
  z=zipfile.ZipFile(info.value.path());assert z.testzip() is None;assert {'report.html','ledger.csv','categories.csv','receipts.csv','mileage.csv','paye.csv','accountant-data.json'}.issubset(z.namelist());assert len([n for n in z.namelist() if n.startswith('receipts/')])==1;assert '£920.00' in z.read('report.html').decode();assert raw(page2)==before;check(page2,errors2,'browser ZIP download, contents and CRC verified; no storage write')
  select(page2,'record','expenses:1');fill(page2,'business',70);fill(page2,'allowable',70);page2.evaluate('window.__failWrite=true');page2.locator('#fi_reviewForm button[type=submit]').click();assert 'quota' in text(page2,'message').lower();assert raw(page2)==before;assert page2.evaluate("app.store.data.filingV1.reviews['expenses:1'].businessPence")==8000;page2.evaluate('window.__failWrite=false');check(page2,errors2,'quota failure preserves saved data and in-memory state')
  page2.evaluate("app.store.updateEntry('expenses',1,{amount:110})");page2.locator('[data-tab="filing"]').click();assert 'Missing or changed expense' in text(page2,'receipts');assert 'Changed since review' in page2.locator('#fi_record').inner_text();check(page2,errors2,'editing ledger invalidates review and preserves receipt')
  page2.evaluate("localStorage.setItem('soleTraderData',JSON.stringify({...app.store.data,external:true}))");external=raw(page2);page2.locator('#fi_zip').click();assert 'another tab' in text(page2,'message');assert raw(page2)==external;check(page2,errors2,'concurrent change blocks stale export')
  broken=json.dumps(dict(SEED,filingV1={'version':999}));page3,errors3=open_page(broken);assert page3.evaluate('app.store.readOnly');assert raw(page3)==broken and page3.evaluate('window.__writes')==0;check(page3,errors3,'unsupported filing extension preserves original raw JSON')
  browser.close()
if __name__=='__main__':main()
