'use strict';
const $=q=>document.querySelector(q), main=$('main'), dialog=$('#light');
const icons={right:'M2 12h20m-8-8 8 8-8 8',left:'M22 12H2m8-8-8 8 8 8',up:'M4 20 20 4M5 4h15v15',menu:'M1 7h22M1 16h22',close:'M4 4l16 16M20 4 4 20',plus:'M2 12h20M12 2v20',minus:'M2 12h20',down:'M12 2v20m-8-8 8 8 8-8'};
const icon=(k='right')=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`;
const href=(url,title,cl='',k)=>`<a href="#${url}" class="${cl}">${title}${k?icon(k):''}</a>`;
const link=(url,title,k='right')=>href(url,title,'link',k);
const btn=(url,title)=>href(url,title,'cta','right');
const back=(url,title)=>href(url,icon('left')+title,'link back');
const money=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' ₽';
const emblem=`<svg viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">${Array.from({length:8},(_,i)=>`<ellipse cx="22" cy="22" rx="${20-i*2.35}" ry="${19-i*2.3}" transform="rotate(${i*19} 22 22)"/>`).join('')}</svg>`;
const brand=href('home',emblem+'<span>Мастерская<br>керамики</span>','brand');
const innerBrand=href('home',emblem+'<span class="innerName">ПЛАСТ</span>','brand');
const nav=[['classes','Мастер-классы'],['dates','Расписание'],['gallery','Галерея'],['about','О мастерской'],['contacts','Контакты']];
const people=['Лена Маркова','Саша Волкова'];
const photos=['Руки мастера вытягивают стенки сосуда на круге','Ваза с кобальтовой глазурью','Кисть оставляет синий мазок на тарелке','Пара чашек из светлой глины','Зал с рабочими столами у высоких окон','Лена и Саша в мастерской','Шамотная скульптура с проёмами','Пиалы под синей глазурью'];
const works=[
 [1,'Наклон','Ваза, кобальтовая глазурь',3],
 [3,'Пара','Чашки, крапчатая масса',1],
 [0,'Вытягивание','Работа на круге',0],
 [6,'Два окна','Скульптура из шамота',4],
 [2,'Один мазок','Роспись тарелки кобальтом',2],
 [7,'Глубина','Пиалы, каменная керамика',5]
];
const courses=[
 {name:'Гончарный круг',hero:'Индивидуальный урок на гончарном круге',type:'Круг',price:3600,duration:2,cap:1,master:0,pic:0,work:5,
 copy:'Вдвоём с мастером пройдёте путь от комка глины до своей первой пиалы. За кругом все два часа будете только вы.',
 steps:['Найдём центр','Освоим посадку, замесим глину и удержим её в центре вращающегося круга.','Вытянем форму','Большими пальцами раскроем дно и поднимем стенки. Решите, будет ли пиала глубокой или открытой.','Снимем с круга','Подрежем край, снимем форму струной и выберем цвет глазури.']},
 {name:'Чашка от руки',type:'Лепка',price:2600,duration:2,cap:6,master:1,pic:3,work:1,
 copy:'Слепите чашку под свою ладонь. Будем работать с крапчатой глиной и собирать ручку прямо на стенке.',
 steps:['Подберём размер','Сделаем бумажную выкройку по высоте любимой чашки.','Соберём корпус','Раскатаем пласт, соединим шов, закрепим дно и скруглим край.','Примерим ручку','Найдём удобный хват и соединим ручку с чашкой на жидкой глине.']},
 {name:'Роспись кобальтом',type:'Роспись',price:2200,duration:2,cap:8,master:1,pic:2,work:4,
 copy:'Нанесёте рисунок на готовую тарелку. Одного пигмента хватит и для прозрачной заливки, и для плотного синего мазка.',
 steps:['Смешаем краску','Проверим на пробнике три концентрации кобальта.','Набросаем рисунок','Расположим эскиз с учётом изгиба борта тарелки.','Раскрасим тарелку','Соединим широкие мазки и тонкие линии. Перед обжигом мастер нанесёт прозрачную глазурь.']},
 {name:'Ваза со смещением',type:'Круг',price:4400,duration:3,cap:4,master:0,pic:1,work:0,
 copy:'Сначала выточите симметричный сосуд, затем сместите горлышко, пока глина остаётся податливой. Для тех, кто уже знаком с кругом.',
 steps:['Вспомним технику','Проверим центровку и вытянем высокий цилиндр.','Сузим горлышко','Постепенно соберём плечи вазы и сформируем край.','Сместим ось','Остановим круг и изменим наклон горлышка, сохранив равновесие вазы.']},
 {name:'Малая скульптура',type:'Лепка',price:3900,duration:3,cap:5,master:1,pic:6,work:3,
 copy:'Соберёте небольшую полую скульптуру из пластов шамота. Грубый рельеф, срезы и пустоты станут частью работы.',
 steps:['Нарисуем силуэт','Проверим на бумаге, как объект выглядит с разных сторон.','Соберём объём','Подготовим пласты и соединим их на устойчивом основании.','Откроем просветы','Вырежем проёмы и обработаем поверхность губкой и стеком.']},
 {name:'Две пиалы',type:'Круг',price:3800,duration:3,cap:4,master:0,pic:7,work:5,
 copy:'Выточите две пиалы, которые складываются одна в другую. Сравним глубину, толщину края и баланс формы.',
 steps:['Разделим глину','Взвесим две заготовки и наметим пропорции пары.','Выточим по очереди','Первую пиалу используем как ориентир для второй.','Сверим пару','Проверим диаметры и выберем общую глазурь.']}
];
const pic=i=>`<span class="picture" role="img" aria-label="${photos[i]}"><i class="atlas${i<4?'A':'B'}" style="background-position:${i%2?99.6:.4}% ${(i%4)>=2?99.6:.4}%"></i></span>`;
const pad=n=>String(n).padStart(2,'0');
const dateKey=(m,d)=>'2027-'+pad(m)+'-'+pad(d);
const weekday=s=>new Date(s+'T12:00:00').getDay();
const dateText=s=>+s.slice(-2)+' '+(s.slice(5,7)==='05'?'мая':'июня');
const time=h=>pad(h)+':00';
const places=n=>n?(n===1?'1 место':n<5?n+' места':n+' мест'):'Мест нет';
const format=c=>c.cap===1?'Индивидуально':'Группа до '+c.cap+' человек';
const sessions=[];
function add(m,d,h,id,left){sessions.push({date:dateKey(m,d),h,id,left,course:courses[id]})}
add(5,17,12,0,1);add(5,17,16,0,1);add(5,17,19,1,3);
for(let i=1;i<=44;i++){
 const m=i<15?5:6,d=i<15?17+i:i-14;
 if(weekday(dateKey(m,d))===2)continue;
 const a=[2,1,4,0,3,5,0][i%7],b=[3,0,5,2,4,1,2][i%7];
 add(m,d,12,a,(i%11===0?0:1+i%courses[a].cap));
 add(m,d,17,b,1+(i*3)%courses[b].cap)
}
const selected=(id='all')=>sessions.filter(s=>id==='all'||s.id===+id);
const nextDate=(id,m='')=>selected(id).find(s=>s.left&&s.date.startsWith(m))?.date;
const bookUrl=s=>`book/${s.id}/${s.date}/${s.h}`;
const bookingButton=(s,title='Выбрать')=>s.left?`<a class="cta" href="#${bookUrl(s)}" aria-label="Записаться на занятие «${s.course.name}», ${dateText(s.date)} в ${time(s.h)}, ${title}">${title} ${icon()}</a>`:'<span class="small">Мест нет</span>';
function header(page){
 $('header').innerHTML=brand+`<nav id="nav" aria-label="Главное меню">${nav.map(([k,t])=>`<a href="#${k}" ${k===page||page==='lesson'&&k==='classes'?'aria-current="page"':''}>${t}</a>`).join('')}</nav>${link('dates','Записаться','up')}<button class="menu" aria-label="Меню" aria-expanded="false" aria-controls="nav" data-action="menu">${icon('menu')}</button>`;
 $('footer').innerHTML=`<div class="foot">${brand}<section>${nav.slice(0,3).map(([k,t])=>href(k,t)).join('')}</section><section>${nav.slice(3).map(([k,t])=>href(k,t)).join('')}${link('dates','Записаться','up')}</section></div><div class="bar small"><span>«Пласт» · Демонстрационный сайт. Расписание и адрес вымышлены.</span><button class="square" aria-label="Наверх" data-action="top">${icon('up')}</button></div>`
}
const cards=ids=>ids.map(id=>{
 const c=courses[id];return `<a class="card" href="#lesson/${id}">${pic(c.pic)}<div class="caption"><div class="bar"><h3>${c.name}</h3>${icon('up')}</div><div class="sub"><span>${format(c)} · ${c.duration} часа</span><b>${money(c.price)}</b></div></div></a>`
}).join('');
const agenda=list=>`<div class="agenda">${list.map(s=>`<div class="event"><span>${dateText(s.date)}</span><time>${time(s.h)}</time><span>${href('lesson/'+s.id,s.course.name)}</span><small>${places(s.left)}</small>${bookingButton(s,money(s.course.price))}</div>`).join('')}</div>`;
const head=(title,url,label)=>`<div class="bar"><h2>${title}</h2>${link(url,label)}</div>`;
let homeOpen=false,wheel=null;
function home(){
 return `<section class="hero"><!--MARK--><div class="preview"><h1>Индивидуальный урок <span>на гончарном круге</span></h1>
 <div class="facts"><span>2 часа<span class="dot"> · </span><br>Обжиг включён</span><b>3 600 ₽</b></div>
 <div class="homeAction"><b>17 мая</b><button class="cta" data-action="show" aria-expanded="false" aria-controls="hours">Выбрать время ${icon()}</button>
 <div id="hours" class="heroSlots" hidden>${sessions.slice(0,2).map(s=>href(bookUrl(s),time(s.h),'cta lite')).join('')}<button data-action="hide" class="square" aria-label="Скрыть время">${icon('close')}</button></div></div></div></section>
 <div class="intro"><span class="small">О занятиях</span><p class="lead">Точим на круге, лепим из пласта и расписываем кобальтом. Можно начать с одной чашки.</p></div>
 <section class="block">${head('Мастер-классы','classes','Все шесть')}<div class="catalog home">${cards([0,2,3])}</div></section>
 <section class="block">${head('Ближайшие занятия','dates','Расписание')}${agenda([sessions[0],sessions[2],sessions[3],sessions[5]])}</section>
 <section class="block banner">${pic(4)}<div class="inverse"><h2>Внутри<br>мастерской</h2>${link('about','Заглянуть в «Пласт»','up')}</div></section>`
}
let filter=0;
function catalog(){
 const types=['Все','Круг','Лепка','Роспись'];
 return `<h1>Мастер-классы</h1><div class="filters" aria-label="Техника">${types.map((n,i)=>`<button data-action="filter" data-id="${i}" aria-pressed="${filter===i}">${n}</button>`).join('')}</div>
 <section class="catalog" aria-live="polite">${cards(courses.map((_,i)=>i).filter(i=>!filter||courses[i].type===types[filter]))}</section>`
}
const fold=(t,body,open=false)=>`<details ${open?'open':''}><summary class="mid">${t}${icon('plus')}</summary><p>${body}</p></details>`;
function lesson(id){
 const c=courses[id], w=works[c.work];
 return back('classes','К мастер-классам')+`<div class="topic">${pic(c.pic)}<section><h1>${c.hero||c.name}</h1><p class="mid">${c.copy}</p>
 <dl><div><dt>Формат</dt><dd>${format(c)}</dd></div><div><dt>Время</dt><dd>${c.duration} часа</dd></div><div><dt>Мастер</dt><dd>${href('about',people[c.master],'inklink')}</dd></div>
 <div><dt>С обжигом</dt><dd><b>${money(c.price)}</b> за человека</dd></div></dl>${btn('dates/'+id,'Выбрать дату')}</section></div>
 <div class="process block"><h2>На занятии</h2><section>${[0,2,4].map(i=>fold(c.steps[i],c.steps[i+1],!i)).join('')}${fold('Когда забрать работу','На сушку, глазуровку и обжиг уйдёт около трёх недель. Когда всё будет готово, мастер напишет вам.')}</section></div>
 <section class="block">${head('Даты','dates/'+id,'Всё расписание')}${agenda(selected(id).filter(s=>s.left).slice(0,3))}</section>
 <section class="block banner">${pic(w[0])}<div class="inverse"><div><h2>${w[1]}</h2><p style="margin-top:16px">${w[2]}</p></div>${link('gallery','Работы учеников')}</div></section>`
}

