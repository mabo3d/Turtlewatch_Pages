// Normalized display coordinates, top-left origin, relative to the original
// page (PDF intrinsic orientation / image decoded display orientation).
export const ROTATIONS=Object.freeze([0,90,180,270]);
const clamp=n=>Math.min(1,Math.max(0,n));
export function originalBox(box,rotation=0){
 if(!ROTATIONS.includes(rotation)||!Array.isArray(box)||box.length!==4||box.some(n=>!Number.isFinite(n))||box[0]>=box[2]||box[1]>=box[3])return null;
 const [x0,y0,x1,y1]=box.map(clamp);if(x0>=x1||y0>=y1)return null;
 const result=(rotation===90?[y0,1-x1,y1,1-x0]:rotation===180?[1-x1,1-y1,1-x0,1-y0]:rotation===270?[1-y1,x0,1-y0,x1]:[x0,y0,x1,y1]).map(n=>Math.round(n*1e6)/1e6);return result[0]<result[2]&&result[1]<result[3]?result:null;
}
export function unionBoxes(boxes){const valid=boxes.filter(Boolean);return valid.length?[Math.min(...valid.map(b=>b[0])),Math.min(...valid.map(b=>b[1])),Math.max(...valid.map(b=>b[2])),Math.max(...valid.map(b=>b[3]))]:null;}
export function normalizeBox(box,w,h,rotation=0){if(!w||!h||!box)return null;return originalBox([box.x0/w,box.y0/h,box.x1/w,box.y1/h],rotation);}
const fold=v=>String(v??'').trim().replace(/\s+/g,' ');
// Only exact unique matching of a sequence of real OCR words. Otherwise retain
// the line box, explicitly labelled as approximate rather than inventing fields.
export function locateField(value,line){
 const wanted=fold(value);if(!wanted)return {precision:'none',box:null};
 const words=line.words??[],hits=[];
 for(let i=0;i<words.length;i++)for(let j=i;j<Math.min(words.length,i+15);j++){
  const t=fold(words.slice(i,j+1).map(w=>w.text).join(' '));
  if(t===wanted&&words.slice(i,j+1).every(w=>w.box))hits.push(unionBoxes(words.slice(i,j+1).map(w=>w.box)));
  if(t.length>wanted.length+5)break;
 }
 return hits.length===1?{precision:'word',box:hits[0]}:line.box?{precision:'line',box:line.box}:{precision:'page',box:null};
}
export function drawSourceBox(canvas,box){
 if(!box)return;const ctx=canvas.getContext('2d'),[x,y,x1,y1]=box,w=canvas.width,h=canvas.height;
 ctx.save();ctx.strokeStyle='#00e5ff';ctx.fillStyle='rgba(0,229,255,.15)';ctx.lineWidth=Math.max(2,w/500);ctx.fillRect(x*w,y*h,(x1-x)*w,(y1-y)*h);ctx.strokeRect(x*w,y*h,(x1-x)*w,(y1-y)*h);ctx.restore();
}
