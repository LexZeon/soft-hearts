import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';

/** Only the Electron boundary is synthetic. The production window module and
 * layout/catalog execute unchanged; no Electron process or native UI starts. */
async function fixture(imageFor?:(id:string)=>Promise<string|null>) {
  const children:MockWindow[]=[];const timersOf={gpuAway:()=>{for(const one of children)if(!one.dead)one.frames=one.visible;}};
  class Contents extends EventEmitter {
    url='';mainFrame={url:''};sent:any[]=[];
    isDestroyed(){return false;}getURL(){return this.url;}
    send(channel:string,value:any){this.sent.push({channel,value});}
    setWindowOpenHandler(_handler:any){}
  }
  class MockWindow extends EventEmitter {
    // Like Electron: once destroyed (already true during its 'closed' event), a
    // BrowserWindow's own members throw; only EventEmitter methods and isDestroyed() remain.
    private contents=new Contents();
    get webContents(){if(this.dead)throw new TypeError('Object has been destroyed');return this.contents;}
    visible=false;dead=false;top=false;
    // Electron 45 on Windows, measured (docs/claude/2026-12-01-emoji-not-shown.md): a window never shown draws while hidden, until it is
    // hidden once; one that was shown draws while hidden too, until the graphics process goes away meanwhile. Showing it draws at once.
    frames=true;everShown=false;
    bounds={x:300,y:180,width:400,height:600};options:any;shown=0;ignored=false;
    constructor(options:any={}){super();this.options=options;children.push(this);}
    rounds=false;
    getBounds(){return {...this.bounds};}setBounds(b:any){this.bounds={...b,...(this.rounds?{height:b.height+1,y:b.y-1}:{})};this.placed++;}placed=0;
    isDestroyed(){return this.dead;}isVisible(){return this.visible;}isMinimized(){return false;}getOpacity(){return 1;}
    isAlwaysOnTop(){return this.top;}setAlwaysOnTop(value:boolean){this.top=value;}
    setIgnoreMouseEvents(value:boolean){this.ignored=value;}
    showInactive(){this.visible=true;this.everShown=true;this.frames=true;this.shown++;this.emit('show');}
    hide(){this.visible=false;if(!this.everShown)this.frames=false;}destroy(){this.dead=true;this.visible=false;this.emit('closed');}
    loadURL(url:string){this.webContents.url=url;this.webContents.mainFrame.url=url;return Promise.resolve();}
  }
  const screen=Object.assign(new EventEmitter(),{area:{x:0,y:0,width:1600,height:1000},
    getDisplayMatching(){return {workArea:this.area};}});
  const ipcMain=new EventEmitter(), key='singleEmojiFixture'+randomUUID().replaceAll('-','');
  (globalThis as any)[key]={BrowserWindow:MockWindow,screen,ipcMain};
  const compiled=await build({entryPoints:['electron/stage/single-emoji-window.ts'],bundle:true,write:false,
    format:'esm',platform:'node',target:'node22',define:{__dirname:JSON.stringify('/owned-test-preload')},
    plugins:[{name:'synthetic-electron-boundary',setup(b){
      b.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'fixture'}));
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'const f=globalThis['+JSON.stringify(key)+'];export const BrowserWindow=f.BrowserWindow;export const screen=f.screen;export const ipcMain=f.ipcMain;'}));
    }}]});
  const {SingleEmojiWindow}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
  let context='current',now=1000,obstacles:any[]=[],head:any=null;
  const owner=new MockWindow();owner.visible=true;
  const shown:string[]=[],ways:string[]=[],gone:[string,string][]=[];
  const display=new SingleEmojiWindow(owner,()=>obstacles,()=>context,()=>now,imageFor,(id:string,way:string)=>{shown.push(id);ways.push(way);},()=>head,undefined,(id:string,why:string)=>{gone.push([id,why]);});
  const cue=(id:string)=>({id,catalogId:'smile',context,expiresAt:now+2600});
  const child=()=>children.at(-1)!;
  const ready=()=>child().webContents.emit('did-finish-load');
  const token=()=>child().webContents.sent.filter(sent=>sent.channel==='desk:single-emoji-render').at(-1).value.token;
  const phases=()=>child().webContents.sent.filter(sent=>sent.channel==='desk:single-emoji-phase').map(sent=>sent.value);
  const paint=(value=token(),sender=child().webContents)=>ipcMain.emit('desk:single-emoji-presented',{sender,senderFrame:sender.mainFrame},value);
  /** What the page does: it draws what it was asked for and says so, if its window draws at all. */
  const draw=()=>{if(!child().dead&&child().frames&&child().webContents.sent.some(sent=>sent.channel==='desk:single-emoji-render'))paint();};
  return {draw,ways,gone,gpuAway:timersOf.gpuAway,phases,shown,owner,display,screen,ipcMain,children,child,ready,token,paint,cue,
    setContext:(value:string)=>{context=value;},setNow:(value:number)=>{now=value;},setObstacles:(value:any[])=>{obstacles=value;},setHead:(value:any)=>{head=value;},
    dispose:()=>{display.dispose();delete (globalThis as any)[key];}};
}
test('late or foreign paint cannot show a retired/context-lost glyph; no old glyph flashes before new paint', async () => {
  const f=await fixture();try{
    assert.equal(f.display.show(f.cue('one')),true);
    f.paint(null);assert.equal(f.child().visible,false);
    f.ready();assert.equal(f.child().visible,false);
    const old=f.token();f.paint(old,f.owner.webContents);assert.equal(f.child().visible,false);
    f.display.clear();f.paint(old);assert.equal(f.child().visible,false);
    f.display.show(f.cue('two'));const current=f.token();f.paint(old);assert.equal(f.child().visible,false);
    f.paint(current);assert.equal(f.child().visible,true);
    f.setContext('new-card');f.display.sync();assert.equal(f.child().visible,false);f.paint(current);assert.equal(f.child().visible,false);
    assert.equal(f.children.length,2);assert.equal(f.child().options.focusable,false);assert.equal(f.child().ignored,true);
  }finally{f.dispose();}
});
// once on screen it stays where and as big as it came.
test('on screen it keeps its place and size until it is gone; before that, a reply in the way moves it, and no room at all discards it', async () => {
  const f=await fixture();try{
    f.display.show(f.cue('one'));f.ready();f.paint();const first=f.child().getBounds();const placed=f.child().placed;
    f.setObstacles([first]);f.display.sync();assert.equal(f.child().visible,true,'her bubble comes to it: it stays');
    f.setObstacles([f.screen.area]);f.screen.emit('display-metrics-changed');assert.equal(f.child().visible,true);
    assert.deepEqual(f.child().getBounds(),first);assert.equal(f.child().placed,placed,'not one native move');assert.deepEqual(f.gone,[]);
    f.setObstacles([]);f.display.show(f.cue('two'));const planned=f.child().getBounds();
    f.setObstacles([planned]);f.display.sync();assert.equal(f.child().visible,false);
    assert.notDeepEqual(f.child().getBounds(),planned,'not drawn yet: it goes where there is room');f.paint();assert.equal(f.child().visible,true);
    f.display.show(f.cue('three'));f.setObstacles([f.screen.area]);f.screen.emit('display-metrics-changed');assert.equal(f.child().visible,false);
    const stale=f.token();f.setObstacles([]);f.screen.emit('display-metrics-changed');
    f.paint(stale);assert.equal(f.child().visible,false);assert.deepEqual(f.gone,[['three','no-place']]);
  }finally{f.dispose();}
});
test('TTL, owner reload/hide/restore, and disposal retire the pending cue and listeners without replay', async () => {
  const f=await fixture();try{
    f.display.show(f.cue('expired'));f.ready();const old=f.token();f.setNow(4000);f.paint(old);assert.equal(f.child().visible,false);
    f.display.show(f.cue('reload'));const reload=f.token();f.owner.webContents.emit('did-start-loading');f.paint(reload);assert.equal(f.child().visible,false);
    f.display.show(f.cue('hide'));const hidden=f.token();f.owner.visible=false;f.owner.emit('hide');f.owner.visible=true;f.owner.emit('restore');f.paint(hidden);assert.equal(f.child().visible,false);
    f.dispose();assert.equal(f.ipcMain.listenerCount('desk:single-emoji-presented'),0);
    assert.equal(f.screen.listenerCount('display-metrics-changed'),0);assert.equal(f.child().dead,true);
  }finally{f.dispose();}
});
test('destroying the owner disposes through its closed event without touching the destroyed owner', async () => {
  // reply-smoke's last step destroys the companion window: the owner-closed dispose read
  // owner.webContents, threw "Object has been destroyed" and froze the main process
  // behind Electron's uncaught-exception dialog (docs/claude/2026-11-02-smoke-triage.md).
  const f=await fixture();try{
    f.display.show(f.cue('one'));f.ready();f.paint();assert.equal(f.child().visible,true);
    const child=f.child(),contents=f.owner.webContents;
    assert.doesNotThrow(()=>f.owner.destroy());
    assert.equal(child.dead,true);
    assert.equal(contents.listenerCount('did-start-loading')+contents.listenerCount('render-process-gone'),0);
    assert.equal(f.ipcMain.listenerCount('desk:single-emoji-presented'),0);
    assert.equal(f.screen.listenerCount('display-metrics-changed'),0);
    assert.equal(f.owner.listenerCount('closed'),0);
    assert.equal(f.display.show(f.cue('after')),'window','a disposed surface never shows again');
  }finally{f.dispose();}
});