let curDate='',curKind='all';
const kindOk=i=>/^[0-5]$/.test(i);
const dateTitle=d=>['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'][weekday(d)];
function schedule(kind,date){
 const id=kindOk(kind)?kind:'all', pool=selected(id);
 const day=pool.some(s=>s.date===date&&s.left)?date:nextDate(id);
 curDate=day;curKind=id;
 const m=+day.slice(5,7),n=m===5?31:30,start=(weekday(dateKey(m,1))+6)%7;
 const slots=pool.filter(s=>s.date===day);
 const month=m===5?'Май':'Июнь';
 return `<h1>Расписание</h1><div class="split"><section class="calendar">
 <div class="bar"><h3>${month} 2027</h3><div class="switch">
 <button class="square" data-action="month" data-id="5" aria-label="Предыдущий месяц" ${m===5?'disabled':''}>${icon('left')}</button>
 <button class="square" data-action="month" data-id="6" aria-label="Следующий месяц" ${m===6?'disabled':''}>${icon()}</button></div></div>
 <div class="days">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>'<span>'+d+'</span>').join('')}${'<i></i>'.repeat(start)}
 ${Array.from({length:n},(_,i)=>{const k=dateKey(m,i+1),open=pool.some(s=>s.date===k&&s.left);return `<button aria-label="${dateText(k)}" data-action="date" data-id="${k}" aria-pressed="${k===day}" ${open?'':'disabled'}>${i+1}</button>`}).join('')}</div>
 <p class="small">Точкой отмечены дни со свободными местами</p></section>
 <section class="schedule" aria-live="polite"><div class="bar"><h2>${dateText(day)}</h2><select aria-label="Выбрать мастер-класс" id="course"><option value="all">Все мастер-классы</option>${courses.map((c,i)=>`<option value="${i}" ${+id===i?'selected':''}>${c.name}</option>`).join('')}</select></div>
 <p style="margin-top:8px">${dateTitle(day)}</p>
 ${slots.map(s=>`<div class="slot"><time>${time(s.h)}</time><div>${href('lesson/'+s.id,s.course.name,'inklink')}<small>${s.course.duration} часа · ${places(s.left)}</small></div>${s.left?bookingButton(s,money(s.course.price)):'<span class="small">Группа полная</span>'}</div>`).join('')}
 <p class="small" style="margin-top:24px">Стоимость за одного человека. Материалы и обжиг включены.</p></section></div>`
}
let current=null,qty=1,receipt=null;
function booking(s){
 current=s;qty=1;
 const c=s.course;
 return `<section class="booking">${back('dates/'+s.id+'/'+s.date,'К выбору даты')}<h1>Запись на занятие</h1>
 <div class="split"><section class="summary">${pic(c.pic)}<h3>${c.hero||c.name}</h3>
 <dl><div><dt>Дата</dt><dd>${dateText(s.date)} 2027</dd></div><div><dt>Время</dt><dd>${time(s.h)}–${time(s.h+c.duration)}</dd></div>
 <div><dt>Мастер</dt><dd>${people[c.master]}</dd></div><div><dt>Формат</dt><dd>${format(c)}</dd></div></dl>${link('dates/'+s.id+'/'+s.date,'Изменить время')}</section>
 <form id="reserve" autocomplete="off"><h3>Данные участника</h3>
 <p class="small">Демо-режим. Введите вымышленные данные. Форма ничего не отправляет, место останется свободным.</p>
 <label for="name">Имя</label><input id="name" name="visitor" placeholder="Например, Ира" required maxlength="54" pattern=".*\\S.*" title="Введите имя">
 <label for="email">Электронная почта</label><input id="email" name="email" required type="email" maxlength="160" placeholder="ira@example.com">
 <div class="bar"><span>Участники</span>${s.left>1?`<div class="switch"><button class="square" type="button" aria-label="Уменьшить" data-action="less" disabled>${icon('minus')}</button><output id="qty">1</output><button class="square" type="button" aria-label="Добавить участника" data-action="more">${icon('plus')}</button></div>`:'<b>1 человек</b>'}</div>
 <div class="bar mid"><span>Итого</span><output id="price">${money(c.price)}</output></div><button type="submit" class="cta">Оформить пробную запись ${icon()}</button></form></div></section>`
}
function done(){
 if(!receipt)return `<section class="ticket"><h1>Запись не сохранена</h1><p>Пробная запись действует до перезагрузки страницы.</p>${link('dates','К расписанию')}</section>`;
 const {s,count}=receipt;
 return `<section class="ticket"><div class="brand">${emblem}</div><h1>Пробная запись готова</h1><p class="mid">Место осталось свободным. Данные не отправлены.</p>
 <dl><div><dt>Занятие</dt><dd>${s.course.name}</dd></div><div><dt>Когда</dt><dd>${dateText(s.date)} 2027, ${time(s.h)}</dd></div><div><dt>Участники</dt><dd>${count}</dd></div><div><dt>Итого</dt><dd>${money(s.course.price*count)}</dd></div></dl>
 <div class="inline">${btn('home','На главную')}${link('contacts','Как добраться')}</div></section>`
}
let slide=0;
function gallery(){
 const ids=workIds();
 if(!ids.includes(slide))slide=ids[0];
 const [img,title,desc,cid]=works[slide];
 return `<section class="exhibit"><div class="gtitle"><h1>Галерея</h1><div class="filters">${['Все','Работы','Процесс'].map((t,i)=>`<button data-action="collection" data-id="${i}" aria-pressed="${collection===i}">${t}</button>`).join('')}</div></div>
 <button class="plate" data-action="view" aria-label="Увеличить фотографию" data-id="${slide}">${pic(img)}<span class="square">${icon('up')}</span></button>
 <div class="gdetail" aria-live="polite"><div class="bar"><h2>${title}</h2><span>${pad(ids.indexOf(slide)+1)} / ${pad(ids.length)}</span></div>
 <p>${desc}</p>${link('lesson/'+cid,'К мастер-классу')}</div>
 <div class="thumbs">${ids.map(i=>`<button data-action="thumb" data-id="${i}" aria-pressed="${i===slide}" aria-label="${works[i][1]}">${pic(works[i][0])}</button>`).join('')}</div></section>`
}
let collection=0;
function workIds(){return [0,1,2,3,4,5].filter(i=>!collection||([2,4].includes(i)?2:1)===collection)}
function view(id){
 slide=id;
 const [img,title,desc,cid]=works[id],ids=workIds();
 const prev=document.activeElement?.dataset.action;
 dialog.innerHTML=`<div class="bar"><b aria-live="polite">${ids.indexOf(id)+1} / ${ids.length}   ${title}</b><button class="square" data-action="close" aria-label="Закрыть">${icon('close')}</button></div>
 ${pic(img)}<div class="bar caption"><span>${desc}</span><div class="switch"><button data-action="prev" class="square" aria-label="Предыдущее фото">${icon('left')}</button><button data-action="next" class="square" aria-label="Следующее фото">${icon()}</button></div>${link('lesson/'+cid,'К занятию')}</div>`;
 if(!dialog.open)dialog.showModal();
 else if(prev==='prev'||prev==='next')dialog.querySelector('[data-action='+prev+']').focus()
}
function rotate(delta){let ids=workIds();view(ids[(ids.indexOf(slide)+delta+ids.length)%ids.length])}
function about(){
 return `<h1>О мастерской</h1><div class="studioIntro">${pic(4)}<div><p class="lead">Всё началось с одного круга на двоих.</p><p>Мы с Леной по очереди точили посуду и ждали, когда освободится круг. За это время я научилась лепить чашки из плоских листов глины. Так у нас появилось второе направление, а у мастерской — имя.</p><p>Саша Волкова</p></div></div>
 <section class="studioIntro block"><div><h2>Лена и Саша</h2><p class="mid" style="margin-top:24px">Лена Маркова</p><p>Ведёт занятия на круге. Научит чувствовать толщину стенок пальцами и снимать пиалу, сохраняя тонкий край.</p><p class="mid">Саша Волкова</p><p>Ведёт лепку и роспись. Знает, как изогнуть пласт без трещин и что произойдёт с кобальтом после обжига.</p>${link('classes','Выбрать занятие')}</div>${pic(5)}</section>
 <section class="process block"><h2>Перед визитом</h2><section>
 ${fold('Можно без опыта?','Да. Если вы впервые за кругом, начните с индивидуального урока. Для вазы со смещением пригодится опыт работы на круге.',true)}
 ${fold('Что взять с собой?','Наденьте удобную одежду с коротким рукавом. Фартук, инструменты и все материалы выдадим в мастерской.')}
 ${fold('Когда забрать изделие?','Обычно через три недели. За это время работа высохнет и пройдёт обжиг. Мастер напишет, когда можно забирать.')}
 ${fold('Можно прийти вдвоём?','В расписании видно, сколько мест осталось. Выберите групповое занятие с двумя свободными местами и добавьте второго участника в форме записи.')}</section></section>`
}
let route=0;
function contacts(){
 const way=route?'M84 432H320V160H465':'M84 432V300H230V160H465';
 return `<h1>Как добраться</h1><div class="topic"><div class="map"><svg viewBox="0 0 570 518" role="img" aria-label="Схема пути от остановки Фабрика до двора мастерской">
 <rect width="570" height="518" fill="#dbe3f5"/><g stroke="#eff2f8" stroke-width="26" fill="none">
 <path d="M84 0V518M230 0V518M320 0V518M0 160H570M0 300H570M0 432H570M465 160V0"/></g>
 <path d="M0 54Q214 96 320 66T570 38" stroke="#90a5eb" stroke-width="44" fill="none"/>
 <g fill="#b9c9ed"><path d="M116 192h80v76h-80zM116 332h80v62h-80zM360 200h148v68H360zM360 338h148v60H360z"/></g>
 <g fill="currentColor" font-family="Bahnschrift, sans-serif" font-size="16"><text x="114" y="145">Гончарный переулок</text><text x="378" y="325">ул. Садовая</text><text x="382" y="247">Корпус 2</text></g>
 <path class="trail" d="${way}" stroke="currentColor" fill="none" stroke-width="6"/><circle cx="84" cy="432" r="10" stroke="currentColor" stroke-width="5" fill="#eff2f8"/>
 <g fill="currentColor"><circle cx="465" cy="160" r="14"/><text x="404" y="122" font-size="32" font-weight="bold">ПЛАСТ</text><text x="62" y="480" font-size="24">Фабрика</text></g></svg></div>
 <section class="address"><h2>Гончарный переулок, 7</h2><p class="mid">Корпус 2, вход со двора</p>
 <dl><div><dt>Среда — понедельник</dt><dd>11:00–21:00</dd></div><div><dt>Вторник</dt><dd>Выходной</dd></div><div><dt>Почта</dt><dd>studio@plast.example</dd></div></dl>
 <div class="filters">${['Пешком','На велосипеде'].map((t,i)=>`<button data-action="path" data-id="${i}" aria-pressed="${i===route}">${t}</button>`).join('')}</div>
 <p aria-live="polite">${route?'От остановки «Фабрика» двигайтесь прямо до второго перекрёстка. Поверните налево, затем направо к корпусу 2. Велопарковка во дворе.':'От остановки «Фабрика» идите до Садовой и поверните направо. По первому проходу слева выйдите в Гончарный переулок. Справа увидите нашу синюю вывеску.'}</p>
 <p class="small">Для макета придуманы адрес, почта и схема проезда.</p></section></div>`
}

