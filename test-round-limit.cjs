// Run with node test-round-limit.cjs. Exercises the application's real startup,
// render, timer and Spin handlers with lightweight DOM and storage substitutes.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const appCode = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const ids = new Set(Array.from(html.matchAll(/id="([^"]+)"/g), m => m[1]));
function loadApp(old) {
  const now = 1000000;
  let stored = JSON.stringify(old);
  let time = now;
  const elements = new Map();
  const timers = [];
  const noop = () => {};
  const canvas = new Proxy({}, { get: () => noop });
  function element() {
    return { textContent:'', children:[], style: { setProperty:noop },
      classList:{ toggle:noop, add:noop, remove:noop }, hidden:false, disabled:false,
      append(...children){this.children.push(...children)},
      replaceChildren(...children){this.children=children},
      setAttribute:noop, addEventListener:noop, getContext:()=>canvas };
  }
  const document = {
    getElementById(id){
      assert(ids.has(id), 'Missing DOM node: '+id);
      if (!elements.has(id)) elements.set(id,element());
      return elements.get(id);
    },
    createElement:element, querySelectorAll:()=>[], addEventListener:noop,
    visibilityState:'visible', body:element(),
  };
  const ctx = { document, localStorage:{getItem:()=>stored,setItem:(_key,value)=>stored=value},
    window:{addEventListener:noop}, navigator:{}, Date:class extends Date { static now(){return time} },
    setInterval:fn=>timers.push(fn), setTimeout:()=>0, clearTimeout:noop,
    cancelAnimationFrame:noop, confirm:()=>true, alert:noop,
  };
  vm.runInNewContext(appCode,ctx,{filename:'app.js'});
  return { state:()=>JSON.parse(stored), get:id=>document.getElementById(id),
    advance(ms){time+=ms;timers.forEach(fn=>fn())}, eval:expression=>vm.runInNewContext(expression,ctx) };
}
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
function round(letter, settled=false) {
  return { categories:['Boy'], draft:{Boy:letter==='E'?'Elijah':'Answer'},
    approved:{Boy:true}, plan:{Boy:{value:'',at:1}}, settled, elapsed:settled?60:0 };
}
function state(overrides={}) {
  const used=overrides.used||[...'ABCDE'];
  return { phase:'running', mode:'solo', soloLimit:5, used, excluded:[], letter:used.at(-1),
    deadline:999999, duration:60, left:1, roundTotal:60, pausedMs:60000, muted:true,
    awake:false, celebrate:false, scores:{A:[100,50]}, soloRounds:Object.fromEntries(used.map((l,i)=>[l,round(l,i<used.length-1)])),
    ...overrides };
}
function check(overrides, expected, blocked) {
  const a=loadApp(state(overrides));
  assert.equal(a.state().phase,expected);
  assert.equal(a.get('spin').disabled,blocked);
  return a;
}
// Original regression: fifth of five rounds expired but 21 letters remain.
const final=check({},'ended',true);
assert.equal(final.get('summaryPanel').hidden,false);
assert.equal(final.state().deadline,0);
assert.equal(final.state().pausedMs,0);
assert.equal(final.state().soloRounds.E.settled,true);
assert.equal(final.state().soloRounds.E.elapsed,60);
assert.equal(final.state().soloRounds.E.draft.Boy,'Elijah');
assert.deepEqual(final.state().scores.A,[100,50]);
// Even direct invocations of the actual button handler must not add letters.
final.get('spin').onclick();
assert.deepEqual(final.state().used,[...'ABCDE']);
// Earlier saves created by the old bug self-repair and preserve results.
check({phase:'done',deadline:0,left:0},'ended',true);
// Intermediate expired round is still allowed to continue.
check({used:[...'ABCD']},'done',false);
// An unfinished final round isn't mistakenly terminated.
const running=check({deadline:1005000},'running',true);
assert.equal(running.state().left,5);
assert.equal(running.state().soloRounds.E.settled,false);
running.advance(5000);
assert.equal(running.state().phase,'ended');
assert.equal(running.get('summaryPanel').hidden,false);
check({phase:'paused',left:15,pausedMs:15000},'paused',true);
check({phase:'announcing'},'paused',true);
// Fewer included letters than selected rounds still ends on exhaustion.
check({used:[...'ABC'],excluded:letters.slice(3),soloLimit:5},'ended',true);
// Group mode continues past five letters and ends only on alphabet exhaustion.
check({mode:'group'},'done',false);
check({mode:'group',used:letters},'ended',true);
console.log('PASS: final/intermediate timer expiry, stale saved states, active final round, paused/announcing, alphabet exhaustion, group mode, score and answer retention, and Spin guard.');
