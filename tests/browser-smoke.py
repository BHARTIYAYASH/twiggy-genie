from playwright.sync_api import sync_playwright, expect
import os
from urllib.parse import urlparse
BASE = os.environ.get("TWIGGY_TEST_URL", "http://127.0.0.1:8766")
assert urlparse(BASE).hostname in {"127.0.0.1", "localhost"}, "UI test is for a disposable local service only."
CHROMIUM = os.environ.get("TWIGGY_CHROMIUM")
with sync_playwright() as p:
 for size in [(1440,900),(390,844),(320,720)]:
  b=p.chromium.launch(executable_path=CHROMIUM, args=['--disable-dev-shm-usage'] + (['--no-sandbox','--disable-gpu','--single-process'] if CHROMIUM else []))
  ctx=b.new_context(viewport={'width':size[0],'height':size[1]},device_scale_factor=1)
  page=ctx.new_page();errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE)
  expect(page.locator('#dialog')).to_be_visible()
  expect(page.locator('#profile')).to_be_visible()
  page.locator('#profile button.primary').click()
  expect(page.locator('#dialog')).not_to_be_visible()
  expect(page.locator('#suggestions .idea').first).to_be_visible()
  result=page.evaluate('''()=>({width:innerWidth,body:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>({id:e.id,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})).filter(e=>e.h<43.9||e.w<43.9)})''')
  print(size,result,flush=True)
  assert result['body']<=size[0]+1, result
  page.locator('#budget').click()
  expect(page.locator('#quickProfile')).to_be_visible()
  page.locator('#quickProfile input').fill('600')
  page.locator('#quickProfile button.primary').click()
  expect(page.locator('#dialog')).not_to_be_visible()
  expect(page.locator('#budget')).to_contain_text('600')
  page.locator('#prompt').fill('something spicy under ₹300 vegetarian')
  page.locator('#send').click()
  expect(page.locator('.safety-card').first).to_be_visible(timeout=20000)
  if page.locator('.option-card').count():page.locator('.option-card').first.click()
  expect(page.locator('.checkout-card')).to_be_visible(timeout=20000)
  expect(page.locator('.lock-time')).not_to_have_text('Unavailable')
  if size[0]<1050:
   page.locator('#bag').click()
   expect(page.locator('#panel')).to_be_visible()
   assert page.locator('#stage').evaluate('(e)=>e.inert')
   page.locator('#panel .close').click()
  page.locator('#new-chat').click()
  expect(page.locator('#welcome')).to_be_visible()
  page.locator('#prompt').fill('yes')
  page.locator('#send').click()
  expect(page.locator('#messages .safety-card')).to_be_visible(timeout=15000)
  assert page.locator('.checkout-card').count()==0
  page.locator('#orders').click()
  expect(page.locator('#panel')).to_contain_text('No orders yet')
  assert not errors,errors
  print('passed',size,flush=True)
  ctx.close()
  b.close()