test('saved character PNG resolves before paint in same safe window; late cancelled image never reappears',async()=>{let resolve!:(v:string|null)=>void;let f=await fixture(()=>new Promise(r=>resolve=r));try{f.display.show(f.cue('image'));f.ready();assert.equal(f.child().webContents.sent.length,0);resolve('data:image/png;base64,c3ludGhldGlj');await Promise.resolve();await Promise.resolve();assert.equal(f.child().webContents.sent.at(-1).value.png,'data:image/png;base64,c3ludGhldGlj');assert.equal(f.child().visible,false);f.paint();assert.equal(f.child().visible,true);f.display.show(f.cue('late'));f.display.clear();resolve('data:image/png;base64,bGF0ZQ==');await Promise.resolve();await Promise.resolve();f.display.sync();assert.equal(f.child().visible,false);}finally{f.dispose();}});

// 2026-11-30: at the right edge of the screen, at 150 %, 80 x 80 became 80 x 81 and the emoji was placed again for ever: it never showed, and
// the settings page said it had been asked for.
test('a rectangle the system rounds still shows, once, and says it is on screen; a really different one is placed again', async () => {
  const f=await fixture();try{
    f.display.show(f.cue('rounded'));f.ready();
    f.child().rounds=true;f.child().setBounds({...f.child().getBounds()});const placed=f.child().placed;
    f.paint();assert.equal(f.child().visible,true);assert.equal(f.child().placed,placed,'not placed again');
    assert.deepEqual(f.shown,['rounded'],'told once it is really on screen');
    f.display.sync();assert.equal(f.child().visible,true,'a later look at the same place does not hide it');
    f.child().rounds=false;f.display.clear();f.display.show(f.cue('moved'));
    f.child().setBounds({x:10,y:10,width:80,height:80});f.paint();
    assert.notEqual(f.child().getBounds().x,10,'a surface somewhere else is never shown there: it is placed first, and not drawn again for that');
    assert.deepEqual(f.shown,['rounded','moved']);assert.equal(f.child().webContents.sent.filter(sent=>sent.channel==='desk:single-emoji-render').length,2);
  }finally{f.dispose();}
});

