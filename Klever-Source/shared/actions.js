'use strict'
function bars(){
  all('[data-icon]').forEach(el=>{
    el.innerHTML=icon(el.dataset.icon)
    if(el.title)el.setAttribute('aria-label',el.title)
  })
  $('rail').innerHTML=`<button class="ic logo" data-act="menu" title="Клевер" aria-label="Меню браузера"><img src="klever.png" alt=""></button>`+
    ic('home','House','Стартовая страница','','id="railHome"')+ic('bookmarks','Star','Закладки')+
    ic('history','History','История')+ic('folders','Folders','Коллекции')+ic('notes','StickyNote','Заметки')+
    '<div class="grow"></div>'+ic('themes','Palette','Оформление')+ic('settings','Settings','Настройки')
  $('navigation').innerHTML=ic('back','ArrowLeft','Назад')+ic('forward','ArrowRight','Вперёд')+ic('reloadBtn','RotateCw','Обновить')+ic('home','House','На главную','','id="navHome"')
  $('tools').innerHTML=ic('reloadBtn','RotateCw','Обновить','mobileOnly')+ic('vertical','PanelLeft','Вкладки сбоку или сверху','desktop')+
    ic('bookmarks','BookMarked','Открыть закладки','extra')+ic('menu','Menu','Меню','menu')
  $('mobilebar').innerHTML=ic('back','ArrowLeft','Назад')+ic('forward','ArrowRight','Вперёд')+ic('home','House','На главную')+ic('new','Plus','Новая вкладка')+
    '<button class="ic" aria-label="Вкладки" data-act="tabs"><span class="counter" id="count"></span></button>'+ic('menu','Menu','Меню')
}
function prefs(){
  save('prefs',pref)
  if(!android)send('privacy',{strict:pref.strict})
  appearance()
  $('tools').querySelector('[data-act="vertical"]').setAttribute('aria-pressed',String(pref.vertical))
  refresh()
}
function goHome(){
  current.home=true
  activate(current)
  $('home').scrollTop=0
}
function act(key,i,el){
  const t=current
  const idx=tabs.indexOf(t)
  switch(key){
    case 'menu':case 'bookmarks':case 'history':case 'themes':case 'folders':case 'notes':case 'tabs':
    case 'links':case 'settings':case 'engines':case 'about':case 'makeFolder':show(key);break
    case 'dismiss':dismiss();break
    case 'accept':{const task=confirmation;confirmation=null;dismiss();task?.();break}
    case 'home':goHome();break
    case 'new':newTab();if(!android&&document.body.clientWidth>760)$('address').focus();break
    case 'close':closeTab(t);break
    case 'closeTab':closeTab(tabs.find(v=>v.id===el.dataset.id));break
    case 'dropTab':closeTab(tabs[i]);break
    case 'activate':activate(tabs.find(v=>v.id===el.dataset.id));break
    case 'switch':activate(tabs[i]);break
    case 'next':case 'prev':activate(tabs[(idx+(key==='next'?1:tabs.length-1))%tabs.length]);break
    case 'reopen':{
      const old=closed.shift()
      if(old)newTab(old.url,old.title)
      else notify('Нет недавно закрытых вкладок')
      break
    }
    case 'address':dismiss();$('address').focus();$('address').select();break
    case 'erase':$('address').value='';$('address').focus();break
    case 'vertical':pref.vertical=!pref.vertical;prefs();break
    case 'reloadBtn':act(t.busy&&!t.home?'stop':'reload');break
    case 'reload':
      if(t.home){$('query').value='';$('home').scrollTop=0;clock()}
      else if(t.error)navigate(t.url)
      else send('reload',{id:t.id})
      break
    case 'stop':
      if(panel)dismiss()
      else if(document.activeElement===$('address')){$('address').blur();$('address').value=site()}
      else if(t.busy){send('stop',{id:t.id});t.busy=false;refresh()}
      break
    case 'back':
      if(panel){dismiss();break}
      if(!t.home&&t.back){t.error='';send('back',{id:t.id});refresh()}
      else if(!t.home)goHome()
      else if(android&&tabs.length>1)closeTab(t)
      else if(android)send('exit')
      break
    case 'forward':
      if(t.home&&t.url){t.home=false;activate(t)}
      else if(t.forward){t.error='';send('forward',{id:t.id});refresh()}
      break
    case 'downloads':dismiss();send('downloads',{id:t.id});break
    case 'plus':case 'minus':case 'reset':
      pref.zoom=key==='reset'?100:Math.min(200,Math.max(50,pref.zoom+(key==='plus'?10:-10)))
      prefs()
      if($('zoomVal'))$('zoomVal').textContent=pref.zoom+'%'
      else notify('Масштаб '+pref.zoom+'%')
      break
    case 'shuffle':case 'pick':
      pref.theme=key==='pick'?i:(pref.theme+1+Math.floor(Math.random()*99))%100
      prefs()
      if(panel==='themes')dismiss()
      break
    case 'pickEngine':pref.engine=i;prefs();dismiss();$('query').focus();break
    case 'bookmark':{
      if(!site())return show('bookmarks')
      const pos=saved()
      if(pos>=0)marks.splice(pos,1)
      else marks.unshift({url:site(),title:pageTitle(t)})
      save('marks',marks);bookmarkBar();refresh()
      if(panel==='bookmarks')show('bookmarks')
      notify(pos>=0?'Закладка удалена':'Сайт добавлен в закладки')
      break
    }
    case 'visitMark':navigate(marks[i].url);break
    case 'removeMark':marks.splice(i,1);save('marks',marks);bookmarkBar();refresh();show('bookmarks');break
    case 'visitHistory':navigate(visits[i].url);break
    case 'removeHistory':visits.splice(i,1);save('history',visits);show('history');break
    case 'shortcut':navigate(links[i].url);break
    case 'addlink':editLink();break
    case 'editlink':editLink(i);break
    case 'upLink':
      if(i>0){links.splice(i-1,0,links.splice(i,1)[0]);save('links',links);speedDial();show('links')}
      break
    case 'removeLink':
      if(editing>=0){links.splice(editing,1);save('links',links);speedDial();dismiss()}
      break
    case 'resetLinks':ask('Вернуть исходные ссылки?','Ваши плитки на стартовой странице будут заменены стандартными.','Заменить',()=>{
      links.splice(0,links.length,...defaults);save('links',links);speedDial();show('links')
    });break
    case 'noteURL':
      $('note').value+=($('note').value?'\n':'')+site()
      save('note',$('note').value);$('note').scrollTop=$('note').scrollHeight
      break
    case 'folder':selectedFolder=i;show('folder');break
    case 'deleteFolder':ask('Удалить коллекцию?',folders[i].title+' и все её ссылки будут удалены.','Удалить',()=>{
      folders.splice(i,1);save('folders',folders);show('folders')
    });break
    case 'addFolderPage':case 'addFolderAll':{
      const items=folders[selectedFolder].items
      let n=0
      for(const v of (key==='addFolderAll'?tabs:[current])){
        if(v.home||!v.url||items.some(m=>m.url===v.url))continue
        items.push({url:v.url,title:pageTitle(v)});n++
      }
      save('folders',folders);show('folder')
      notify(n?'Добавлено сайтов — '+n:'Сайты уже в коллекции')
      break
    }
    case 'openFolder':{
      const items=folders[selectedFolder].items, prev=tabs.length
      for(const m of items)newTab(m.url,m.title,false)
      if(tabs[prev])activate(tabs[prev])
      break
    }
    case 'visitFolder':navigate(folders[selectedFolder].items[i].url);break
    case 'delFolderItem':folders[selectedFolder].items.splice(i,1);save('folders',folders);show('folder');break
    case 'clearHistory':ask('Очистить список посещений?','Записи из раздела «История» и список недавно закрытых вкладок будут удалены. Открытые страницы останутся.','Очистить',()=>{
      visits.length=0;closed.length=0;save('history',visits);notify('Список посещений очищен')
    });break
    case 'clearWeb':ask('Удалить cookie и кеш?','Возможно, на сайтах придётся войти заново. Закладки и настройки останутся.','Удалить',()=>send('clear'));break
    case 'resetSettings':ask('Вернуть настройки?','Оформление и параметры вернутся к исходным. Закладки, ссылки, коллекции и заметки останутся.','Вернуть',()=>{
      Object.assign(pref,init);prefs();show('settings')
    });break
  }
}
document.addEventListener('click',e=>{
  if(e.target===$('shade'))return dismiss()
  const b=e.target.closest('[data-act]')
  if(b&&!b.disabled)act(b.dataset.act,Number(b.dataset.i),b)
})
document.addEventListener('contextmenu',e=>{
  const quick=e.target.closest('[data-act="shortcut"]')
  if(quick){e.preventDefault();editLink(Number(quick.dataset.i))}
})
document.addEventListener('auxclick',e=>{
  if(e.button!==1)return
  const tab=e.target.closest('.tab'),quick=e.target.closest('[data-act="shortcut"]')
  if(tab)act('closeTab',0,tab)
  if(quick)newTab(links[Number(quick.dataset.i)].url)
})
document.addEventListener('submit',e=>{
  e.preventDefault()
  const f=e.target.id
  if(f==='addressForm'||f==='searchBox'){
    const field=f==='addressForm'?$('address'):$('query')
    if(!field.value.trim())return
    const url=address(field.value)
    if(!url)return notify('Проверьте адрес сайта')
    field.value='';field.blur();navigate(url)
  }else if(f==='linkForm'){
    const url=address($('linkAddress').value,true)
    if(!url){$('linkHint').hidden=false;return}
    const title=cleanText($('linkName').value)||host(url)
    links[editing<0?links.length:editing]={title,url}
    save('links',links);speedDial();dismiss();notify('Быстрая ссылка сохранена')
  }else if(f==='folderForm'){
    const title=cleanText($('folderName').value)
    if(!title)return
    selectedFolder=folders.push({title,items:[]})-1;save('folders',folders);show('folder')
  }
})
document.addEventListener('change',e=>{
  const el=e.target,k=el.dataset.option
  if(el.id==='category'){gallery=Number(el.value);samples()}
  if(!Object.hasOwnProperty.call(init,k))return
  pref[k]=el.type==='checkbox'?el.checked:typeof init[k]==='number'?Number(el.value):el.value
  prefs()
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='filter'){
    const q=el.value.toLowerCase().trim()
    let found=false
    all('#panel .entry').forEach(row=>{row.hidden=!row.textContent.toLowerCase().includes(q);if(!row.hidden)found=true})
    $('noMatch').hidden=found
  }else if(el.id==='note')save('note',el.value)
  else if(el.dataset.option==='dim')document.documentElement.style.setProperty('--dim',el.value/100)
})
document.addEventListener('keydown',e=>{
  if(e.isComposing)return
  if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('tab')){e.preventDefault();act('activate',0,e.target);return}
  let key=''
  if(e.ctrlKey||e.metaKey){
    const map={KeyT:e.shiftKey?'reopen':'new',KeyW:'close',KeyL:'address',KeyR:'reload',KeyD:'bookmark',KeyH:'history',KeyB:e.shiftKey?'bookmarks':'',KeyJ:'downloads',Comma:'settings',Tab:e.shiftKey?'prev':'next',PageUp:'prev',PageDown:'next',Equal:'plus',NumpadAdd:'plus',Minus:'minus',NumpadSubtract:'minus',Digit0:'reset',Numpad0:'reset'}
    key=map[e.code]
  }else if(e.altKey)key=({ArrowLeft:'back',ArrowRight:'forward',Home:'home',KeyD:'address'})[e.code]
  else key=({F5:'reload',Escape:'stop',F6:'address'})[e.code]
  if(key){e.preventDefault();if(!e.repeat||key==='plus'||key==='minus')act(key)}
})
$('address').addEventListener('focus',()=>$('address').select())
$('address').addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==$('address'))$('address').value=site()},100))
$('emptyAddress').addEventListener('mousedown',e=>e.preventDefault())
$('tabList').addEventListener('wheel',e=>{
  if(!pref.vertical&&e.deltaY){$('tabList').scrollLeft+=e.deltaY;e.preventDefault()}
},{passive:false})
function start(){
  bars()
  speedDial()
  bookmarkBar()
  appearance()
  $('tools').querySelector('[data-act="vertical"]').setAttribute('aria-pressed',String(pref.vertical))
  const previous=pref.restore&&get('session',null)
  if(previous?.pages?.length){
    previous.pages.slice(0,60).forEach(p=>{
      const t=mkTab(webURL(p.url),cleanText(p.title))
      t.home=!!p.home||!t.url
      tabs.push(t)
    })
  }
  if(!tabs.length)tabs.push(mkTab())
  if(!android)send('privacy',{strict:pref.strict})
  send('ready')
  activate(tabs[previous?.active]||tabs[0])
  setInterval(clock,1000)
  window.addEventListener('resize',layout)
  if(window.ResizeObserver)new ResizeObserver(layout).observe($('stage'))
  scheme.addListener(()=>{if(pref.mode==='auto')appearance()})
}
start()
