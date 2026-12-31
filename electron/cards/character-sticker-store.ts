import { makeFolder } from '../foundation/at-once';
import { readFile, lstat, realpath, open, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {atomicWriteFile} from '../foundation/atomic-file';
import {getEmoji,type EmojiId} from '../../shared/stage';
import {validateCharacterStickerPng} from './character-sticker-png';
export interface StickerBinding {characterId:string; modelKey:string;}
export interface SavedSticker {id:string;intent:EmojiId;referenceSha:string;promptRevision:1;binding:StickerBinding;sha256:string;}
export interface StickerRepository {restore?(entry:unknown,bytes:Uint8Array,displaced:(current:SavedSticker,png:Uint8Array)=>Promise<void>):Promise<void>; list(binding:StickerBinding):SavedSticker[]; read(id:string,binding:StickerBinding):Promise<Uint8Array>; save(bytes:Uint8Array,binding:StickerBinding,intent:EmojiId,referenceSha:string,current:()=>boolean):Promise<SavedSticker>;}
/**
 * 关掉不等于删掉: a picture another one takes the place of is kept, never just deleted. The keeper puts it somewhere it can be found
 * back (the recycle bin, electron/memory/recycle/sticker-items-wiring.ts) and only then calls `commit`; when it throws, nothing changes. Without one,
 * the replaced file stays where it is.
 */
export type StickerKeep=(replaced:SavedSticker,png:Uint8Array,commit:()=>Promise<void>)=>Promise<void>;
const entryOK=(e:any):e is SavedSticker=>!!e&&Object.keys(e).sort().join()==='binding,id,intent,promptRevision,referenceSha,sha256'&&idOK(e.id)&&!!getEmoji(e.intent)&&e.promptRevision===1&&/^[a-f0-9]{64}$/.test(e.sha256)&&/^[a-f0-9]{64}$/.test(e.referenceSha)&&!!e.binding&&Object.keys(e.binding).sort().join()==='characterId,modelKey'&&typeof e.binding.characterId==='string'&&e.binding.characterId.length<=160&&!!e.binding.characterId&&typeof e.binding.modelKey==='string'&&e.binding.modelKey.length<=200&&!!e.binding.modelKey;
const same=(a:StickerBinding,b:StickerBinding)=>a.characterId===b.characterId&&a.modelKey===b.modelKey;
const idOK=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
export class CharacterStickerStore implements StickerRepository {
 private usable=true; private entries:SavedSticker[]=[]; private queue:Promise<unknown>=Promise.resolve();private readonly root:string;
 constructor(directory:string,private readonly keep?:StickerKeep){this.root=path.join(directory,'character-stickers');}
 private async folder(){await makeFolder(this.root);const s=await lstat(this.root);if(!s.isDirectory()||s.isSymbolicLink()||path.resolve(await realpath(this.root)).toLowerCase()!==path.resolve(this.root).toLowerCase())throw Error('贴图库目录不是本人直接目录。');}
 private async exact(name:string,max:number){await this.folder();const f=path.join(this.root,name),before=await lstat(f);if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size>max)throw Error('贴图文件归属或大小不正确。');const h=await open(f,'r');try{const s=await h.stat();if(s.dev!==before.dev||s.ino!==before.ino||s.nlink!==1||s.size>max)throw Error('贴图文件已变化。');const b=await h.readFile();const after=await lstat(f);if(after.ino!==s.ino||after.dev!==s.dev||after.isSymbolicLink()||after.nlink!==1||b.length!==s.size)throw Error('贴图文件读取期间变化。');return b;}finally{await h.close();}}
 async load(){try{const raw=await this.exact('index.json',262144);const v=JSON.parse(raw.toString('utf8'));if(!v||v.version!==1||!Array.isArray(v.entries)||v.entries.length>256||Object.keys(v).sort().join()!=='entries,version')throw Error('贴图库索引无效。');const seen=new Set<string>();for(const e of v.entries){if(!entryOK(e)||seen.has(e.id))throw Error('贴图库索引内容无效。');seen.add(e.id);}this.entries=structuredClone(v.entries);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){this.usable=false;throw e;}}}
 list(binding:StickerBinding){return structuredClone((this.usable?this.entries:[]).filter(e=>same(e.binding,binding)));}
 async read(id:string,binding:StickerBinding){const e=this.entries.find(e=>e.id===id&&same(e.binding,binding));if(!e||!idOK(id))throw Error('这张贴图不属于当前角色模型。');const b=await this.exact(id+'.png',16777216);if(validateCharacterStickerPng(b,'result').sha256!==e.sha256)throw Error('已保存贴图内容变化。');return b;}
 save(bytes:Uint8Array,binding:StickerBinding,intent:EmojiId,referenceSha:string,current:()=>boolean):Promise<SavedSticker>{const frozen=Buffer.from(bytes),identity=structuredClone(binding);const run=async()=>{if(!this.usable)throw Error('贴图库索引不可读，原文件保留。');if(!current()||!getEmoji(intent)||!/^[a-f0-9]{64}$/.test(referenceSha))throw Error('贴图保存请求已经失效。');const png=validateCharacterStickerPng(frozen,'result');await this.folder();if(!current())throw Error('角色已经变化。');const id=randomUUID(),f=path.join(this.root,id+'.png');const h=await open(f,'wx',0o600);try{await h.writeFile(frozen);await h.sync();}finally{await h.close();}let committed=false;try{if(!current())throw Error('角色已经变化。');const item:SavedSticker={id,intent,referenceSha,promptRevision:1,binding:identity,sha256:png.sha256};const next=this.entries.filter(e=>!same(e.binding,identity)||e.intent!==intent);if(next.length>=256)throw Error('贴图库已达本机上限。');next.push(item);if(!current())throw Error('角色已经变化。');const replaced=this.entries.filter(e=>!next.includes(e));
  // The picture this one takes the place of is first put where it can be found back (StickerKeep); its file leaves the library only after that
  // (DeepSeek review c638 item 11: replaced files piled up unseen). One that no longer reads stays on disk. The limit counts entries.
  const kept:SavedSticker[]=[];let commit=async()=>{if(!current())throw Error('角色已经变化。');await this.index(next);committed=true;};
  for(const old of this.keep?replaced:[]){const bytes=await this.exact(old.id+'.png',16777216).catch(()=>null);if(!bytes)continue;const then=commit;commit=()=>this.keep!(old,bytes,then);kept.push(old);}
  await commit();for(const old of kept)await unlink(path.join(this.root,old.id+'.png')).catch(()=>undefined);
  return structuredClone(item);}finally{if(!committed)await unlink(f).catch(()=>undefined);}};const result=this.queue.then(run);this.queue=result.catch(()=>undefined);return result;}
 private async index(entries:SavedSticker[]){await atomicWriteFile(path.join(this.root,'index.json'),JSON.stringify({version:1,entries}));this.entries=entries;}
 /** A replaced picture found back: it takes its emoji's place again. `displaced` keeps what is there now before anything changes (throwing changes nothing). */
 restore(entry:unknown,bytes:Uint8Array,displaced:(current:SavedSticker,png:Uint8Array)=>Promise<void>):Promise<void>{const png=Buffer.from(bytes);const run=async()=>{
  if(!this.usable)throw Error('贴图库索引不可读，原文件保留。');if(!entryOK(entry)||validateCharacterStickerPng(png,'result').sha256!==entry.sha256)throw Error('回收站里这一项的数据不完整，原文件已保留。');
  const there=this.entries.filter(e=>same(e.binding,entry.binding)&&e.intent===entry.intent);if(there.some(e=>e.id===entry.id))return;
  const next=[...this.entries.filter(e=>!there.includes(e)),structuredClone(entry)];if(next.length>256)throw Error('贴图库已达本机上限。');
  for(const current of there)await displaced(structuredClone(current),await this.exact(current.id+'.png',16777216));
  await this.folder();await writeFile(path.join(this.root,entry.id+'.png'),png,{mode:0o600});await this.index(next);
  for(const current of there)await unlink(path.join(this.root,current.id+'.png')).catch(()=>undefined);
 };const result=this.queue.then(run);this.queue=result.catch(()=>undefined);return result;}
}
