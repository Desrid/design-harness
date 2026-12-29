// Text stays editable. The model accepts only a valid local date, never a UTC conversion.
function fieldDate(text){
  const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text.trim())
  if(!m)return ''
  const [,d,b,y]=m,t=new Date(+y,b-1,+d)
  return +y>=1000&&t.getFullYear()===+y&&t.getMonth()+1===+b&&t.getDate()===+d?y+'-'+b+'-'+d:''
}
function fieldInteger(text,max){
  const raw=String(text).trim().replace(/[\u00a0\u202f ]/g,'')
  return /^\d+$/.test(raw)&&Number.isSafeInteger(+raw)&&+raw>=1&&+raw<=max?+raw:null
}
function installFieldUI(){
  let tip,target,timer
  const clamp=(n,max)=>Math.max(8,Math.min(n,max-8))
  function hideTip(){clearTimeout(timer);tip?.remove();tip=null;target=null}
  function hint(e){
    const el=e.target.closest('[data-tip]')
    if(!el||target===el||el.disabled)return
    hideTip();target=el
    timer=setTimeout(()=>{
      if(!el.isConnected||!el.dataset.tip)return
      tip=document.createElement('div');tip.className='dd-tip';tip.setAttribute('role','tooltip')
      tip.textContent=el.dataset.tip;document.body.append(tip)
      const r=el.getBoundingClientRect()
      tip.style.left=clamp(r.left+(r.width-tip.offsetWidth)/2,document.documentElement.clientWidth-tip.offsetWidth)+'px'
      tip.style.top=(r.bottom+tip.offsetHeight+14<innerHeight?r.bottom+6:r.top-tip.offsetHeight-6)+'px'
    },400)
  }
  document.addEventListener('pointerover',hint)
  document.addEventListener('pointerout',e=>{if(target&&!target.contains(e.relatedTarget))hideTip()})
  document.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))hint(e)})
  document.addEventListener('focusout',hideTip)
  document.addEventListener('pointerdown',hideTip,true)
  document.addEventListener('input',e=>{
    const t=e.target
    if(t.type==='range')t.style.setProperty('--level',100*(+t.value-Number(t.min))/(Number(t.max)-Number(t.min))+'%')
  },true)
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip()},true)
  window.addEventListener('blur',hideTip)
  document.addEventListener('scroll',hideTip,true)
}

