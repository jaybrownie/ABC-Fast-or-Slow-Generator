const $=id=>document.getElementById(id), alphabet=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];let s={used:[],phase:'ready',letter:'',duration:60,left:60,deadline:0,muted:false},angle=0,frame=0,token=0,installEvent;try{let saved=JSON.parse(localStorage.getItem('abs-game'));if(saved&&Array.isArray(saved.used)){s={...s,...saved};if(s.phase==='spinning')s.phase='ready';if(s.phase==='announcing')s.phase=remaining().length?'done':'ended';if(s.phase==='running'){s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left)s.phase=remaining().length?'done':'ended';}}}catch{}function save(){try{localStorage.setItem('abs-game',JSON.stringify(s))}catch{}}function remaining(){return alphabet.filter(x=>!s.used.includes(x))}function draw(a=angle){let c=$('wheel').getContext('2d'),ls=remaining(),n=ls.length;c.clearRect(0,0,600,600);if(!n){c.fillStyle='#294b7c';c.beginPath();c.arc(300,300,285,0,Math.PI*2);c.fill();return}let step=2*Math.PI/n;ls.forEach((l,i)=>{let start=a+i*step;c.beginPath();c.moveTo(300,300);c.arc(300,300,285,start,start+step);c.closePath();c.fillStyle=['#2365a8','#427fc4','#684db1','#167e83','#a34d79'][i%5];c.fill();c.strokeStyle='#15284b';c.lineWidth=2;c.stroke();c.save();c.translate(300,300);c.rotate(start+step/2);c.fillStyle='white';c.font='bold 32px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(l,240,0);c.restore()});c.beginPath();c.arc(300,300,38,0,Math.PI*2);c.fillStyle='#ffd166';c.fill()}
let audioContext, activeRun=0, pendingDone=null, sources=[], audioBuffers=new Map();

// The ratchet click is synthesized locally: no audio downloads or speech engine needed.
let wheelClickBuffer, wheelClackBuffer, wheelNodes=new Set(), lastWheelClick=-Infinity;
function makeWheelClick(settle=false){
  const sr=audioContext.sampleRate, duration=settle?0.045:0.024;
  const buffer=audioContext.createBuffer(1,Math.ceil(sr*duration),sr), data=buffer.getChannelData(0);
  let previous=0, seed=743;
  for(let i=0;i<data.length;i++){
    const t=i/sr;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=(seed/4294967296)*2-1, sharp=noise-previous*.7;previous=noise;
    const attack=Math.min(1,t/.0008), decay=Math.exp(-t/(settle?.009:.0038));
    const body=Math.sin(2*Math.PI*(settle?740:1250)*t)*Math.exp(-t/(settle?.014:.004));
    data[i]=attack*(sharp*.20*decay+body*.18);
  }
  return buffer
}
function stopWheelAudio(){
  for(const node of wheelNodes){try{node.stop()}catch(e){}}
  wheelNodes.clear();lastWheelClick=-Infinity;
}
function wheelClick(settle=false){
  if(s.muted||!audioContext||audioContext.state!=='running')return;
  const now=audioContext.currentTime;
  if(!settle&&now-lastWheelClick<.024)return;
  try{
    const node=audioContext.createBufferSource();
    if(settle){wheelClackBuffer??=makeWheelClick(true);node.buffer=wheelClackBuffer}
    else{wheelClickBuffer??=makeWheelClick();node.buffer=wheelClickBuffer}
    node.connect(audioContext.destination);wheelNodes.add(node);
    node.onended=()=>{wheelNodes.delete(node);try{node.disconnect()}catch(e){}};
    node.start();lastWheelClick=now;
  }catch(e){}
}

function audioStatus(text){const el=$('soundStatus');if(el)el.textContent=text}
function unlockAudio(){
  if(s.muted)return;
  try{
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)return;
    if(!audioContext)audioContext=new Context();
    if(audioContext.state!=='running')audioContext.resume().catch(()=>{});
    // A silent buffer started within the tap unlocks iOS Web Audio.
    const node=audioContext.createBufferSource();
    node.buffer=audioContext.createBuffer(1,1,audioContext.sampleRate);
    node.connect(audioContext.destination);node.start();
  }catch(e){}
}
function stopSources(){for(const node of sources){try{node.stop()}catch(e){} }sources=[]}
function cancelSound(){
  activeRun++;stopSources();stopWheelAudio();
  if('speechSynthesis' in window)try{speechSynthesis.cancel()}catch(e){}
  if(pendingDone){const done=pendingDone;pendingDone=null;done()}
}
function deadline(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio timed out')),ms)})]).finally(()=>clearTimeout(timer))}
function getClip(key){
  if(audioBuffers.has(key))return audioBuffers.get(key);
  const data=window.ABS_VOICE&&window.ABS_VOICE[key];if(!data)throw Error('Missing voice clip');
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const promise=audioContext.decodeAudioData(bytes.buffer).catch(e=>{audioBuffers.delete(key);throw e});
  audioBuffers.set(key,promise);return promise
}
function keysFor(t){
  const letter=t.match(/^Your letter is ([A-Z])/);
  if(letter)return ['prefix',letter[1],...(t.includes('Start writing')?['start']:[])];
  if(t.includes('Stop writing'))return ['stop',...(t.includes('Game over')?['end']:[])];
  if(t.includes('Ten seconds'))return ['ten'];
  if(t.includes('Game over'))return ['end'];
  if(t==='Sound is working!')return ['test'];
  return []
}
async function playRecorded(t,run){
  if(!audioContext)throw Error('Tap Test sound first');
  if(audioContext.state!=='running')await deadline(audioContext.resume(),1200);
  const keys=keysFor(t);if(!keys.length)throw Error('Missing announcement');
  const buffers=await deadline(Promise.all(keys.map(getClip)),3000);
  if(run!==activeRun)return;
  if(audioContext.state!=='running')throw Error('Audio is suspended');
  let when=audioContext.currentTime+0.04;
  await new Promise((resolve,reject)=>{
    try{
      buffers.forEach((buffer,i)=>{
        const node=audioContext.createBufferSource();node.buffer=buffer;node.connect(audioContext.destination);sources.push(node);
        if(i===buffers.length-1)node.onended=resolve;
        node.start(when);when+=buffer.duration+0.04
      })
    }catch(e){reject(e)}
  })
}
function playNative(t,run){
  return new Promise((resolve,reject)=>{
    if(run!==activeRun){resolve();return}
    if(!('speechSynthesis' in window))return reject(Error('Speech not supported'));
    try{
      const u=new SpeechSynthesisUtterance(t);u.lang='en-US';u.volume=1;u.onend=resolve;u.onerror=reject;
      speechSynthesis.resume();speechSynthesis.speak(u);
    }catch(e){reject(e)}
  })
}
function say(t,cb=()=>{}){
  cancelSound();
  if(s.muted){cb();return}
  const run=activeRun;let finished=false;
  const done=()=>{if(finished)return;finished=true;if(pendingDone===done)pendingDone=null;cb()};
  pendingDone=done;
  (async()=>{
    try{
      await deadline(playRecorded(t,run),8000);
      if(run===activeRun)audioStatus(t==='Sound is working!'?'Test played. If you heard it, audio is ready.':'Voice announcements enabled.');
    }catch(e){
      if(run!==activeRun)return;
      stopSources();
      try{
        await deadline(playNative(t,run),6500);
        if(run===activeRun)audioStatus('Using device voice. If silent, check volume and Silent Mode.');
      }catch(e){
        if(run===activeRun){
          if('speechSynthesis' in window)try{speechSynthesis.cancel()}catch(e){}
          audioStatus('Audio unavailable. Tap Test sound and raise media volume.');
        }
      }
    }finally{if(run===activeRun){stopSources();done()}}
  })()
}
function render(){let busy=['spinning','announcing','running','paused'].includes(s.phase);$('remaining').textContent=remaining().length+' letters remaining';$('round').textContent='Round '+(s.used.length||1);$('letter').textContent=s.letter||'–';$('clock').textContent=String(Math.floor(s.left/60)).padStart(2,'0')+':'+String(s.left%60).padStart(2,'0');$('progress').max=s.duration;$('progress').value=s.left;$('status').textContent=({ready:'Choose a time and spin.',spinning:'Selecting your letter…',announcing:'Get ready!',running:'Start writing!',paused:'Round paused',done:'Stop writing now! Review your answers.',ended:'Game over! '+s.used.length+' letters used.'})[s.phase];if($('testSound'))$('testSound').disabled=busy;$('spin').disabled=busy||s.phase==='ended'||!remaining().length;$('duration').disabled=busy||s.phase==='ended';document.querySelectorAll('[data-time]').forEach(b=>b.disabled=$('duration').disabled);$('pause').disabled=!['running','paused'].includes(s.phase);$('pause').textContent=s.phase==='paused'?'Resume':'Pause';$('endround').disabled=!['running','paused','announcing'].includes(s.phase);$('endgame').disabled=s.phase==='ended';$('replay').disabled=!s.letter||['spinning','announcing'].includes(s.phase);$('history').replaceChildren(...s.used.map(l=>{let e=document.createElement('span');e.className='chip';e.textContent=l;return e}));$('mute').textContent='Sound: '+(s.muted?'off':'on');save()}
function start(){s.phase='running';s.deadline=Date.now()+s.left*1000;render()}function finish(){token++;s.left=0;s.phase=remaining().length?'done':'ended';render();say('Stop writing now!'+(s.phase==='ended'?' Game over!':''))}function duration(v){s.duration=Math.max(1,Math.min(3600,Math.floor(Number(v)||60)));s.left=s.duration;$('duration').value=s.duration;render()}
$('spin').onclick=()=>{cancelSound();unlockAudio();duration($('duration').value);let ls=remaining(),i=Math.floor(Math.random()*ls.length),step=2*Math.PI/ls.length,target=-Math.PI/2-(i+.5)*step,from=angle,delta=((target-from)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+8*Math.PI,t0=performance.now(),id=++token,teeth=Math.max(12,ls.length),ratchetStep=2*Math.PI/teeth;let lastTooth=Math.floor((from+Math.PI/2)/ratchetStep);s.phase='spinning';render();function animate(t){if(id!==token)return;let p=Math.min(1,(t-t0)/3500);angle=from+delta*(1-Math.pow(1-p,3));const tooth=Math.floor((angle+Math.PI/2)/ratchetStep);if(tooth>lastTooth){wheelClick();lastTooth=tooth}draw();if(p<1){frame=requestAnimationFrame(animate);return}s.letter=ls[i];s.used.push(s.letter);s.phase='announcing';angle=0;draw();render();say('Your letter is '+s.letter+'. Start writing now!',()=>{if(id===token)start()});wheelClick(true)}frame=requestAnimationFrame(animate)};
setInterval(()=>{if(s.phase==='running'){let old=s.left;s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left)finish();else if(old!==s.left){render();if(old>10&&s.left<=10)say('Ten seconds remaining')}}},150);$('duration').onchange=e=>duration(e.target.value);document.querySelectorAll('[data-time]').forEach(b=>b.onclick=()=>duration(b.dataset.time));$('pause').onclick=()=>{if(s.phase==='paused')start();else{s.left=Math.max(1,Math.ceil((s.deadline-Date.now())/1000));s.phase='paused';render()}};$('endround').onclick=()=>{unlockAudio();if(confirm('End this round?'))finish()};$('endgame').onclick=()=>{unlockAudio();if(confirm('End the entire game?')){token++;cancelAnimationFrame(frame);s.left=0;s.phase='ended';render();draw();say('Stop writing now! Game over! Thank you for playing.')}};$('newgame').onclick=()=>{if(s.phase!=='ended'&&(s.used.length||s.phase==='spinning')&&!confirm('Start a new game and clear progress?'))return;token++;cancelAnimationFrame(frame);cancelSound();s={...s,used:[],phase:'ready',letter:'',left:s.duration,deadline:0};angle=0;draw();render()};$('replay').onclick=()=>{unlockAudio();say('Your letter is '+s.letter)};$('mute').onclick=()=>{s.muted=!s.muted;if(s.muted){cancelSound();audioStatus('Sound muted.')}else{unlockAudio();audioStatus('Tap Test sound to check playback.')}render()};const test=$('testSound');if(test)test.onclick=()=>{s.muted=false;unlockAudio();render();audioStatus('Playing sound test…');say('Sound is working!')};$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{});else alert('Use your browser full-screen or home-screen mode.')};window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};$('duration').value=s.duration;draw();render();if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').then(r=>r.update()).catch(()=>{});