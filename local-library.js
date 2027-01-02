'use strict';
(() => {
  const $=id=>document.getElementById(id),errors=new Map();
  let library=new Map();
  const player=$('player'),key='local-library.v1';
  let selected=new Set(),positions=new Map(),queue=[],active=null,generation=0,lastSaved=0;
  function tell(message){$('status').textContent=message;}
  try {
    const stored=JSON.parse(localStorage.getItem(key)||'null');
    if(Array.isArray(stored?.selected))selected=new Set(stored.selected.filter(x=>typeof x==='string'&&x.length<2000).slice(0,1000));
    if(Array.isArray(stored?.positions))positions=new Map(stored.positions.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&x[0].length<2000&&Number.isFinite(x[1])&&x[1]>=0).slice(0,200));
  } catch {}
  const idFor=f=>JSON.stringify([f.name,f.size,f.lastModified]);
  // Preserve legacy metadata IDs unless two files actually share them.
  // A newline cannot occur literally inside a JSON-encoded metadata ID.
  const split = new Set([...selected,...positions.keys()]
    .filter(id=>id.includes('\n')).map(id=>id.split('\n')[0]));
  async function contentId(key,file){
    // Bound memory even for large videos. Keep the chunk size stable on reload.
    const step=4*1024*1024;
    let hash=new Uint8Array();
    for(let offset=0;offset<file.size;offset+=step){
      const bytes=await file.slice(offset,offset+step).arrayBuffer();
      const block=new Uint8Array(hash.length+bytes.byteLength);
      block.set(hash);
      block.set(new Uint8Array(bytes),hash.length);
      hash=new Uint8Array(await crypto.subtle.digest('SHA-256',block));
    }
    return key+'\n'+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
  }
  function promote(oldId,newId){
    // Keep the original row order and the currently playing file.
    library=new Map([...library].map(([id,f])=>[id===oldId?newId:id,f]));
    if(selected.delete(oldId))selected.add(newId);
    for(const map of [positions,errors]){
      if(map.has(oldId)){
        map.set(newId,map.get(oldId));
        map.delete(oldId);
      }
    }
    if(active?.id===oldId)active.id=newId;
    queue=queue.map(id=>id===oldId?newId:id);
    split.add(oldId);
    persist();
    render();
    renderQueue();
  }
  async function addFile(file){
    const key=idFor(file), previous=library.get(key);
    if(previous===file)return;
    let id=key;
    if(previous||split.has(key)){
      id=await contentId(key,file);
      if(previous){
        const previousId=await contentId(key,previous);
        if(previousId===id)return;
        promote(key,previousId);
      }
    }
    if(!library.has(id))library.set(id,file);
  }
  function displayName(id,file){
    return id.includes('\n') ? file.name+' · '+id.slice(-8) : file.name;
  }
  function persist(){try{localStorage.setItem(key,JSON.stringify({selected:[...selected].slice(0,1000),positions:[...positions].slice(-200)}));}catch{tell('Выбор действует в этой вкладке; сохранить его в браузере не удалось.');}}
  function remember(force=false){if(!active||!Number.isFinite(player.currentTime)||!Number.isFinite(player.duration)||player.duration<=0)return;if(!force&&Date.now()-lastSaved<3000)return;lastSaved=Date.now();positions.delete(active.id);positions.set(active.id,player.currentTime);while(positions.size>200)positions.delete(positions.keys().next().value);persist();}
  function close(){generation++;remember(true);player.onloadedmetadata=player.onerror=player.onended=null;player.pause();player.removeAttribute('src');player.load();if(active)URL.revokeObjectURL(active.url);active=null;$('now').textContent='Проигрыватель';}
  function matching(){const text=$('filter').value.toLocaleLowerCase();return [...library].filter(([,f])=>f.name.toLocaleLowerCase().includes(text));}
  function render(){
    $('library').replaceChildren();
    const shown=matching();
    for(const [id,file] of shown){const row=document.createElement('li'),label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=selected.has(id);check.onchange=()=>{if(check.checked)selected.add(id);else selected.delete(id);persist();};label.append(check,document.createTextNode(displayName(id,file)));row.append(label);const details=document.createElement('small');details.textContent=(file.size/1048576).toFixed(2)+' МБ';row.append(details);if(errors.has(id)){const e=document.createElement('p');e.className='error';e.textContent=errors.get(id);row.append(e);}$('library').append(row);}
    if(!shown.length){const empty=document.createElement('li');empty.textContent=library.size?'Нет совпадений. Выбор остальных файлов сохранён.':'Добавьте файлы с компьютера.';$('library').append(empty);}
  }
  function renderQueue(){
    $('queue').replaceChildren();
    queue.forEach((id,i)=>{const file=library.get(id),row=document.createElement('li'),play=document.createElement('button');play.textContent='Открыть '+(i+1);play.setAttribute('aria-label','Воспроизвести '+displayName(id,file));play.onclick=()=>open(id);row.append(play,document.createTextNode(displayName(id,file)));if(errors.has(id)){const error=document.createElement('p');error.className='error';error.textContent=errors.get(id);row.append(error);}$('queue').append(row);});
  }
  function open(id){
    const file=library.get(id);if(!file)return;close();const token=generation;
    try{active={id,url:URL.createObjectURL(file)};}catch{errors.set(id,'Не удалось открыть локальный файл. Выберите его снова.');render();renderQueue();return;}
    $('now').textContent=displayName(id,file);errors.delete(id);
    // An import can promote the active ID while the decoder is still loading.
    function fail(){if(token!==generation)return;errors.set(active.id,'Файл повреждён или формат не поддерживается этим браузером. Другие файлы остаются в очереди.');render();renderQueue();tell('Не удалось открыть '+file.name);}
    player.onerror=fail;
    player.onloadedmetadata=()=>{if(token!==generation)return;const t=positions.get(active.id);if(Number.isFinite(t)&&Number.isFinite(player.duration)&&t<player.duration-1)player.currentTime=t;};
    player.onended=()=>{if(token!==generation)return;positions.delete(active.id);persist();tell('Воспроизведение завершено. Следующий файл можно открыть в очереди.');};
    player.src=active.url;render();renderQueue();tell('Открываем '+file.name);
    const promise=player.play();if(promise?.catch)promise.catch(error=>{if(token!==generation)return;if(error.name==='NotAllowedError')tell('Нажмите ▶ в проигрывателе.');else fail();});
  }
  $('files').onchange=async event=>{
    const input=event.target, files=[...input.files];
    input.value='';
    input.disabled=true;
    tell('Добавляем файлы…');
    let failed=0;
    try{
      for(const file of files){
        if(library.size>=1000)break;
        try{await addFile(file);}catch{failed++;}
      }
    }finally{
      input.disabled=false;
      render();
      tell('В медиатеке '+library.size+' файлов. Лимит этой вкладки — 1000.'+
        (failed?' Не удалось сравнить файлов: '+failed+'. Повторите выбор.':''));
    }
  };
  $('filter').oninput=render;
  $('select-visible').onclick=()=>{matching().forEach(([id])=>selected.add(id));persist();render();};
  $('clear-selection').onclick=()=>{selected.clear();persist();render();};
  $('enqueue').onclick=()=>{queue=[...library.keys()].filter(id=>selected.has(id));renderQueue();tell('В очереди '+queue.length+' файлов. Проигрыватель управляется отдельно.');};
  $('stop').onclick=close;
  player.addEventListener('timeupdate',()=>remember());player.addEventListener('pause',()=>remember(true));
  window.addEventListener('pagehide',close);render();
})();
