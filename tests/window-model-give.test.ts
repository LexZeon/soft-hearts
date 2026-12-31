import {Scene,SkinnedMesh,Bone,Skeleton,OrthographicCamera} from 'three'
import {WindowGames} from '../src/unbound/window-mode/window-games'
import {UnboundWindowStage} from '../src/unbound/window-mode/window-stage'
import {GiveOverlay} from '../src/initiative/GiveOverlay'
import test from 'node:test'
import assert from 'node:assert/strict'
function avatar(){
 const mesh=new SkinnedMesh(),bones:Bone[]=[]
 function add(n:string,x:number,y:number,parent:any=mesh){
  const b=new Bone();b.name=n;b.position.set(x,y,0);bones.push(b);parent.add(b);return b
 }
 const c=add('上半身',0,10)
 add('頭',0,5,c)
 const w=add('右手首',-2,0,add('右ひじ',-2,0,add('右腕',-2,2,c)))
 add('右中指１',-.7,0,w);add('右人指１',-.6,.2,w);add('右小指１',-.6,-.2,w)
 add('センター',0,0)
 mesh.updateMatrixWorld(true);mesh.bind(new Skeleton(bones));return mesh
}
function run(mode:string){
 // The figure shown is the mesh last posed (2026-12-14: an offer asks the figure on the window which hand can hold it out; here either can).
 let shown:any=null;const figures=new Map<any,any>()
 const a=avatar(),b=avatar(),scene=new Scene(),games=new WindowGames(scene,()=>shown&&(figures.get(shown)??figures.set(shown,{mesh:shown,canAim:()=>true}).get(shown)))
 const camera=new OrthographicCamera(-20,20,20,-20,.1,100);camera.position.z=50;camera.updateMatrixWorld(true)
 let button:any,loop:any,receive:any
 const answers:any[]=[],noop=()=>{}
 const overlay=new GiveOverlay({append(t:any){button=t}} as any,
   {onGive(f:any){receive=f;return noop},async giveAnswer(x:any){answers.push(x)}} as any,
   {startGive:games.startGive.bind(games),withdrawGive:games.withdrawGive.bind(games),takeGive:games.takeGive.bind(games),giveAnchor:()=>games.giveAnchor(camera,600,600)} as any,
   {frame(f){loop=f;return 1},document:{createElement:()=>({style:{},dataset:{},append:noop,setAttribute:noop})} as any})
 overlay.init()
 const stage:any={games,physics:{attach:noop},pull:{forget:noop},motions:{attach:noop},ownLife:{attach:noop},reactions:{reset:noop},blush:{clear:noop},face:{attach:noop,beats:{canDraw:null}},lively:{sleep:{attach:noop},forget:noop},body:{dispose:noop},mouthLog:{reset:noop},idleHold:{attach:noop},view:{},renderer:{domElement:{style:{opacity:'1'}}},options:{},lidFollow:{forget:noop},tools:{modelGone:noop,modelCleared:noop}}
 const frame=(mesh:any,n=1)=>{for(let i=0;i<n;i++){
 shown=mesh;games.frame(1/60,{mesh,pointer:{x:0,y:0},camera,follow:false});if(mesh)games.after(camera)
 const f=loop;loop=null;f?.()
 }}
 const snapshot=()=>({button:!button.hidden,anchor:!!games.giveAnchor(camera,600,600),active:games.giveActive,prop:scene.getObjectByName('give-snack')?.visible??false,answers:answers.slice()})
 const offer=(id:string)=>receive({type:'offer',id,stage:'hand',prop:'snack',picture:null,playful:false,waitMs:8000})
 frame(a,2);offer('old')
 if(!mode.startsWith('pending'))frame(a,160)
 if(mode==='taken')button.onclick()
 if(mode==='cancel')receive({type:'cancel',id:'old'})
 const prev=snapshot()
 UnboundWindowStage.prototype['clearModel'].call(stage)
 const cleared=snapshot()
 if(mode==='gap-click')button.onclick()
 if(!mode.endsWith('direct'))frame(null)
 const blank=snapshot()
 frame(b,160);const after=snapshot();button.onclick()
 const late=snapshot()
 offer('new');frame(b,160);button.onclick();button.onclick()
 return {mode,prev,cleared,blank,after,late,answers}
}
for(const mode of ['direct','gap','gap-click','taken','cancel','pending','pending-direct']){
 test('retire a give at model removal: '+mode,()=>{
   const {prev,cleared,after,answers}=run(mode)
   if(mode.startsWith('pending'))assert.equal(prev.active,true)
   else if(mode!=='taken'&&mode!=='cancel')assert.equal(prev.button,true)
   assert.equal(cleared.button,false)
   assert.equal(cleared.anchor,false)
   assert.equal(cleared.active,false)
   assert.equal(cleared.prop,false)
   assert.deepEqual(cleared.answers,[{id:'old',outcome:mode==='taken'?'taken':'interrupted'}])
   assert.equal(after.button,false)
   assert.equal(after.prop,false)
   assert.deepEqual(answers,[...cleared.answers,{id:'new',outcome:'taken'}])
 })
}
