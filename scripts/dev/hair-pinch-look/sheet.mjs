// A contact sheet of the shots ./run.mjs leaves: node sheet.mjs out.png columns scale crop-x crop-y crop-w crop-h file@label …
import fs from 'node:fs'; import { chromium } from 'playwright';
const [out,cols,scale,cx,cy,cw,ch,...files]=process.argv.slice(2);
const b=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'}); const p=await b.newPage();
const imgs=files.map(f=>{const [q,l='']=f.split('@');return {src:'data:image/png;base64,'+fs.readFileSync(q,'base64'),l};});
const url=await p.evaluate(async ([imgs,cols,s,cx,cy,cw,ch])=>{const c=document.createElement('canvas');const W=cw*s,H=ch*s+16;c.width=W*cols;c.height=H*Math.ceil(imgs.length/cols);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);let i=0;for(const {src,l} of imgs){const im=new Image();im.src=src;await im.decode();const x=(i%cols)*W,y=Math.floor(i/cols)*H;const k=im.width/ (im.width);g.drawImage(im,cx,cy,cw,ch,x,y+16,W-2,H-18);g.fillStyle='#000';g.font='12px sans-serif';g.fillText(l,x+3,y+12);i++;}return c.toDataURL('image/png').split(',')[1];},[imgs,+cols,+scale,+cx,+cy,+cw,+ch]);
fs.writeFileSync(out,Buffer.from(url,'base64'));await b.close();process.exit(0);