function installCalendar(){
  let popup,anchor,field,cursor
  const clamp=(n,max)=>Math.max(8,Math.min(n,max-8))
  const pad=x=>String(x).padStart(2,'0')
  const iso=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
  const short=d=>d.split('-').reverse().join('.')
  const label=d=>d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'})
  const arrow=path=>'<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="'+path+'" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  function position(){
    if(!popup)return
    if(!anchor.isConnected)return close()
    const r=field.getBoundingClientRect(),width=document.documentElement.clientWidth,h=popup.offsetHeight,w=popup.offsetWidth
    let x=r.left,y=r.bottom+6
    if(y+h>innerHeight-8){
      if(r.top>=h+14)y=r.top-6-h
      else if(r.left>w+14||width-r.right>w+14){
        x=r.left>w+14?r.left-w-6:r.right+6
        y=r.top+(r.height-h)/2
      }else y=r.top>innerHeight-r.bottom?r.top-6-h:y
    }
    popup.style.left=clamp(x,width-w)+'px'
    popup.style.top=clamp(y,innerHeight-h)+'px'
  }
  function close(focus=false){
    if(!popup)return
    popup.remove();popup=null
    anchor.setAttribute('aria-expanded','false')
    anchor.removeAttribute('aria-controls')
    if(focus&&anchor.isConnected)anchor.focus({preventScroll:true})
  }
  function render(focus){
    const y=cursor.getFullYear(),m=cursor.getMonth()
    const first=(new Date(y,m,1).getDay()+6)%7,selected=fieldDate(field.value),today=iso(new Date())
    let title=cursor.toLocaleDateString('ru-RU',{month:'long'})
    title=title[0].toUpperCase()+title.slice(1)+' '+y
    popup.innerHTML='<div class="dd-month"><strong aria-live="polite">'+title+'</strong>'+
      '<button type="button" data-shift="-1" aria-label="Предыдущий месяц">'+arrow('M10 3 5 8l5 5')+'</button>'+
      '<button type="button" data-shift="1" aria-label="Следующий месяц">'+arrow('M6 3l5 5-5 5')+'</button></div>'+
      '<div class="dd-week">'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>'<span>'+d+'</span>').join('')+
      Array.from({length:42},(_,i)=>{
        const date=new Date(y,m,i-first+1),key=iso(date)
        return '<button type="button" class="'+(date.getMonth()===m?'':'dd-out')+'" data-day="'+key+'" aria-label="'+label(date)+'" tabindex="'+(key===iso(cursor)?0:-1)+'" aria-pressed="'+(key===selected)+'"'+(key===today?' aria-current="date"':'')+(date.getFullYear()<1000||date.getFullYear()>9999?' disabled':'')+'>'+date.getDate()+'</button>'
      }).join('')+'</div><div class="dd-actions"><button type="button" data-day="">Очистить</button><button type="button" data-day="'+today+'">Сегодня</button></div>'
    position()
    popup.querySelector(focus||'[tabindex="0"]').focus({preventScroll:true})
  }
  function shift(n,focus){
    const day=cursor.getDate(),d=new Date(cursor.getFullYear(),cursor.getMonth()+n,1)
    if(d.getFullYear()<1000||d.getFullYear()>9999)return
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
    cursor=d;render(focus)
  }
  function open(el){
    close()
    anchor=el;field=document.getElementById(el.dataset.calendar)
    const value=fieldDate(field.value)
    cursor=value?new Date(value+'T12:00:00'):new Date()
    popup=document.createElement('div')
    popup.className='dd-cal';popup.id=field.id+'-panel'
    popup.setAttribute('role','dialog')
    popup.setAttribute('aria-label',el.getAttribute('aria-label'))
    document.body.append(popup)
    el.setAttribute('aria-expanded','true');el.setAttribute('aria-controls',popup.id)
    render()
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.hasAttribute('data-calendar')){
      e.preventDefault();e.stopImmediatePropagation()
      return popup&&b===anchor?close(true):open(b)
    }
    if(!popup?.contains(b))return
    e.stopImmediatePropagation()
    if(b.dataset.shift)return shift(+b.dataset.shift,'[data-shift="'+b.dataset.shift+'"]')
    if(b.hasAttribute('data-day')){
      field.value=short(b.dataset.day)
      field.dispatchEvent(new Event('input',{bubbles:true}))
      field.dispatchEvent(new Event('change',{bubbles:true}))
      close(true)
    }
  },true)
  document.addEventListener('keydown',e=>{
    if(e.target.matches('input[data-date]')&&((e.altKey&&e.key==='ArrowDown')||e.key==='F4')){
      e.preventDefault();e.stopImmediatePropagation()
      return open(e.target.closest('.dd-date').querySelector('[data-calendar]'))
    }
    if(!popup)return
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();return close(true)}
    if(e.key==='Tab'){
      const items=[...popup.querySelectorAll('button:not([tabindex="-1"])')]
      if(e.target===items[e.shiftKey?0:items.length-1])close(true)
      return
    }
    if(!e.target.matches('.dd-week button'))return
    const weekday=(cursor.getDay()+6)%7
    const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday}[e.key]
    if(typeof n==='number'){
      e.preventDefault()
      const d=new Date(cursor);d.setDate(d.getDate()+n)
      if(d.getFullYear()>=1000&&d.getFullYear()<=9999){cursor=d;render()}
    }else if(['PageUp','PageDown'].includes(e.key)){
      e.preventDefault();shift((e.key==='PageUp'?-1:1)*(e.shiftKey?12:1))
    }
  },true)
  const outside=e=>{if(popup&&!popup.contains(e.target)&&!anchor.contains(e.target))close()}
  document.addEventListener('pointerdown',outside,true)
  document.addEventListener('focusin',outside,true)
  window.addEventListener('blur',()=>close())
  window.addEventListener('resize',position)
  document.addEventListener('scroll',position,true)
}
