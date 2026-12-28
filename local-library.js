'use strict';
(() => {
  const $=id=>document.getElementById(id),library=new Map(),errors=new Map();
  const player=$('player'),key='local-library.v1';
  let selected=new Set(),positions=new Map(),queue=[],active=null,generation=0,lastSaved=0;
  function tell(message){$('status').textContent=message;}
  try {
    const stored=JSON.parse(localStorage.getItem(key)||'null');
    if(Array.isArray(stored?.selected))selected=new Set(stored.selected.filter(x=>typeof x==='string'&&x.length<2000).slice(0,1000));
    if(Array.isArray(stored?.positions))positions=new Map(stored.positions.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&x[0].length<2000&&Number.isFinite(x[1])&&x[1]>=0).slice(0,200));
  } catch {}
  const idFor=f=>JSON.stringify([f.name,f.size,f.lastModified]);
  function persist(){try{localStorage.setItem(key,JSON.stringify({selected:[...selected].slice(0,1000),positions:[...positions].slice(-200)}));}catch{tell('Выбор действует в этой вкладке; сохранить его в браузере не удалось.');}}
  function remember(force=false){if(!active||!Number.isFinite(player.currentTime)||!Number.isFinite(player.duration)||player.duration<=0)return;if(!force&&Date.now()-lastSaved<3000)return;lastSaved=Date.now();positions.delete(active.id);positions.set(active.id,player.currentTime);while(positions.size>200)positions.delete(positions.keys().next().value);persist();}
  function close(){generation++;remember(true);player.onloadedmetadata=player.onerror=player.onended=null;player.pause();player.removeAttribute('src');player.load();if(active)URL.revokeObjectURL(active.url);active=null;$('now').textContent='Проигрыватель';}
  function matching(){const text=$('filter').value.toLocaleLowerCase();return [...library].filter(([,f])=>f.name.toLocaleLowerCase().includes(text));}
  function render(){
    $('library').replaceChildren();
    const shown=matching();
    for(const [id,file] of shown){const row=document.createElement('li'),label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=selected.has(id);check.onchange=()=>{if(check.checked)selected.add(id);else selected.delete(id);persist();};label.append(check,document.createTextNode(file.name));row.append(label);const details=document.createElement('small');details.textContent=(file.size/1048576).toFixed(2)+' МБ';row.append(details);if(errors.has(id)){const e=document.createElement('p');e.className='error';e.textContent=errors.get(id);row.append(e);}$('library').append(row);}
    if(!shown.length){const empty=document.createElement('li');empty.textContent=library.size?'Нет совпадений. Выбор остальных файлов сохранён.':'Добавьте файлы с компьютера.';$('library').append(empty);}
  }
  function renderQueue(){
    $('queue').replaceChildren();
    queue.forEach((id,i)=>{const file=library.get(id),row=document.createElement('li'),play=document.createElement('button');play.textContent='Открыть '+(i+1);play.setAttribute('aria-label','Воспроизвести '+file.name);play.onclick=()=>open(id);row.append(play,document.createTextNode(file.name));if(errors.has(id)){const error=document.createElement('p');error.className='error';error.textContent=errors.get(id);row.append(error);}$('queue').append(row);});
  }
  function open(id){
    const file=library.get(id);if(!file)return;close();const token=generation;
    try{active={id,url:URL.createObjectURL(file)};}catch{errors.set(id,'Не удалось открыть локальный файл. Выберите его снова.');render();renderQueue();return;}
    $('now').textContent=file.name;errors.delete(id);
    function fail(){if(token!==generation)return;errors.set(id,'Файл повреждён или формат не поддерживается этим браузером. Другие файлы остаются в очереди.');render();renderQueue();tell('Не удалось открыть '+file.name);}
    player.onerror=fail;
    player.onloadedmetadata=()=>{if(token!==generation)return;const t=positions.get(id);if(Number.isFinite(t)&&Number.isFinite(player.duration)&&t<player.duration-1)player.currentTime=t;};
    player.onended=()=>{if(token!==generation)return;positions.delete(id);persist();tell('Воспроизведение завершено. Следующий файл можно открыть в очереди.');};
    player.src=active.url;render();renderQueue();tell('Открываем '+file.name);
    const promise=player.play();if(promise?.catch)promise.catch(error=>{if(token!==generation)return;if(error.name==='NotAllowedError')tell('Нажмите ▶ в проигрывателе.');else fail();});
  }
  $('files').onchange=event=>{const files=[...event.target.files];for(const file of files){if(library.size>=1000&&!library.has(idFor(file)))break;library.set(idFor(file),file);}render();tell('В медиатеке '+library.size+' файлов. Лимит этой вкладки — 1000.');event.target.value='';};
  $('filter').oninput=render;
  $('select-visible').onclick=()=>{matching().forEach(([id])=>selected.add(id));persist();render();};
  $('clear-selection').onclick=()=>{selected.clear();persist();render();};
  $('enqueue').onclick=()=>{queue=[...library.keys()].filter(id=>selected.has(id));renderQueue();tell('В очереди '+queue.length+' файлов. Проигрыватель управляется отдельно.');};
  $('stop').onclick=close;
  player.addEventListener('timeupdate',()=>remember());player.addEventListener('pause',()=>remember(true));
  window.addEventListener('pagehide',close);render();
})();
