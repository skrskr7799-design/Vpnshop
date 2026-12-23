from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse,parse_qs
import json,time,math,collections
import os,sys,subprocess
root=Path(sys.argv[1]).resolve()
root.mkdir(mode=0o700,parents=True,exist_ok=True)
dist=Path('apps/admin/dist').resolve()
defs=json.loads(subprocess.check_output(["node_modules/.bin/tsx","-e",'import {registry} from "./src/modules/admin/routes/metrics.registry";console.log(JSON.stringify([...registry.values()]))'],cwd="apps/api"))
for d in defs:d.pop('expression')
now=int(time.time())
values=dict(jobs_ready=30,mail_available=15,access_due=40,adoption_due=20,campaign_pending=25,postgres_connections=39,postgres_max_connections=60,disk_used_ratio=.6,jobs_abandoned=1,mail_exhausted=2,unallocated_captures=0,public_p95=.073,admin_p95=.144,database_bytes=1879267352)
for d,x in zip([d for d in defs if d['id'].startswith('table_bytes_')],[40,30,20,10]):values[d['id']]=x*102400
config=dict(monitoring=True,smtp=True,panel=True)
calls=collections.Counter()
role='OWNER'
def handle(route):
 u=urlparse(route.request.url)
 if u.hostname!='oc.test':return route.abort()
 if not u.path.startswith('/api/'):
  file=dist/u.path[1:] if u.path.startswith('/assets/') else dist/'index.html'
  assert file.resolve().is_relative_to(dist)
  return route.fulfill(path=file)
 name=u.path.split('/')[-1]
 calls[name]+=1
 obj={}
 if name=='me':obj=dict(sessionId='session',user=dict(id='owner',username='owner',role=role),security=dict(policy='required',enrolled=True,requiresTotp=True,version=3),permissions=['ops:read','dashboard:read'])
 if name=='notifications':obj=dict(unreadCount=0,items=[],nextCursor=None)
 if name=='capabilities':obj=dict(config=config,definitions=defs,periods=[900,3600,21600,43200,86400])
 if name=="tiles":obj=dict(result={k:[1,3,2,6,8,4,7,3,5,2,6,9] for k in ["public_p95","admin_p95","jobs_ready","database_bytes"]})
 if name=='pulse':obj=dict(result={k:[1]*12+[None,0]+[1]*16 for k in ['public-api','admin-api','worker','postgres-operations']})
 if name=='snapshot':obj=dict(at=now,config=config,values=[dict(id=d['id'],value=values.get(d['id'],now if d['unit']=='epoch' else 1),status='available',lastSuccess=now,observedAt=now) for d in defs])
 if name=='history':
  metric=parse_qs(u.query).get('metric',[''])[0]
  if metric.endswith('_events'):
   obj=dict(status='available',start=now-12000,step=300,points=[None if i%11==0 else 0 if i%3==0 else i%7+1 for i in range(41)])
  else:
   obj=dict(status='available',start=now-3600,step=30,points=[None if 40<i<52 else .03+math.exp(-((i-60)/6)**2)*.1+.006*math.cos(i) for i in range(121)])
 return route.fulfill(json=obj)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'))
 a=b.new_page(viewport={'width':1360,'height':950})
 a.route('**/*',handle)
 errors=[]
 a.on('pageerror',lambda e:errors.append(str(e)[:200]))
 a.goto('https://oc.test/observability')
 a.wait_for_timeout(1300)
 print(a.locator('body').inner_text()[:350],calls,flush=True)
 a.set_default_timeout(4000)
 def shot(sel,key):
  e=a.locator('.oc '+sel).first
  e.screenshot(path=root/('new'+key+'.png'))
 for t,sel in enumerate(['.axh','.stp3','.sx','.kpi','.seg40','.scr','.ch2','.tbl','.xrt','.stt']):
  if t!=4:shot(sel,'claude'+str(t))
 shot('article:has(.ax)','claude0')
 shot('.fd','claude-feed-empty')
 a.locator('.fd').get_by_role('button',name='Платежи',exact=True).click()
 a.locator('.fd').get_by_role('button',name='Пауза',exact=True).click()
 a.locator('.fd').get_by_role('button',name='Продолжить',exact=True).click()
 a.locator('.fd').get_by_role('button',name='Все',exact=True).click()
 a.locator('.sxc').first.click()
 for i in range(3):
  shot('.sx','expand'+str(i));a.wait_for_timeout(160)
 a.keyboard.press('Escape')
 a.wait_for_timeout(600)
 assert a.evaluate('document.activeElement.classList.contains("sxc")')
 a.locator('.scr').hover()
 a.locator('.scr').focus()
 a.keyboard.press('End')
 a.wait_for_timeout(500)
 shot('.scr','scrub')
 a.get_by_text('Диапазон',exact=True).click()
 shot('.ch2','forma1')
 a.get_by_text('Всплеск',exact=True).click()
 shot('.ch2','telemetry6')
 a.get_by_text('Переход',exact=True).click()
 shot('.ch2','telemetry8')
 a.get_by_role('slider',name='Точки в линию').press('End')
 a.wait_for_timeout(350)
 shot('.ch2','morph')
 a.get_by_text('Ряд',exact=True).click()
 a.get_by_text('15 мин',exact=True).click()
 a.get_by_text('1 ч',exact=True).click()
 for tab,key in [('Обзор','overview'),('Запросы','runtime'),('Задачи','background'),('Интеграции','integrations'),('Хранилище','storage'),('Надёжность','reliability')]:
  a.locator('.oc nav').get_by_text(tab,exact=True).click()
  a.wait_for_timeout(320)
  for sel,shotname in {'background':[('article','telemetry5')],'runtime':[('article','telemetry2'),('article:has-text("Ошибки API")','telemetry1')],'storage':[('article','forma0'),('.seg40','claude4')],'reliability':[('article','telemetry0')]}.get(key,[]):shot(sel,shotname)
  if key=='runtime':
   a.get_by_role('slider',name='Сжать паузы').wait_for()
   shot('.oc-pleat','forma109-original')
   a.get_by_role('slider',name='Сжать паузы').press('End')
   shot('.oc-pleat','forma109-compressed')
  if key=='background':
   shot('.oc-braid','forma110-braided')
   a.get_by_role('slider',name='Расплести очереди').press('End')
   shot('.oc-braid','forma110-separated')
   a.get_by_role('slider',name='Поток').press('Home')
   shot('article','bud')
  if key=='storage':
   a.get_by_role('slider',name='Сегмент').press('End')
   shot('article','block')
  for w in [320,360,375,390,430,768,1024,1360,1920]:
   a.set_viewport_size(dict(width=w,height=900));a.wait_for_timeout(90)
   if w in [320,390,768] and key in ['storage','background','overview']:a.screenshot(path=root/(key+str(w)+'.png'))
   if a.evaluate('document.documentElement.scrollWidth>innerWidth'):raise AssertionError((key,w))
  a.set_viewport_size(dict(width=1360,height=950))
  a.screenshot(path=root/(key+'.png'))
  print(key,calls,flush=True)
 print('heap',a.evaluate('performance.memory.usedJSHeapSize'))
 before=calls.copy()
 a.evaluate('''Object.defineProperty(document,"hidden",{configurable:true,value:true}); document.dispatchEvent(new Event("visibilitychange"))''')
 a.wait_for_timeout(300)
 assert a.locator('.oc-grid').count()==0
 assert calls["snapshot"]==before["snapshot"]
 a.evaluate('''delete document.hidden; document.dispatchEvent(new Event("visibilitychange"))''')
 a.locator('.oc-grid').wait_for()
 before=calls.copy()
 a.context.set_offline(True)
 a.wait_for_timeout(500)
 assert a.locator('.oc-grid').count()==0
 a.context.set_offline(False)
 a.locator('.oc-grid').wait_for()
 assert calls["snapshot"]>before["snapshot"]
 before=calls.copy()
 config['monitoring']=False
 a.reload();a.get_by_text('Мониторинг отключён',exact=False).wait_for()
 print('off',calls)
 role='ADMIN'
 a.reload();a.wait_for_timeout(700)
 assert a.locator('.oc').count()==0
 print('denied',calls)
 for name in ['history','tiles','pulse','snapshot']:assert calls[name]==before[name]
 assert not errors,errors
 b.close()
