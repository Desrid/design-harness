// Standalone single-choice control. The popup lives outside clipped/scrolling panels.
function createChoiceControls(onChange){
  const options=new Map()
  const safe=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
  const icon=d=>'<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>'
  let current=null,menu=null,index=-1,search='',last=0
  function render(id,label,items,i){
    options.set(id,{label,items,i})
    return '<button type="button" class="dd-choice" id="'+id+'" role="combobox" aria-label="'+safe(label)+'" aria-haspopup="listbox" aria-expanded="false"><span>'+safe(items[i])+'</span>'+icon('M3.5 6 8 10.5 12.5 6')+'</button>'
  }
  function close(focus=false){
    if(!current)return
    const old=current
    old.setAttribute('aria-expanded','false')
    old.removeAttribute('aria-controls')
    old.removeAttribute('aria-activedescendant')
    menu.remove()
    current=null;menu=null;search=''
    if(focus&&old.isConnected)old.focus({preventScroll:true})
  }
  function position(){
    if(!current)return
    if(!current.isConnected)return close()
    const r=current.getBoundingClientRect(),width=document.documentElement.clientWidth
    const below=innerHeight-r.bottom-14,above=r.top-14,up=below<menu.scrollHeight+2&&above>below
    menu.style.minWidth=Math.min(r.width,width-16)+'px'
    menu.style.maxWidth=width-16+'px'
    menu.style.maxHeight=Math.max(0,up?above:below)+'px'
    menu.style.left=Math.max(8,Math.min(r.left,width-8-menu.offsetWidth))+'px'
    menu.style.top=(up?r.top-6-menu.offsetHeight:r.bottom+6)+'px'
  }
  function move(i){
    const rows=menu.children
    index=Math.max(0,Math.min(i,rows.length-1))
    for(const row of rows)row.classList.toggle('dd-active',row===rows[index])
    const row=rows[index]
    current.setAttribute('aria-activedescendant',row.id)
    if(row.offsetTop<menu.scrollTop+6)menu.scrollTop=row.offsetTop-6
    if(row.offsetTop+row.offsetHeight>menu.scrollTop+menu.clientHeight-6)
      menu.scrollTop=row.offsetTop+row.offsetHeight-menu.clientHeight+6
  }
  function open(el){
    close()
    current=el
    const {label,items,i}=options.get(el.id)
    menu=document.createElement('div')
    menu.className='dd-pop'
    menu.id=el.id+'-choices'
    menu.setAttribute('role','listbox')
    menu.setAttribute('aria-label',label)
    menu.innerHTML=items.map((value,j)=>'<div id="'+menu.id+'-'+j+'" role="option" aria-selected="'+(i===j)+'" data-pos="'+j+'"><span>'+safe(value)+'</span>'+(i===j?icon('M2.8 8.3 6.3 11.6 13 4.7'):'')+'</div>').join('')
    document.body.append(menu)
    el.setAttribute('aria-expanded','true')
    el.setAttribute('aria-controls',menu.id)
    el.focus({preventScroll:true})
    position();move(i)
  }
  function choose(i){
    const id=current.id,previous=options.get(id).i
    current.querySelector('span').textContent=options.get(id).items[i]
    options.get(id).i=i
    close(true)
    if(i===previous)return
    onChange(id,i)
    document.getElementById(id)?.focus({preventScroll:true})
  }
  document.addEventListener('pointerdown',e=>{
    if(!current)return
    if(menu.contains(e.target)){if(e.pointerType==='mouse')e.preventDefault();return}
    if(!current.contains(e.target))close()
  },true)
  document.addEventListener('click',e=>{
    const row=e.target.closest('.dd-pop [role=option]'),el=e.target.closest('button.dd-choice')
    if(!el&&!row)return
    e.preventDefault();e.stopImmediatePropagation()
    if(row&&menu?.contains(row))choose(+row.dataset.pos)
    else if(el)el===current?close(true):open(el)
  },true)
  document.addEventListener('keydown',e=>{
    const el=e.target.closest('button.dd-choice')
    if(!el)return
    const key=e.key
    if(key==='Tab'){close();return}
    if(key==='Escape'&&!current)return
    const letter=key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&key!==' '
    if(!letter&&!['Enter',' ','Escape','ArrowDown','ArrowUp','Home','End'].includes(key))return
    e.preventDefault();e.stopImmediatePropagation()
    if(key==='Escape')return close(true)
    if(current&&(key==='Enter'||key===' '))return choose(index)
    const wasOpen=!!current
    if(!current)open(el)
    if(key==='Home')move(0)
    if(key==='End')move(menu.children.length-1)
    if(wasOpen&&key==='ArrowDown')move(index+1)
    if(wasOpen&&key==='ArrowUp')move(index-1)
    if(letter){
      const now=Date.now();search=(now-last>700?'':search)+key.toLocaleLowerCase();last=now
      const i=options.get(el.id).items.findIndex(v=>String(v).toLocaleLowerCase().startsWith(search))
      if(i>=0)move(i)
    }
  },true)
  window.addEventListener('resize',position)
  document.addEventListener('scroll',e=>{if(menu&&e.target!==menu)position()},true)
  document.addEventListener('focusin',e=>{if(current&&!current.contains(e.target)&&!menu.contains(e.target))close()},true)
  window.addEventListener('blur',()=>close())
  return render
}