let active='',page='',positions=new Map();
const idsByPage={home:'Мастерская керамики',classes:'Мастер-классы',lesson:'Занятие',dates:'Расписание',book:'Запись',done:'Пробная запись',gallery:'Галерея',about:'О мастерской',contacts:'Контакты'};
function times(on){
 homeOpen=on;
 const show=$('[data-action=show]');
 show.hidden=on;show.setAttribute('aria-expanded',on);
 $('#hours').hidden=!on;
 (on?$('#hours a'):show).focus({preventScroll:true})
}
function menu(on){
 $('.menu').setAttribute('aria-expanded',on);
 $('.menu').innerHTML=icon(on?'close':'menu');
 $('nav').classList.toggle('open',on)
}
function render(){
 if(dialog.open)dialog.close();
 const routeKey=location.hash.slice(1)||'home';
 if(active)positions.set(active,scrollY);
 active=routeKey;
 let [part,x,y,z]=routeKey.split('/');
 page=Object.hasOwn(idsByPage,part)?part:'home';
 let output,title=idsByPage[page];
 if(page==='home')output=home();
 if(page==='classes')output=catalog();
 if(page==='gallery')output=gallery();
 if(page==='about')output=about();
 if(page==='contacts')output=contacts();
 if(page==='lesson'){
  const id=kindOk(x)?+x:0;title=courses[id].name;output=lesson(id)
 }
 if(page==='dates')output=schedule(x,y);
 if(page==='book'){
  const s=sessions.find(a=>kindOk(x)&&+x===a.id&&a.date===y&&a.h===+z&&a.left);
  if(!s){location.replace('#dates');return}
  output=booking(s)
 }
 if(page==='done')output=done();
 document.title=title+' — Пласт';
 document.body.classList.toggle('blue',page==='gallery');
 header(page);
 if(page!=='home')$('header .brand').outerHTML=innerBrand;
 main.innerHTML=output;
 if(page==='home'){
  if(!wheel){wheel=$('.wheel');printWheel(wheel);spin(wheel)}
  else $('.wheel').replaceWith(wheel);
  if(homeOpen)times(true)
 }
 main.focus({preventScroll:true});
 scrollTo(0,positions.get(routeKey)||0)
}
function refreshDates(kind,date,refocus){
 const view=schedule(kind,date);
 const k='dates/'+curKind+'/'+curDate;
 try{history.replaceState(null,'','#'+k);active=k}catch{}
 main.innerHTML=view;
 const target=$(refocus);
 if(target)target.focus({preventScroll:true});
 if(innerWidth<=760&&refocus!=='#course')$('.schedule').scrollIntoView({block:'nearest'})
}
function changeGroup(a,label,fn){
 const y=scrollY;main.innerHTML=fn();
 $('button[data-action="'+a+'"][data-id="'+label+'"]').focus({preventScroll:true});scrollTo(0,y)
}
function showMenu(){return $('nav').classList.contains('open')}
document.addEventListener('click',e=>{
 const action=e.target.closest('[data-action]'), l=e.target.closest('a[href^="#"]');
 if(l){
  if(l.classList.contains('skip')){e.preventDefault();main.focus();return}
  if(dialog.open)dialog.close();
  menu(false);
  const target=l.getAttribute('href').slice(1);
  if(target===active){e.preventDefault();scrollTo(0,0)}
  else if(target!=='home')positions.delete(target);
  if(target==='home')positions.delete('home')
  return
 }
 if(!action){if(showMenu())menu(false);return}
 const a=action.dataset.action,n=action.dataset.id;
 if(a==='menu'){menu(!showMenu());if(showMenu())$('nav a').focus({preventScroll:true});return}
 if(showMenu())menu(false);
 if(a==='top'){scrollTo(0,0);$('.brand').focus({preventScroll:true})}
 if(a==='show'||a==='hide')times(a==='show');
 if(a==='filter'){filter=+n;changeGroup(a,n,catalog)}
 if(a==='path'){route=+n;changeGroup(a,n,contacts)}
 if(a==='collection'){collection=+n;changeGroup(a,n,gallery)}
 if(a==='thumb'){slide=+n;changeGroup(a,n,gallery)}
 if(a==='view')view(+n);
 if(a==='close')dialog.close();
 if(a==='prev')rotate(-1);
 if(a==='next')rotate(1);
 if(a==='date'||a==='month')refreshDates(curKind,a==='date'?n:nextDate(curKind,'2027-'+pad(n)),'.days [aria-pressed=true]');
 if(a==='more'||a==='less'){
  qty=Math.min(current.left,Math.max(1,qty+(a==='more'?1:-1)));
  $('#qty').value=qty;$('#price').value=money(qty*current.course.price);
  $('[data-action=less]').disabled=qty<=1;
  $('[data-action=more]').disabled=qty>=current.left
 }
});
document.addEventListener('change',e=>{
 if(e.target.id==='course'){
  const kind=e.target.value, list=selected(kind);
  const next=list.some(s=>s.date===curDate&&s.left)?curDate:nextDate(kind,curDate.slice(0,7));
  refreshDates(kind,next,'#course')
 }
});
document.addEventListener('submit',e=>{
 if(e.target.id!=='reserve')return;
 e.preventDefault();
 receipt={s:current,count:qty};
 e.target.reset();
 location.hash='done'
});
document.addEventListener('keydown',e=>{
 if(dialog.open){
  if(e.key==='ArrowRight')rotate(1);
  if(e.key==='ArrowLeft')rotate(-1);
  return
 }
 if(e.key==='Escape'){
  if(showMenu()){menu(false);$('.menu').focus()}
  else if(page==='home'&&homeOpen)times(false)
 }
});
dialog.addEventListener('close',()=>{
 if(page!=='gallery'||$('.plate')?.dataset.id===String(slide))return;
 const y=scrollY;main.innerHTML=gallery();$('.plate').focus({preventScroll:true});scrollTo(0,y)
});
document.addEventListener('focusin',e=>{
 if(showMenu()&&!e.target.closest('header'))menu(false)
});
function spin(el){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let center,angle,last,speed=0,offset=0,frame;
 const polar=e=>Math.atan2(e.clientY-center.y,e.clientX-center.x);
 function coast(){
  offset+=speed;speed*=.955;
  el.style.setProperty('--turn',offset+'rad');
  if(Math.abs(speed)>.0005)frame=requestAnimationFrame(coast)
 }
 el.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  cancelAnimationFrame(frame);speed=0;
  const r=el.parentNode.getBoundingClientRect();
  center={x:r.left+r.width/2,y:r.top+r.height/2};
  angle=polar(e);last=e.timeStamp;el.setPointerCapture(e.pointerId)
 };
 el.onpointermove=e=>{
  if(!el.hasPointerCapture(e.pointerId))return;
  const a=polar(e),delta=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
  offset+=delta;speed=Math.max(-.18,Math.min(.18,delta*16/Math.max(8,e.timeStamp-last)));
  angle=a;last=e.timeStamp;el.style.setProperty('--turn',offset+'rad')
 };
 el.onlostpointercapture=e=>{if(e.timeStamp-last<120)coast()}
}
if('scrollRestoration'in history)history.scrollRestoration='manual';
window.addEventListener('hashchange',render);
window.addEventListener('resize',()=>{if(innerWidth>1020&&showMenu())menu(false)});
render();
