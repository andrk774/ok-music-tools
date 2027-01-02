const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
// Original silence fixture, not a downloaded track.
function silence(){const n=16000,b=Buffer.alloc(44+n);b.write('RIFF');b.writeUInt32LE(n+36,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n,40);return b;}
(async()=>{const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});try{
 const page=await browser.newPage(),exceptions=[],external=[];page.on('pageerror',e=>exceptions.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
 await page.goto(pathToFileURL(path.join(__dirname,'local-library.html')).href);
 const files=[{name:'own silence.wav',mimeType:'audio/wav',buffer:silence()},{name:'broken.txt',mimeType:'text/plain',buffer:Buffer.from('<script>alert(1)</script>')}];
 await page.setInputFiles('#files',files);await page.click('#select-visible');await page.click('#enqueue');
 assert.equal(await page.locator('#queue li').count(),2);assert.equal(await page.locator('#player').getAttribute('src'),null);
 await page.fill('#filter','broken');assert.equal(await page.locator('#library input:checked').count(),1);await page.fill('#filter','');assert.equal(await page.locator('#library input:checked').count(),2);
 await page.locator('#queue button').nth(1).click();await page.locator('#queue .error').waitFor();
 assert.equal(await page.locator('#library input:checked').count(),2);assert.equal(await page.locator('#queue li').count(),2);
 await page.evaluate(()=>document.getElementById('player').muted=true);await page.locator('#queue button').first().click();
 await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
 assert.equal(await page.locator('#queue .error').count(),1);
 await page.click('#clear-selection');assert.equal(await page.locator('#queue li').count(),2);
 await page.click('#stop');assert.equal(await page.locator('#player').getAttribute('src'),null);
 await page.click('#select-visible');const selection=await page.evaluate(()=>JSON.parse(localStorage.getItem('local-library.v1')).selected);assert.equal(selection.length,2);
 await page.reload();assert.equal(await page.locator('#queue li').count(),0);
 // Browser file selection uses a new timestamp; make it match the saved metadata to test re-selection.
 await page.evaluate(saved=>{const own=new File(['x'],'metadata-only.txt',{lastModified:123});const dt=new DataTransfer();dt.items.add(own);document.querySelector('#files').files=dt.files;localStorage.setItem('local-library.v1',JSON.stringify({selected:[JSON.stringify([own.name,own.size,own.lastModified])],positions:[]}));},selection);
 await page.reload();await page.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File(['x'],'metadata-only.txt',{lastModified:123}));document.querySelector('#files').files=dt.files;document.querySelector('#files').dispatchEvent(new Event('change'));});
 assert.equal(await page.locator('#library input:checked').count(),1);
 // Same metadata, different bytes. Preserve positions and selection even in reverse order.
 const choose = async contents => {
   await page.evaluate(values => {
     const input = document.querySelector('#files'), dt = new DataTransfer();
     values.forEach(value => dt.items.add(new File([value], 'same.wav', {lastModified:42})));
     input.files = dt.files;
     input.dispatchEvent(new Event('change'));
   }, contents);
   await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('В медиатеке'));
 };
 // A second import can promote the playing file's ID before metadata arrives.
 for (const event of ['ended','error']) {
   await page.evaluate(() => {
     const id = JSON.stringify(['same.wav',3,42]);
     localStorage.setItem('local-library.v1',JSON.stringify({selected:[id],positions:[[id,17]]}));
   });
   await page.reload();
   await choose(['one']);
   await page.click('#enqueue');
   await page.evaluate(() => {
     const player = document.getElementById('player');
     // Prevent the browser's decoder from racing our delayed media events.
     Object.defineProperty(player,'src',{value:'',writable:true});
     Object.defineProperty(player,'duration',{value:99});
     Object.defineProperty(player,'currentTime',{value:0,writable:true});
     player.play = () => Promise.resolve();
   });
   await page.click('#queue button');
   await choose(['two']);
   assert.equal(await page.locator('#library input').count(),2);
   assert.equal(await page.evaluate(() => {
     const player = document.getElementById('player');
     player.dispatchEvent(new Event('loadedmetadata'));
     return player.currentTime;
   }),17);
   await page.locator('#player').dispatchEvent(event);
   if (event === 'ended') {
     assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('local-library.v1')).positions),[]);
   } else {
     assert.equal(await page.locator('#queue .error').count(),1);
     assert.equal(await page.locator('#library li:first-child .error').count(),1);
   }
   await page.click('#stop');
 }
 await page.evaluate(() => localStorage.removeItem('local-library.v1'));
 await page.reload();
 await page.click('#clear-selection');
 await choose(['one']);
 await page.click('#select-visible');
 await page.click('#enqueue');
 await choose(['two','one']);
 assert.equal(await page.locator('#library input').count(),2);
 assert.equal(await page.locator('#queue li').count(),1);
 assert.equal(await page.locator('#library input:checked').count(),1);
 const firstId=await page.evaluate(()=>JSON.parse(localStorage.getItem('local-library.v1')).selected[0]);
 await page.click('#select-visible');
 await page.evaluate(firstId => {
   const key = 'local-library.v1', data = JSON.parse(localStorage.getItem(key));
   if (data.selected.length !== 2 || !data.selected.includes(firstId)) throw Error('missing track ID');
   data.positions = data.selected.map(id => [id, id === firstId ? 5 : 18]);
   data.selected = [firstId];
   localStorage.setItem(key, JSON.stringify(data));
 },firstId);
 await page.reload();
 await choose(['two','one']);
 assert.deepEqual(await page.locator('#library input').evaluateAll(nodes=>nodes.map(n=>n.checked)),[false,true]);
 await page.click('#select-visible');
 await page.click('#enqueue');
 await page.evaluate(() => {
   const player=document.getElementById('player');
   player.play = () => Promise.resolve();
   Object.defineProperty(player, 'duration', {value:99});
   Object.defineProperty(player, 'currentTime', {value:0, writable:true});
   for (const [i,position] of [18,5].entries()) {
     document.querySelectorAll('#queue button')[i].click();
     player.onloadedmetadata();
     if (player.currentTime !== position) throw Error('position mismatch');
   }
 });
 await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('quota');};});await page.click('#clear-selection');assert.match(await page.innerText('#status'),/сохранить/);
 assert.deepEqual(exceptions,[]);assert.deepEqual(external,[]);console.log('PASS: local-only files, independent selection/queue/player, per-file errors, filtering, metadata restore and quota failure; no external requests.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