test('beside her head (2026-11-30): as big as her head when it comes; then it stays put however she moves (2026-12-01)', async () => {
  const f=await fixture();try{
    f.setHead({x:500,y:320,r:70});f.display.show(f.cue('near'));f.ready();f.paint();
    const first=f.child().getBounds();assert.equal(first.width,98);assert.equal(f.child().visible,true);
    assert.ok(first.x>f.owner.bounds.x&&first.x<f.owner.bounds.x+f.owner.bounds.width,'over her own window, beside her head');
    const placed=f.child().placed,told=f.child().webContents.sent.length;
    for(const head of [{x:505,y:316,r:71},{x:430,y:320,r:70},{x:500,y:320,r:140},{x:first.x+49,y:first.y+49,r:70}]){
      f.setHead(head);f.display.sync();f.owner.emit('move');
      assert.equal(f.child().visible,true);assert.deepEqual(f.child().getBounds(),first,JSON.stringify(head));
    }
    assert.equal(f.child().placed,placed,'not one native move');assert.equal(f.child().webContents.sent.length,told,'the same picture, no new paint');
    f.owner.top=true;f.display.sync();assert.equal(f.child().top,true,'it still follows her topmost style');
  }finally{f.dispose();}
});

// the native window was shown and hidden whole.
test('it eases in once it is on screen and out before its end; a cancelled one is simply gone', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f=await fixture();try{
    f.display.show(f.cue('ease'));f.ready();assert.deepEqual(f.phases(),[],'not before the window shows');
    f.paint();assert.deepEqual(f.phases(),['in']);
    t.mock.timers.tick(2600-261);assert.deepEqual(f.phases(),['in']);
    t.mock.timers.tick(1);assert.deepEqual(f.phases(),['in','out'],'a quarter of a second before its end');
    f.display.clear();assert.equal(f.child().visible,false);
    f.display.show(f.cue('cancelled'));f.paint();f.display.clear();assert.equal(f.child().visible,false);
    t.mock.timers.tick(5000);assert.deepEqual(f.phases(),['in','out','in'],'nothing more about a cancelled one');
  }finally{f.dispose();}
});

