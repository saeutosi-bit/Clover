'use strict'
const divider='<div class="line full"></div>'
const row=(act,image,title,hint='',extra='')=>`<button type="button" class="row ${extra}" data-act="${act}">${icon(image)}${esc(title)}${hint?'<kbd>'+esc(hint)+'</kbd>':''}</button>`
const entry=(act,i,image,title,sub,buttons='',selected=false)=>`<div class="entry ${selected?'selected':''}"><button type="button" class="row" data-act="${act}" data-i="${i}" title="${esc(sub||title)}">${icon(image)}<span class="name">${esc(title)}${sub?'<small>'+esc(sub)+'</small>':''}</span></button>${buttons}</div>`
const empty=(image,title,desc)=>`<div class="empty">${icon(image)}<strong>${esc(title)}</strong><span>${esc(desc)}</span></div>`
const filter=hint=>`<input type="search" class="filter" id="filter" aria-label="${hint}" placeholder="${hint}" autocomplete="off"><p id="noMatch" hidden>Ничего не найдено</p>`
const option=(key,text,options)=>`<label class="option"><span>${text}</span><select data-option="${key}">${options.map(([value,name])=>`<option value="${value}" ${value===pref[key]?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
const toggle=(key,text,hint='')=>`<label class="option"><span>${text}${hint?'<small>'+hint+'</small>':''}</span><input type="checkbox" data-option="${key}" ${pref[key]?'checked':''}></label>`
const scaleControl=()=>`<div class="flex"><span class="grow">${android?'Размер текста сайтов':'Масштаб сайтов'}</span>${ic('minus','Minus','Уменьшить')}<button class="secondary" id="zoomVal" data-act="reset" title="Сбросить масштаб">${pref.zoom}%</button>${ic('plus','Plus','Увеличить')}</div>`
const property=(id,title,value,placeholder,max,req=true)=>`<label class="field"><span>${title}</span><input id="${id}" placeholder="${placeholder}" value="${esc(value)}" maxlength="${max}" autocomplete="off" ${req?'required':''}></label>`
let editing=-1, confirmation=null
function draw(type,image,title,contents,center=false,returnTo=''){
  panel=type
  $('shell').inert=true
  $('shade').className=center?'center':''
  $('shade').dataset.panel=type
  $('shade').hidden=false
  $('panel').innerHTML=`<header class="panelHead">${returnTo?ic(returnTo,'ArrowLeft','Назад'):icon(image)}<h2 id="heading">${esc(title)}</h2>${ic('dismiss','X','Закрыть')}</header><div class="inner">${contents}</div>`
  layout()
  $('panel').querySelector('[data-act="dismiss"]').focus({preventScroll:true})
}
function dismiss(){hidePanel();refresh(false)}
function ask(title,desc,label,task){
  confirmation=task
  draw('confirm','CircleAlert',title,`<p>${esc(desc)}</p><div class="actions"><button class="secondary" data-act="dismiss">Отмена</button><button class="danger" data-act="accept">${esc(label)}</button></div>`,true)
}
function editLink(i=-1){
  editing=i
  const link=links[i]||{title:site()?pageTitle(current):'',url:site()}
  draw('link','Link2',i===-1?'Быстрая ссылка':'Изменить ссылку',
    `<form id="linkForm">${property('linkName','Название',link.title,'Например, Почта',60,false)}${property('linkAddress','Адрес сайта',link.url,'example.com',4096)}<p id="linkHint" hidden>Введите адрес сайта, например example.com</p><div class="actions">${i===-1?'':'<button type="button" class="danger" data-act="removeLink">Удалить</button><div class="grow"></div>'}<button type="button" class="secondary" data-act="dismiss">Отмена</button><button class="primary">Сохранить</button></div></form>`,true)
  $('linkName').focus()
}
function samples(){
  const target=$('samples')
  const ids=Array.from({length:100},(_,i)=>(i%10)*10+Math.floor(i/10))
  target.innerHTML=ids.map(i=>themes[i]).filter(t=>gallery<0||t.family===gallery).map(t=>
    `<button type="button" class="sample ${t.id===pref.theme?'picked':''}" data-act="pick" data-i="${t.id}" title="${t.name}" aria-pressed="${t.id===pref.theme}"><i style="--bg:${t.thumb};--filter:${t.filter};--color:${t.accent}">${t.id===pref.theme?icon('Check'):''}</i><span>${t.name}</span></button>`
  ).join('')
}
function show(type){
  switch(type){
    case 'menu':
      draw(type,'Menu','Клевер',
      row('new','Plus','Новая вкладка','Ctrl+T','action')+
      row('tabs','Layers','Вкладки',String(tabs.length))+
      row('bookmarks','Star','Закладки','Ctrl+Shift+B')+
      row('history','History','История','Ctrl+H')+
      row('folders','Folders','Коллекции')+row('notes','StickyNote','Заметки')+
      (!android&&site()?row('downloads','Download','Загрузки','Ctrl+J'):'')+
      (site()?row('addlink','LayoutGrid','На стартовую страницу'):'')+
      divider+scaleControl()+divider+
      row('themes','Palette','Оформление','100 тем')+
      row('settings','Settings','Настройки','Ctrl+,')+
      row('about','Info','О браузере'))
      break
    case 'themes':
      draw(type,'Palette','Оформление',
        `<div class="group"><select id="category" aria-label="Фон"><option value="-1">Все темы · 100</option>${scenes.map(([name],i)=>`<option value="${i}" ${i===gallery?'selected':''}>${name} · 10</option>`).join('')}</select>${ic('shuffle','Shuffle','Случайная тема')}${ic('settings','Settings','Настроить интерфейс')}</div>`+
        option('mode','Интерфейс',[['dark','Тёмный'],['light','Светлый'],['auto','Как в системе']])+
        `<label class="option"><span>Затемнение фона</span><input type="range" min="0" max="75" step="1" value="${pref.dim}" data-option="dim"></label><div class="thumbGrid" id="samples"></div>`)
      samples()
      break
    case 'engines':
      draw(type,'Search','Поисковая система',engines.map(([name,,key],i)=>`<button class="row ${pref.engine===i?'selected':''}" data-i="${i}" data-act="pickEngine"><span style="display:grid;background:#fff;color:#161b28;padding:4px;border-radius:9px">${mark(key)}</span>${name}<span class="grow"></span>${pref.engine===i?icon('Check'):''}</button>`).join(''),true)
      break
    case 'settings':
      draw(type,'Settings','Настройки',
        row('themes','Palette','Выбрать тему','100 тем','action')+
        option('engine','Поиск',engines.map(([name],i)=>[i,name]))+
        option('mode','Интерфейс',[['dark','Тёмный'],['light','Светлый'],['auto','Как в системе']])+
        scaleControl()+
        '<h3>Вкладки и панели</h3>'+
        toggle('restore','Открывать вкладки прошлого сеанса','При перезапуске загружается только активная')+
        toggle('bookbar','Показывать панель закладок')+
        (!matchMedia('(max-width:760px)').matches?toggle('vertical','Вертикальные вкладки')+toggle('rail','Боковая панель')+toggle('compact','Компактный интерфейс'):'')+
        '<h3>Стартовая страница</h3>'+
        toggle('brand','Логотип и название')+toggle('clock','Часы и дата')+toggle('seconds','Секунды на часах')+
        toggle('speed','Быстрые ссылки')+
        option('shape','Форма значков',[['soft','Скруглённые'],['circle','Круглые'],['square','Квадратные']])+
        option('size','Размер значков',[['small','Мелкий'],['normal','Средний'],['large','Крупный']])+
        row('links','LayoutGrid','Изменить быстрые ссылки')+
        '<h3>Конфиденциальность</h3>'+
        (android?'<p>Сторонние файлы cookie отключены для всех вкладок.</p>':toggle('strict','Строгая защита от отслеживания','Вместо сбалансированного режима WebView2. Может влиять на работу сайтов.'))+
        toggle('history','Сохранять историю','До 500 последних адресов в списке «История»')+
        row('clearHistory','Eraser','Очистить список посещений')+
        row('clearWeb','Trash2','Удалить cookie и кеш сайтов')+divider+
        row('resetSettings','RotateCcw','Вернуть стандартные настройки')+row('about','Info','О браузере'))
      break
    case 'tabs':
      draw(type,'Layers','Вкладки · '+tabs.length,row('new','Plus','Новая вкладка','Ctrl+T','action')+
        (closed.length?row('reopen','Undo2','Вернуть закрытую вкладку','Ctrl+Shift+T'):'')+
        (tabs.length>5?filter('Найти вкладку'):'')+
        tabs.map((t,i)=>entry('switch',i,t.home?'House':'Globe',pageTitle(t),t.home?'':host(t.url),byIndex('dropTab','X','Закрыть вкладку',i),t===current)).join(''))
      break
    case 'bookmarks':
      draw(type,'Star','Закладки',(site()?row('bookmark','Star',saved()>=0?'Убрать текущую страницу':'Добавить текущую страницу','','action'):'')+
        (marks.length?filter('Поиск в закладках')+marks.map((m,i)=>entry('visitMark',i,'Globe',m.title,m.url,byIndex('removeMark','Trash2','Удалить закладку',i))).join(''):empty('Star','Закладок пока нет','Нажмите звезду рядом с адресом сайта.')))
      break
    case 'history':
      draw(type,'History','История',visits.length?filter('Найти в истории')+
        visits.map((m,i)=>entry('visitHistory',i,'Clock3',m.title,new Date(m.time).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+m.url,byIndex('removeHistory','X','Убрать из истории',i))).join('')+divider+row('clearHistory','Trash2','Очистить список'):empty('History','Список пуст',pref.history?'Здесь будут последние посещённые сайты.':'Сохранение истории отключено в настройках.'))
      break
    case 'links':
      draw(type,'LayoutGrid','Быстрые ссылки',row('addlink','Plus','Добавить ссылку','','action')+links.map((m,i)=>entry('editlink',i,'Globe',m.title,m.url,byIndex('upLink','ArrowUp','Переместить выше',i)+byIndex('editlink','Pencil','Изменить',i))).join('')+divider+row('resetLinks','RotateCcw','Вернуть исходные ссылки'),false,'settings')
      break
    case 'folders':
      draw(type,'Folders','Коллекции',row('makeFolder','Plus','Создать коллекцию','','action')+
        (folders.length?folders.map((f,i)=>entry('folder',i,'Folder',f.title,'Сайтов в коллекции · '+f.items.length,byIndex('deleteFolder','Trash2','Удалить коллекцию',i))).join(''):empty('Folders','Собирайте сайты по темам','Создайте коллекцию и добавьте в неё нужные страницы.')))
      break
    case 'folder':{
      const f=folders[selectedFolder]
      if(!f)return show('folders')
      draw(type,'FolderOpen',f.title,
        (site()?row('addFolderPage','Plus','Добавить текущую страницу','','action'):'')+
        (tabs.some(t=>!t.home)?row('addFolderAll','Layers','Добавить открытые сайты'):'')+
        (f.items.length?row('openFolder','ArrowUpRight','Открыть все во вкладках')+divider+f.items.map((m,i)=>entry('visitFolder',i,'Globe',m.title,m.url,byIndex('delFolderItem','X','Убрать из коллекции',i))).join(''):empty('Folder','Здесь пока пусто','Откройте сайт и добавьте его через меню коллекции.')),false,'folders')
      break
    }
    case 'makeFolder':
      draw(type,'Folders','Новая коллекция',`<form id="folderForm">${property('folderName','Название','','Например, Путешествия',48)}<div class="actions"><button type="button" class="secondary" data-act="folders">Отмена</button><button class="primary">Создать</button></div></form>`,true)
      $('folderName').focus()
      break
    case 'notes':
      draw(type,'StickyNote','Заметки',`<p>Текст сохраняется на этом устройстве при вводе.</p><textarea id="note" rows="16" maxlength="60000" aria-label="Текст заметки" placeholder="Напишите что-нибудь…">${esc(get('note',''))}</textarea>${site()?row('noteURL','Link2','Вставить ссылку на сайт'):''}`)
      break
    case 'about':
      draw(type,'Info','О браузере',`<div class="group"><img width="66" height="66" src="klever.png" alt=""><h2>Клевер 1.0</h2></div><h3>Просмотр сайтов</h3><p>${android?'Android System WebView. Камера, микрофон и местоположение отключены.':'Microsoft Edge WebView2 для Windows x64.'} Поддерживаются адреса HTTP и HTTPS.</p><p>Поисковые запросы отправляются выбранной поисковой системе. Закладки, заметки и параметры хранятся на устройстве. Облачной синхронизации нет.</p><p>Отключение списка посещений не включает приватный режим. Сайты и системный движок могут сохранять данные.</p><h3>Графика</h3><p>Значок и четыре фоновых изображения созданы с помощью ImageGen. Значки интерфейса — Lucide.</p>`)
      break
  }
}
