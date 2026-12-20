const $=id=>document.getElementById(id), alphabet=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const defaultCategories=['Name','Place','Animal','Thing','Food','Occupation'];
const defaults={used:[],excluded:[],phase:'ready',letter:'',duration:60,left:60,roundTotal:60,deadline:0,pausedMs:60000,muted:false,voiceVolume:100,effectsVolume:85,warnings:true,beeps:true,celebrate:true,awake:true,scoring:false,scoreMode:'Players',names:['Player 1','Player 2'],scores:{},categoriesOn:false,categories:defaultCategories,scoreRound:''};
let s={...defaults},angle=0,frame=0,token=0,installEvent,highlight='',shownLetters=null,scoreKey='',lastBeep=0,warned=false,wakeLock=null,wakePending=false,confettiTimer;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const busy=()=>['spinning','announcing','running','paused'].includes(s.phase);
const locked=()=>s.used.length>0||busy()||s.phase==='ended';
function remaining(){return alphabet.filter(l=>!s.used.includes(l)&&!s.excluded.includes(l))}
try{const old=JSON.parse(localStorage.getItem('abs-game'));if(old&&Array.isArray(old.used)){
 s={...defaults,...old};s.used=[...new Set(s.used.filter(l=>alphabet.includes(l)))];s.excluded=Array.isArray(s.excluded)?[...new Set(s.excluded.filter(l=>alphabet.includes(l)&&!s.used.includes(l)))]:[];if(s.excluded.length===26)s.excluded=[];
 s.names=Array.isArray(s.names)&&s.names.length?s.names:defaults.names;s.categories=Array.isArray(s.categories)?s.categories:defaultCategories;s.scores=s.scores&&typeof s.scores==='object'?s.scores:{};
 if(s.phase==='spinning')s.phase=s.used.length?'done':'ready';
 if(s.phase==='announcing'){s.phase='paused';s.left=s.duration;s.pausedMs=s.duration*1000}
 if(s.phase==='running'){s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left)s.phase=remaining().length?'done':'ended'}
 if(s.phase==='paused'&&!old.pausedMs)s.pausedMs=s.left*1000;
 if(!old.roundTotal)s.roundTotal=Math.max(s.duration,s.left);
}}catch(e){}
function save(){try{localStorage.setItem('abs-game',JSON.stringify(s))}catch(e){}}
function draw(a=angle,ls=shownLetters||remaining(),winner=highlight){
 const c=$('wheel').getContext('2d'),n=ls.length;c.clearRect(0,0,600,600);
 if(!n){c.fillStyle='#294b7c';c.beginPath();c.arc(300,300,285,0,Math.PI*2);c.fill();c.fillStyle='#fff';c.font='bold 38px system-ui';c.textAlign='center';c.fillText('Game complete',300,312);return}
 const step=2*Math.PI/n;
 ls.forEach((l,i)=>{let start=a+i*step,selected=l===winner;c.beginPath();c.moveTo(300,300);c.arc(300,300,285,start,start+step);c.closePath();c.fillStyle=selected?'#ffd166':['#2365a8','#427fc4','#684db1','#167e83','#a34d79'][i%5];c.fill();c.strokeStyle=selected?'#fff4cf':'#15284b';c.lineWidth=selected?6:2;c.stroke();c.save();c.translate(300,300);c.rotate(start+step/2);c.fillStyle=selected?'#14213b':'white';c.font='bold '+(selected?40:32)+'px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(l,240,0);c.restore()});
 c.beginPath();c.arc(300,300,40,0,Math.PI*2);c.fillStyle='#ffd166';c.fill();
}
function clearWheel(){highlight='';shownLetters=null;angle=0;draw()}
let voiceGain,fxGain;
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
  if(s.muted||s.effectsVolume===0||!audioContext||audioContext.state!=='running')return;
  const now=audioContext.currentTime;
  if(!settle&&now-lastWheelClick<.024)return;
  try{
    const node=audioContext.createBufferSource();
    if(settle){wheelClackBuffer??=makeWheelClick(true);node.buffer=wheelClackBuffer}
    else{wheelClickBuffer??=makeWheelClick();node.buffer=wheelClickBuffer}
    node.connect(fxGain||audioContext.destination);wheelNodes.add(node);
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
    if(!audioContext){audioContext=new Context();voiceGain=audioContext.createGain();fxGain=audioContext.createGain();voiceGain.connect(audioContext.destination);fxGain.connect(audioContext.destination)}
    updateVolumes();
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
async function playRecorded(t,run,delay=0){
  if(!audioContext)throw Error('Tap Test sound first');
  if(audioContext.state!=='running')await deadline(audioContext.resume(),1200);
  const keys=keysFor(t);if(!keys.length)throw Error('Missing announcement');
  const buffers=await deadline(Promise.all(keys.map(getClip)),3000);
  if(run!==activeRun)return;
  if(audioContext.state!=='running')throw Error('Audio is suspended');
  let when=audioContext.currentTime+0.04+delay;
  await new Promise((resolve,reject)=>{
    try{
      buffers.forEach((buffer,i)=>{
        const node=audioContext.createBufferSource();node.buffer=buffer;node.connect(voiceGain||audioContext.destination);sources.push(node);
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
      const u=new SpeechSynthesisUtterance(t);u.lang='en-US';u.volume=s.voiceVolume/100;u.onend=resolve;u.onerror=reject;
      speechSynthesis.resume();speechSynthesis.speak(u);
    }catch(e){reject(e)}
  })
}
function say(t,cb=()=>{},delay=0){
  cancelSound();
  if(s.muted||s.voiceVolume===0){cb();return}
  const run=activeRun;let finished=false;
  const done=()=>{if(finished)return;finished=true;if(pendingDone===done)pendingDone=null;cb()};
  pendingDone=done;
  (async()=>{
    try{
      await deadline(playRecorded(t,run,delay),9000);
      if(run===activeRun)audioStatus(t==='Sound is working!'?'Test played. If you heard it, audio is ready.':'Voice announcements enabled.');
    }catch(e){
      if(run!==activeRun)return;
      stopSources();
      try{
        if(delay)await new Promise(r=>setTimeout(r,delay*1000));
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

function updateVolumes(){if(voiceGain)voiceGain.gain.value=s.voiceVolume/100;if(fxGain)fxGain.gain.value=s.effectsVolume/100}
function tone(freq,duration,delay=0,type='sine',volume=.28){
 if(s.muted||!s.effectsVolume||!audioContext||audioContext.state!=='running')return;
 try{const at=audioContext.currentTime+delay,osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type=type;osc.frequency.value=freq;gain.gain.setValueAtTime(.001,at);gain.gain.linearRampToValueAtTime(volume,at+.008);gain.gain.exponentialRampToValueAtTime(.001,at+duration);osc.connect(gain);gain.connect(fxGain||audioContext.destination);wheelNodes.add(osc);osc.onended=()=>{wheelNodes.delete(osc);osc.disconnect();gain.disconnect()};osc.start(at);osc.stop(at+duration+.01)}catch(e){}
}
function buzzer(){tone(220,.3,0,'triangle',.37);tone(165,.3,0,'triangle',.19)}
function celebrationSound(){[523,659,784,1047].forEach((f,i)=>tone(f,.18,i*.11,'sine',.26))}
function celebrate(){if(!s.celebrate)return;const el=$('confetti');clearTimeout(confettiTimer);el.replaceChildren();if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){for(let i=0;i<55;i++){const p=document.createElement('i');p.style.left=(Math.random()*100)+'%';p.style.background=['#ffd166','#72b8ff','#8ce0c4','#e99df1','#fff'][i%5];p.style.animationDelay=(Math.random()*.45)+'s';p.style.setProperty('--dx',(Math.random()*160-80)+'px');el.append(p)}confettiTimer=setTimeout(()=>el.replaceChildren(),2800)}}
function chip(text){const el=document.createElement('span');el.className='chip';el.textContent=text;return el}
function text(id,value){$(id).textContent=value}
function scoreFor(letter,i){return Math.max(0,Number(s.scores[letter]?.[i])||0)}
function total(i){return s.used.reduce((sum,l)=>sum+scoreFor(l,i),0)}
function renderSummary(){
 $('summaryPanel').hidden=s.phase!=='ended';if(s.phase!=='ended')return;
 const el=$('summary'),lines=[s.used.length+' rounds / letters used · '+remaining().length+' letters remaining',s.used.length?'Letters: '+s.used.join(', '):'No letters selected.'];
 if(s.scoring&&s.names.length){const ranked=s.names.map((name,i)=>({name,points:total(i)})).sort((a,b)=>b.points-a.points);if(s.used.length){const best=ranked[0].points,winners=ranked.filter(x=>x.points===best).map(x=>x.name);lines.push((winners.length>1?'Tie: ':'Winner: ')+winners.join(', ')+' ('+best+' points)')}lines.push(...ranked.map(x=>x.name+' — '+x.points+' points'))}
 el.replaceChildren(...lines.map(line=>{const p=document.createElement('p');p.textContent=line;return p}))
}
function renderScores(force=false){
 $('scorePanel').hidden=!s.scoring;if(!s.scoring)return;text('scoreTitle',s.scoreMode==='Teams'?'Team scoreboard':'Player scoreboard');
 if(!s.used.includes(s.scoreRound))s.scoreRound=s.used.at(-1)||'';
 const key=JSON.stringify([s.used,s.scoreRound,s.names,s.scoreMode,s.phase,s.scoring]);if(!force&&key===scoreKey)return;scoreKey=key;
 const canEdit=!!s.scoreRound&&(!busy()||s.scoreRound!==s.letter);
 $('scoreRound').replaceChildren(...s.used.map((l,i)=>{const o=document.createElement('option');o.value=l;o.textContent='Round '+(i+1)+' · '+l;return o}));$('scoreRound').value=s.scoreRound;$('scoreRoundLabel').hidden=!s.used.length;
 text('scoreHint',s.used.length?(canEdit?'Enter points for this round. Scores are saved automatically.':'Finish the current round to enter its points.'):'Scores will appear after your first round.');
 const rows=s.names.map((name,i)=>{const row=document.createElement('div');row.className='score-row';const who=document.createElement('strong');who.textContent=name;const field=document.createElement('label');field.className='score-label';field.textContent='Round points';const input=document.createElement('input');input.type='number';input.min='0';input.max='9999';input.step='1';input.value=scoreFor(s.scoreRound,i);input.disabled=!canEdit;input.setAttribute('aria-label',name+' round points');field.append(input);const totalCell=document.createElement('div');totalCell.className='score-label';const amount=document.createElement('strong');amount.style.display='block';amount.style.fontSize='20px';amount.textContent=total(i);totalCell.append('Total',amount);input.addEventListener('change',()=>{if(!canEdit)return;const val=clamp(Math.floor(Number(input.value)||0),0,9999);const arr=s.scores[s.scoreRound]||[];arr[i]=val;s.scores[s.scoreRound]=arr;input.value=val;amount.textContent=total(i);save();renderSummary()});row.append(who,field,totalCell);return row});$('scoreRows').replaceChildren(...rows)
}
function renderSetup(){
 const lock=locked();for(const id of ['allLetters','scoring','scoreMode','names','applyNames','categoriesOn','categories','applyCats','resetCats'])$(id).disabled=lock;
 $('alphabet').replaceChildren(...alphabet.map(l=>{const b=document.createElement('button');b.textContent=l;b.setAttribute('aria-pressed',String(!s.excluded.includes(l)));b.setAttribute('aria-label',l+(s.excluded.includes(l)?' excluded':' included'));b.disabled=lock;b.onclick=()=>{if(locked())return;if(s.excluded.includes(l))s.excluded=s.excluded.filter(x=>x!==l);else{if(remaining().length<=1){alert('Keep at least one letter included.');return}s.excluded.push(l)}draw();render(true)};return b}));
 text('setupHint',lock?'Start a new game to change the alphabet, players or categories.':'Settings apply to this game.');
}
function render(full=false){
 const active=busy(),remain=remaining().length;
 text('remaining',remain+' of '+(26-s.excluded.length)+' letters remaining');
 text('round','Round '+(s.phase==='ready'||s.phase==='spinning'?(s.used.length+1):Math.max(1,s.used.length)));
 text('letter',s.letter||'–');text('clock',String(Math.floor(s.left/60)).padStart(2,'0')+':'+String(s.left%60).padStart(2,'0'));$('clock').classList.toggle('urgent',s.phase==='running'&&s.left<=5);$('progress').max=Math.max(1,s.roundTotal);$('progress').value=s.left;
 text('status',({ready:'Choose a time and spin.',spinning:'Selecting your letter…',announcing:'Your letter is '+s.letter+'! Get ready.',running:'Start writing!',paused:'Round paused',done:'Stop writing now! Review your answers.',ended:'Game over! '+s.used.length+' letters used.'})[s.phase]);
 $('spin').disabled=active||s.phase==='ended'||!remain;$('duration').disabled=active||s.phase==='ended';document.querySelectorAll('[data-time]').forEach(b=>b.disabled=$('duration').disabled);
 $('pause').disabled=!['running','paused'].includes(s.phase);text('pause',s.phase==='paused'?'Resume':'Pause');$('extra').disabled=!['running','paused'].includes(s.phase)||s.left>=3600;$('replay').disabled=!s.letter||['spinning','announcing'].includes(s.phase);$('endround').disabled=!['running','paused','announcing'].includes(s.phase);$('endgame').disabled=s.phase==='ended';$('undo').disabled=active||!s.used.length;$('testSound').disabled=active;text('mute','Sound: '+(s.muted?'off':'on'));
 if(full){$('history').replaceChildren(...(s.used.length?s.used.map(chip):[chip('No letters used yet')]));text('excludedList',s.excluded.length?'Excluded: '+s.excluded.slice().sort().join(', '):'');$('categoryPanel').hidden=!s.categoriesOn;$('categoryList').replaceChildren(...s.categories.map(chip));renderSetup()}
 renderScores();renderSummary();save();updateWake()
}
function roundDuration(v){s.duration=clamp(Math.floor(Number(v)||60),1,3600);s.left=s.duration;s.roundTotal=s.duration;s.pausedMs=s.duration*1000;$('duration').value=s.duration;render()}
async function updateWake(){
 const need=s.awake&&busy()&&document.visibilityState!=='hidden';
 if(!need){if(wakeLock){const lock=wakeLock;wakeLock=null;try{await lock.release()}catch(e){}}text('awakeStatus',s.awake?'Screen stays awake during active rounds when supported.':'Screen wake lock off.');return}
 if(wakeLock||wakePending)return;if(!navigator.wakeLock){text('awakeStatus','Screen wake lock unavailable on this device.');return}
 wakePending=true;try{const lock=await navigator.wakeLock.request('screen');if(!s.awake||!busy()||document.visibilityState==='hidden'){await lock.release();return}wakeLock=lock;text('awakeStatus','Screen wake lock active.');lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null})}catch(e){text('awakeStatus','Screen wake lock could not be activated.')}finally{wakePending=false}
}
function beginRound(resume=false){s.phase='running';if(!resume){s.pausedMs=s.duration*1000;s.left=s.duration;s.roundTotal=s.duration;warned=false;lastBeep=0}
 s.deadline=Date.now()+s.pausedMs;render(true);if(!resume&&s.left<=5&&s.beeps){tone(700,.085);lastBeep=s.left}}
function finish(manualGame=false){
 const wasActive=busy(),wasSpinning=s.phase==='spinning';token++;cancelAnimationFrame(frame);clearWheel();s.deadline=0;s.pausedMs=0;s.left=0;s.phase=manualGame||!remaining().length?'ended':'done';render(true);
 const gameOver=s.phase==='ended',stopped=wasActive&&!wasSpinning;const message=gameOver?(stopped?'Stop writing now! Game over! Thank you for playing.':'Game over! Thank you for playing.'):'Stop writing now!';
 const id=token;say(message,()=>{if(gameOver&&s.celebrate&&id===token)setTimeout(()=>{if(id===token&&s.phase==='ended')celebrationSound()},350)},stopped?.34:0);
 if(stopped)buzzer();if(gameOver&&s.celebrate)celebrate();
}
$('spin').onclick=()=>{
 if(busy()||s.phase==='ended'||!remaining().length)return;cancelSound();unlockAudio();roundDuration($('duration').value);const ls=remaining(),i=Math.floor(Math.random()*ls.length),step=2*Math.PI/ls.length,target=-Math.PI/2-(i+.5)*step,from=angle,delta=((target-from)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+8*Math.PI,t0=performance.now(),id=++token,ratchetStep=2*Math.PI/Math.max(12,ls.length);let lastTooth=Math.floor((from+Math.PI/2)/ratchetStep);
 s.phase='spinning';s.letter='';render(true);
 function animate(t){if(id!==token)return;const p=Math.min(1,Math.max(0,(t-t0)/3500));angle=from+delta*(1-Math.pow(1-p,3));const tooth=Math.floor((angle+Math.PI/2)/ratchetStep);if(tooth>lastTooth){wheelClick();lastTooth=tooth}draw();if(p<1){frame=requestAnimationFrame(animate);return}
 s.letter=ls[i];s.used.push(s.letter);s.scoreRound=s.letter;s.phase='announcing';shownLetters=ls;highlight=s.letter;draw();render(true);wheelClick(true);
 setTimeout(()=>{if(id!==token)return;clearWheel();say('Your letter is '+s.letter+'. Start writing now!',()=>{if(id===token)beginRound()})},850)}
 frame=requestAnimationFrame(animate)
};
setInterval(()=>{if(s.phase!=='running')return;const old=s.left;s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left){finish();return}if(old!==s.left){
 if(!warned&&old>10&&s.left<=10&&s.left>5){warned=true;if(s.warnings)say('Ten seconds remaining')}
 if(s.left<=5&&lastBeep!==s.left){lastBeep=s.left;if(s.beeps)tone(s.left===1?1000:700,.095)}
 render()
}},100);
$('duration').onchange=e=>roundDuration(e.target.value);document.querySelectorAll('[data-time]').forEach(b=>b.onclick=()=>roundDuration(b.dataset.time));
$('pause').onclick=()=>{unlockAudio();if(s.phase==='paused'){beginRound(true)}else if(s.phase==='running'){s.pausedMs=Math.max(0,s.deadline-Date.now());if(!s.pausedMs){finish();return}s.left=Math.ceil(s.pausedMs/1000);s.phase='paused';cancelSound();render(true)}};
$('extra').onclick=()=>{if(!['running','paused'].includes(s.phase))return;let ms=s.phase==='running'?Math.max(0,s.deadline-Date.now()):s.pausedMs;if(!ms){finish();return}const add=Math.min(15000,3600000-ms);s.roundTotal+=add/1000;ms+=add;if(s.phase==='running')s.deadline=Date.now()+ms;else s.pausedMs=ms;s.left=Math.ceil(ms/1000);if(s.left>10)warned=false;if(s.left>5)lastBeep=0;render()};
$('endround').onclick=()=>{unlockAudio();if(confirm('End this round?'))finish()};$('endgame').onclick=()=>{unlockAudio();if(confirm('End the entire game?'))finish(true)};
function reset(){token++;cancelAnimationFrame(frame);cancelSound();s={...s,used:[],scores:{},scoreRound:'',phase:'ready',letter:'',left:s.duration,roundTotal:s.duration,deadline:0,pausedMs:s.duration*1000};scoreKey='';clearWheel();render(true)}
$('newgame').onclick=()=>{if(s.phase!=='ended'&&(s.used.length||busy())&&!confirm('Start a new game and clear scores and letters?'))return;reset()};$('playAgain').onclick=reset;
$('undo').onclick=()=>{if(busy()||!s.used.length||!confirm('Restore the last letter and remove its round points?'))return;token++;cancelSound();const l=s.used.pop();delete s.scores[l];s.letter=s.used.at(-1)||'';s.scoreRound=s.letter;s.phase=s.used.length?'done':'ready';s.left=s.duration;s.roundTotal=s.duration;s.deadline=0;s.pausedMs=s.duration*1000;clearWheel();render(true)};
$('replay').onclick=()=>{unlockAudio();say('Your letter is '+s.letter)};
$('mute').onclick=()=>{s.muted=!s.muted;if(s.muted){cancelSound();text('soundStatus','Sound muted.')}else{unlockAudio();text('soundStatus','Sound enabled.')}render()};
$('testSound').onclick=()=>{s.muted=false;unlockAudio();render();text('soundStatus','Playing sound test…');say('Sound is working!',()=>{},.24);wheelClick(true);tone(700,.1,.06);if(!s.voiceVolume)text('soundStatus','Voice volume is zero. Turn it up in settings to hear announcements.')};
$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{});else{text('soundStatus','Full screen is not supported. Use Presentation mode or the installed app.')}};
$('presentation').onclick=()=>{const on=document.body.classList.toggle('presentation');$('presentation').setAttribute('aria-pressed',String(on));text('presentation',on?'Exit presentation':'Presentation')};
$('scoreRound').onchange=e=>{s.scoreRound=e.target.value;renderScores(true);save()};
$('allLetters').onclick=()=>{if(!locked()){s.excluded=[];draw();render(true)}};
$('scoring').onchange=e=>{if(locked())return;s.scoring=e.target.checked;render(true)};
$('scoreMode').onchange=e=>{if(locked())return;s.scoreMode=e.target.value;render(true)};
function parseLines(value,max){return [...new Map(value.split(/[\n,]+/).map(x=>x.trim().slice(0,60)).filter(Boolean).map(x=>[x.toLowerCase(),x])).values()].slice(0,max)}
$('applyNames').onclick=()=>{if(locked())return;const names=parseLines($('names').value,20);if(!names.length){alert('Enter at least one name.');return}s.names=names;s.scores={};$('names').value=names.join('\n');render(true)};
$('categoriesOn').onchange=e=>{if(locked())return;s.categoriesOn=e.target.checked;render(true)};
$('applyCats').onclick=()=>{if(locked())return;const list=parseLines($('categories').value,20);if(!list.length){alert('Enter at least one category.');return}s.categories=list;$('categories').value=list.join('\n');render(true)};
$('resetCats').onclick=()=>{if(locked())return;s.categories=[...defaultCategories];$('categories').value=s.categories.join('\n');render(true)};
for(const id of ['voiceVolume','effectsVolume']){$(id).value=s[id];text(id==='voiceVolume'?'voicePct':'effectsPct',s[id]+'%');$(id).oninput=e=>{s[id]=Number(e.target.value);updateVolumes();text(id==='voiceVolume'?'voicePct':'effectsPct',s[id]+'%');save()}}
for(const id of ['warnings','beeps','celebrate','awake','scoring','categoriesOn'])$(id).checked=s[id];
for(const id of ['warnings','beeps','celebrate','awake'])$(id).onchange=e=>{s[id]=e.target.checked;save();updateWake()};
$('scoreMode').value=s.scoreMode;$('names').value=s.names.join('\n');$('categories').value=s.categories.join('\n');$('duration').value=s.duration;
document.addEventListener('visibilitychange',()=>{updateWake();if(document.visibilityState==='visible'&&s.phase==='running'&&Date.now()>=s.deadline)finish()});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};
draw();render(true);if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').then(r=>r.update()).catch(()=>{});