// every emoji of hers was decided and asked for, and none ever came on screen. The window was hidden before
// it was ever shown, a window like that never draws, and it was shown only once it had drawn. (Playwright's focus emulation makes it draw all
// the same, so every check driven by Playwright had passed: docs/claude/2026-12-01-emoji-not-shown.md.)
const PNG='data:image/png;base64,c3ludGhldGlj', settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
test('the first emoji after the start comes on screen: its window is never hidden before it was shown', async () => {
  const f=await fixture(async()=>null);try{
    assert.equal(f.display.show(f.cue('first')),true);await settle();f.ready();f.draw();
    assert.equal(f.child().visible,true);assert.deepEqual([f.shown,f.ways],[['first'],['ready']]);
    f.display.clear();assert.equal(f.child().visible,false);
    f.owner.emit('restore');await new Promise(resolve=>setImmediate(resolve));
    f.display.show(f.cue('second'));await settle();f.draw();assert.deepEqual(f.shown,['first','second'],'and so does the next, hidden and drawn again');
  }finally{f.dispose();}
});
test('she is minimized and back before the first one: still drawn', async () => {
  const f=await fixture(async()=>null);try{
    f.display.show(f.cue('gone'));await settle();f.ready();f.owner.emit('minimize');f.owner.emit('restore');await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(f.gone,[['gone','hidden']]);
    f.display.show(f.cue('next'));await settle();f.draw();assert.deepEqual(f.shown,['next']);
  }finally{f.dispose();}
});
test('hidden and not drawing (the graphics process went away): opened empty after a moment, and it draws; never anything on screen before that', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f=await fixture(async()=>null);try{
    f.display.show(f.cue('before'));await settle();f.ready();f.draw();f.display.clear();
    f.gpuAway();
    f.display.show(f.cue('after'));await settle();f.draw();assert.equal(f.child().visible,false,'nothing yet');
    t.mock.timers.tick(249);assert.equal(f.child().visible,false);
    t.mock.timers.tick(1);assert.equal(f.child().visible,true);assert.equal(f.phases().length,1,'opened empty: only the first one ever eased in');
    f.draw();assert.deepEqual([f.shown,f.ways],[['before','after'],['ready','opened']]);assert.deepEqual(f.phases(),['in','in']);
    f.setContext('other');f.display.sync();assert.equal(f.child().visible,false);
    f.setContext('current');f.gpuAway();f.display.show(f.cue('taken'));await settle();f.display.clear();
    t.mock.timers.tick(5_000);assert.equal(f.child().visible,false,'taken back meanwhile: never opened');assert.equal(f.children.length,2);
  }finally{f.dispose();}
});
test('open and still not drawn: its window is made again once, for the same emoji; given up, it says where it got to', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f=await fixture(async()=>null);try{
    f.display.show(f.cue('stuck'));await settle();f.ready();
    t.mock.timers.tick(899);assert.equal(f.children.length,2);t.mock.timers.tick(1);
    assert.equal(f.children.length,3,'a new one');assert.equal(f.children[1].dead,true);assert.equal(f.display.why(),'page');
    f.ready();f.draw();assert.deepEqual([f.shown,f.ways],[['stuck'],['rebuilt']]);
    f.display.clear();f.display.show(f.cue('again'));await settle();f.gpuAway();assert.equal(f.display.why(),'paint');
    t.mock.timers.tick(10_000);assert.equal(f.children.length,4,'once, not again and again');
  }finally{f.dispose();}
});
test('a window whose page is gone is made again for the next emoji, not useless until the app is started again', async () => {
  const f=await fixture(async()=>null);try{
    f.display.show(f.cue('crash'));await settle();f.ready();f.child().webContents.emit('render-process-gone');
    assert.deepEqual(f.gone,[['crash','page']]);
    f.display.show(f.cue('next'));await settle();assert.equal(f.children.length,3);f.ready();f.draw();assert.deepEqual(f.shown,['next']);
    f.child().webContents.emit('did-start-loading');f.display.clear();
    f.display.show(f.cue('third'));await settle();assert.equal(f.children.length,4);
    f.display.clear();f.setNow(1000+4_999);f.display.show(f.cue('slow'));await settle();assert.equal(f.children.length,4,'still loading: waited for');
    f.display.clear();f.setNow(1000+5_000);f.display.show(f.cue('stuck'));await settle();assert.equal(f.children.length,5,'not for ever');
  }finally{f.dispose();}
});
test('a picture is never why none comes: slow, failing or refused, the glyph shows; its time starts when it is on screen', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let picture:()=>Promise<string|null>=()=>new Promise(()=>{});
  const f=await fixture(()=>picture());try{
    f.display.show(f.cue('slow'));await settle();f.ready();assert.equal(f.child().webContents.sent.length,0);
    t.mock.timers.tick(400);await settle();f.setNow(1000+2_000);f.draw();assert.deepEqual(f.shown,['slow']);assert.equal(f.child().webContents.sent[0].value.png,null);
    t.mock.timers.tick(2600-261);assert.deepEqual(f.phases(),['in'],'all of its time from when it was seen');t.mock.timers.tick(1);assert.deepEqual(f.phases(),['in','out']);
    for(const broken of [()=>Promise.reject(new Error('no identity')),()=>{throw new Error('refused');}]){
      picture=broken;f.display.show(f.cue('broken'+f.shown.length));await settle();f.draw();
    }
    assert.equal(f.shown.length,3);
    picture=async()=>PNG;f.display.show(f.cue('picture'));await settle();f.draw();assert.equal(f.child().webContents.sent.filter(sent=>sent.channel==='desk:single-emoji-render').at(-1)!.value.png,PNG);
  }finally{f.dispose();}
});
test('she keeps moving before it is drawn: one drawing, which goes where she is; nearly over, it does not ease in somewhere else again', async () => {
  const f=await fixture();try{
    f.setHead({x:500,y:320,r:70});f.display.show(f.cue('moving'));f.ready();
    for(let x=440;x>=200;x-=60){f.setHead({x,y:320,r:70});f.display.sync();}
    assert.equal(f.child().webContents.sent.length,1);f.draw();assert.deepEqual(f.shown,['moving']);
    const at=f.child().getBounds();assert.ok(at.x<400,'beside her head where it is now');
    f.setNow(1000+2_000);f.setObstacles([at]);f.display.sync();
    assert.equal(f.child().visible,true);assert.deepEqual(f.child().getBounds(),at);assert.deepEqual(f.phases(),['in'],'it stays where it is (2026-12-01)');
    f.display.sync();assert.deepEqual(f.child().getBounds(),at);
  }finally{f.dispose();}
});
