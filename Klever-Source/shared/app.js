'use strict'
const $ = id=>document.getElementById(id)
const all = selector=>Array.from(document.querySelectorAll(selector))
const esc = value=>String(value??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]))
const icon = name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]||''}</svg>`
const ic = (act,image,desc,cls='',attrs='')=>`<button type="button" class="ic ${cls}" data-act="${act}" aria-label="${esc(desc)}" title="${esc(desc)}" ${attrs}>${icon(image)}</button>`
const byIndex = (act,name,title,i)=>ic(act,name,title,'',`data-i="${i}"`)
const android=!!window.Klever
const native=android?window.Klever:window.chrome?.webview
const engines=[
 ['Google','https://www.google.com/search?q=','google'],
 ['Яндекс','https://ya.ru/search/?text=','ya'],
 ['DuckDuckGo','https://duckduckgo.com/?q=','ddg'],
 ['Bing','https://www.bing.com/search?q=','bing'],
 ['Википедия','https://ru.wikipedia.org/wiki/Special:Search?search=','wiki']
]
const defaults=[
 ['YouTube','https://www.youtube.com/'],['Яндекс','https://ya.ru/'],['ВКонтакте','https://vk.com/'],
 ['Telegram','https://web.telegram.org/'],['GitHub','https://github.com/'],['Википедия','https://ru.wikipedia.org/'],['Почта','https://mail.google.com/']
].map(([title,url])=>({title,url}))
const init={theme:0,mode:'dark',dim:12,shape:'soft',size:'normal',rail:true,vertical:false,bookbar:false,compact:false,clock:true,seconds:false,brand:true,speed:true,restore:true,history:true,strict:false,engine:0,zoom:100}
function get(key,fallback){
  try{return JSON.parse(localStorage.getItem('klever.'+key))??fallback}catch{return fallback}
}
function save(key,data){
  try{localStorage.setItem('klever.'+key,JSON.stringify(data))}catch{notify('Не удалось сохранить данные. Мало места в хранилище.')}
}
const pref={...init,...get('prefs',{})}
const links=get('links',defaults.slice()),marks=get('marks',[]),visits=get('history',[]),folders=get('folders',[])
const tabs=[], closed=[]
let seq=0, current=null, panel='', selectedFolder=0, gallery=-1, toastTimer, lastView='',lastTabs=''
function send(type,values={}){native?.postMessage(JSON.stringify({type,...values}))}
function notify(text){
  $('toast').textContent=text
  $('toast').hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').hidden=true,2400)
}
const cleanText=s=>String(s||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,320)
function webURL(s){
  if(typeof s!=='string'||s.length>16384||!/^https?:\/\//i.test(s))return ''
  try{
    const u=new URL(s)
    if(u.username||u.password||!u.hostname||u.hostname==='klever.invalid'||u.hostname==='ui.klever.invalid')return ''
    return u.href
  }catch{return ''}
}
function address(text,strict=false){
  const s=text.trim()
  if(!s)return ''
  if(/^https?:\/\//i.test(s))return webURL(s)
  if(/^(?:[^\s/:?#@]+\.[^\s/:?#@]+|localhost|\[[\da-f:]+\])(?::\d+)?(?:[/?#].*)?$/i.test(s)){
    const local=/^(?:localhost|127\.0\.0\.1|\[::1\])(?:[/:?#]|$)/i.test(s)
    return webURL((local?'http://':'https://')+s)
  }
  if(strict||/^[a-z][a-z0-9+.-]*:\/\//i.test(s)||/^(javascript|file|data|blob|intent|mailto|about):/i.test(s))return ''
  return webURL(engines[pref.engine][1]+encodeURIComponent(s))
}
function host(url){try{return new URL(url).hostname.replace(/^www\./,'')}catch{return ''}}
function mark(key){
  const svg=(content,view='0 0 32 32')=>`<svg viewBox="${view}" aria-hidden="true">${content}</svg>`
  const opts={
    google:svg('<path fill="#4285f4" d="M22.6 12.25c0-.78-.07-1.54-.2-2.25H12v4.26h5.94a5.1 5.1 0 0 1-2.2 3.34v2.76h3.56c2.08-1.91 3.3-4.74 3.3-8.11Z"/><path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.3-2.64l-3.56-2.76c-.98.66-2.23 1.05-3.74 1.05-2.86 0-5.28-1.93-6.15-4.53H2.18v2.85A11 11 0 0 0 12 23Z"/><path fill="#fbbc05" d="M5.85 14.12a6.63 6.63 0 0 1 0-4.24V7.03H2.18a11 11 0 0 0 0 9.94Z"/><path fill="#ea4335" d="M12 5.35c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.82 6.03l3.67 2.85C6.72 7.28 9.14 5.35 12 5.35Z"/>','0 0 24 24'),
    youtube:svg('<rect x="1" y="5" width="30" height="22" rx="6.3" fill="#ff0033"/><path d="M13 11.1v9.8l8.4-4.9Z" fill="white"/>'),
    github:svg('<path fill="#17191e" d="M12 .5a12 12 0 0 0-3.79 23.39c.6.1.82-.26.82-.58l-.02-2.24c-3.34.73-4.05-1.42-4.05-1.42-.54-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.84 2.81 1.31 3.5 1 .11-.78.42-1.31.76-1.61-2.66-.3-5.46-1.33-5.46-5.93 0-1.31.46-2.39 1.24-3.23-.13-.3-.54-1.52.11-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.11 3.18.78.84 1.24 1.92 1.24 3.23 0 4.61-2.8 5.62-5.48 5.92.43.37.82 1.1.82 2.22l-.02 3.31c0 .32.22.69.83.57A12 12 0 0 0 12 .5Z"/>','0 0 24 24.5'),
    telegram:svg('<path fill="#fff" d="M3.3 14.3 28.1 4.7c1.1-.4 2 .3 1.7 1.8l-4.2 20.1c-.2 1.4-1.3 1.7-2.4 1.1l-9-6.5c-1.2-.9-.7-1.5.1-2.3l9.1-8.6c.4-.5.2-.8-.4-.4L10 18.3c-.8.5-1.3.6-2 .4L3.2 17c-2-.7-2-1.8.1-2.7Z"/>'),
    vk:svg('<path fill="#fff" d="M1 7h5c.5 6.4 3.5 10 6.3 11V7h4.8v6.2C20 13 23.5 9.3 24.2 7h4.9a15.7 15.7 0 0 1-6.2 8.7c2.6 1.3 6.4 4.4 7.8 9.3h-5.4c-1.1-3.1-4-6.1-8.2-6.4V25C8 25 1.8 18.8 1 7Z"/>'),
    mail:svg('<path d="M3 26V7l13 10L29 7v19" fill="none" stroke="#e94136" stroke-width="5" stroke-linejoin="round"/><path stroke="#4285f4" stroke-width="5" d="M3 10v16"/><path stroke="#34a853" stroke-width="5" d="M29 10v16"/><path stroke="#fbbc04" stroke-width="5" d="M29 7v6"/>'),
    ya:'<b style="color:#ff3434;font-family:Arial">Я</b>',wiki:'<b style="font:1.04em Georgia,serif">W</b>',
    bing:'<b style="color:#059bd2">b</b>',ddg:'<b style="color:#ee5c32">D</b>'
  }
  return `<i class="mark ${key}">${opts[key]||icon('Globe')}</i>`
}
function speedDial(){
  $('speed').innerHTML=links.map(({title,url},i)=>{
    const key=({__proto__:null,'youtube.com':'youtube','ya.ru':'ya','yandex.ru':'ya','vk.com':'vk','web.telegram.org':'telegram','github.com':'github','ru.wikipedia.org':'wiki','mail.google.com':'mail','google.com':'google'})[host(url)]||''
    const bg=key==='vk'?'#087afa':key==='telegram'?'#2aa8ea':'#fff'
    return `<div class="shortcut"><button class="quick" data-act="shortcut" data-i="${i}" title="${esc(url)}"><div class="tile" style="background:${bg}">${key?mark(key):esc(Array.from(title)[0]?.toUpperCase())}</div><span>${esc(title)}</span></button>${ic('editlink','Pencil','Изменить ссылку','edit','data-i="'+i+'"')}</div>`
  }).join('')+`<div class="shortcut"><button class="quick" data-act="addlink"><div class="tile add">${icon('Plus')}</div><span>Добавить</span></button></div>`
}
function clock(){
  const now=new Date()
  $('clock').textContent=now.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:pref.seconds?'2-digit':undefined})
  $('today').textContent=now.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})
}
const scheme=matchMedia('(prefers-color-scheme: dark)')
function appearance(){
  const t=themes[pref.theme]||themes[0], dark=pref.mode==='dark'||(pref.mode==='auto'&&scheme.matches)
  const h=t.id===0?201:t.hue
  const tint=(a,b)=>`hsl(${h},${t.sat<10?5:a}%,${b}%)`
  const vars={
    base:dark?tint(32,9):tint(24,92),bar:dark?tint(25,15):tint(30,98),panel:dark?tint(26,13):'#fafcfe',
    text:dark?'#f4f8fa':'#14202b',muted:dark?'#adbac5':'#526273',line:dark?'#ffffff19':'#10293820',
    hover:dark?'#ffffff10':'#0618340d',active:`hsla(${t.hue},${t.sat}%,50%,.15)`,
    accent:dark?t.accent:`hsl(${t.hue},${t.sat}%,29%)`,button:t.accent,on:dark?'#102120':'white',
    dim:pref.dim/100,radius:({circle:'50%',square:'7px',soft:'30%'})[pref.shape],tile:pref.size==='normal'?'':pref.size==='small'?'44px':'64px'
  }
  for(const [key,val] of Object.entries(vars))document.documentElement.style.setProperty('--'+key,val)
  document.documentElement.style.colorScheme=dark?'dark':'light'
  document.body.className=[pref.vertical?'vertical':'',pref.rail?'':'norail',pref.compact?'compact':''].join(' ')
  $('wall').style.background=t.background
  $('wall').style.filter=t.filter
  $('themeLabel').textContent=t.name
  $('timeBox').hidden=!pref.clock
  $('brand').hidden=!pref.brand
  $('speed').hidden=!pref.speed
  $('engine').innerHTML=mark(engines[pref.engine][2])+icon('ChevronDown')
  $('engine').title=engines[pref.engine][0]+' · Сменить поиск'
  $('bookbar').hidden=!pref.bookbar
  clock()
  const rgb=getComputedStyle($('toolbar')).backgroundColor.match(/\d+/g)
  send('theme',{color:'#'+rgb.slice(0,3).map(n=>(+n).toString(16).padStart(2,'0')).join(''),dark})
}
function bookmarkBar(){
  $('bookbar').innerHTML=marks.length?marks.map((m,i)=>`<button data-act="visitMark" data-i="${i}" title="${esc(m.url)}">${icon('Star')}<span class="clip">${esc(m.title)}</span></button>`).join(''):`<button data-act="bookmarks">${icon('Star')}Закладки</button>`
}
function layout(){
  const r=$('stage').getBoundingClientRect()
  const show=!!current?.url&&!current.home&&!current.error&&!panel
  const view={id:show?current.id:'',x:r.x,y:r.y,w:r.width,h:r.height,scale:devicePixelRatio||1,zoom:pref.zoom}
  const str=JSON.stringify(view)
  if(str!==lastView){lastView=str;send('view',view)}
}
function mkTab(url='',title=''){
  return {id:'t'+(++seq),url,title,home:!url,live:false,back:false,forward:false,error:'',busy:false,progress:0,lastVisit:''}
}
function storeSession(){
  const data=pref.restore?{active:tabs.indexOf(current),pages:tabs.map(t=>({url:t.url,title:t.title,home:t.home}))}:null
  save('session',data)
}
function newTab(url='',title='',focus=true){
  if(tabs.length>=60){notify('Открыто 60 вкладок. Закройте одну из них.');return}
  const t=mkTab(webURL(url),cleanText(title))
  tabs.push(t)
  if(focus)activate(t)
}
function hidePanel(){
  panel='';$('shade').hidden=true;$('panel').replaceChildren()
  $('shell').inert=false
}
function activate(t){
  if(!t)return
  document.activeElement?.blur()
  hidePanel()
  current=t
  if(!t.home&&!t.live)navigate(t.url)
  else refresh()
  document.querySelector('.tab[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function closeTab(t){
  const i=tabs.indexOf(t)
  if(i<0)return
  if(t.url){closed.unshift({title:t.title,url:t.url});closed.length=Math.min(20,closed.length)}
  if(t.live)send('close',{id:t.id})
  tabs.splice(i,1)
  if(!tabs.length)tabs.push(mkTab())
  if(current===t)current=tabs[Math.min(i,tabs.length-1)]
  const stay=panel==='tabs'
  activate(current)
  if(stay)show('tabs')
}
function navigate(url){
  if(!webURL(url)){notify('Проверьте адрес. Поддерживаются сайты HTTP и HTTPS.');return}
  if(!native){notify('Откройте эту страницу в приложении «Клевер»');return}
  document.activeElement?.blur()
  hidePanel()
  Object.assign(current,{url,title:'',home:false,live:true,busy:true,progress:8,error:'',lastVisit:''})
  send('open',{id:current.id,url})
  refresh()
}
function site(){return current.home?'':current.url}
function pageTitle(t){return t.home?'Новая вкладка':t.title||host(t.url)}
function saved(){return marks.findIndex(m=>m.url===site())}
function renderTabs(){
  const tabsHTML=tabs.map(t=>`<div role="tab" class="tab" tabindex="0" data-act="activate" data-id="${t.id}" aria-selected="${t===current}" title="${esc(pageTitle(t))}">${t.home?'<img src="klever.png" alt="">':icon(t.busy?'Clock3':'Globe')}<span>${esc(pageTitle(t))}</span>${ic('closeTab','X','Закрыть вкладку','','data-id="'+t.id+'"')}</div>`).join('')
  if(tabsHTML!==lastTabs){$('tabList').innerHTML=tabsHTML;lastTabs=tabsHTML}
}
function refresh(persist=true){
  const t=current, url=site(),busy=t.busy&&!t.home
  renderTabs()
  if(document.activeElement!==$('address'))$('address').value=url
  $('status').innerHTML=icon(!url?'Search':t.error?'CircleAlert':url.startsWith('https:')?'Lock':'LockOpen')
  $('status').title=!url?'Поиск или адрес':t.error?'Ошибка подключения':url.startsWith('https:')?'Адрес HTTPS':'Адрес HTTP без шифрования'
  $('star').classList.toggle('saved',saved()>=0)
  $('star').title=saved()>=0?'Убрать из закладок (Ctrl+D)':url?'Добавить в закладки (Ctrl+D)':'Открыть закладки'
  $('loading').style.width=busy?Math.min(96,t.progress||12)+'%':'0'
  $('home').hidden=!t.home
  $('wall').hidden=!t.home
  $('web').hidden=t.home||!!t.error
  $('error').hidden=t.home||!t.error
  if(t.error&&!t.home)$('error').innerHTML=icon('CloudOff')+`<h2>Не удалось открыть ${esc(host(url))}</h2><p>${esc(t.error)}</p><div class="group"><button class="secondary" data-act="home">На главную</button><button class="primary" data-act="reload">Повторить</button></div>`
  all('[data-act="back"]').forEach(el=>el.disabled=t.home)
  all('[data-act="forward"]').forEach(el=>el.disabled=t.home?!t.url:!t.forward)
  all('[data-act="reloadBtn"]').forEach(el=>{el.innerHTML=icon(busy?'X':'RotateCw');el.title=busy?'Остановить':'Обновить'})
  $('count').textContent=tabs.length
  $('railHome').classList.toggle('selected',t.home)
  document.title=pageTitle(t)+' — Клевер'
  layout()
  if(persist)storeSession()
}
function record(t){
  if(!pref.history||!t.url||t.error||t.busy||t.lastVisit===t.url)return
  t.lastVisit=t.url
  const i=visits.findIndex(m=>m.url===t.url)
  if(i>=0)visits.splice(i,1)
  visits.unshift({url:t.url,title:t.title||host(t.url),time:Date.now()})
  visits.length=Math.min(visits.length,500)
  save('history',visits)
}
window.receiveKlever=event=>{
  if(!event||typeof event!=='object')return
  const t=tabs.find(tab=>tab.id===event.id)
  if(event.type==='key'){act(event.key);return}
  if(event.type==='notice'){notify(event.message);return}
  if(event.type==='new'&&webURL(event.url)){newTab(event.url);return}
  if(!t)return
  if(event.type==='error'){if(webURL(event.url))t.url=event.url;t.error=cleanText(event.message)||'Не удалось загрузить страницу';t.busy=false}
  else if(event.type==='state'){
    if(webURL(event.url))t.url=event.url
    if(event.title!=null)t.title=cleanText(event.title)
    for(const k of ['busy','back','forward'])if(typeof event[k]==='boolean')t[k]=event[k]
    if(event.busy)t.error=''
    t.progress=Number(event.progress)||0
    record(t)
  }else return
  if(current===t)refresh(false)
  else renderTabs()
  if(!t.busy)storeSession()
}
window.chrome?.webview?.addEventListener('message',e=>window.receiveKlever(e.data))

