import { test } from 'node:test'
import assert from 'node:assert/strict'
import {pageCorners, edgeCovered, scanPage, whitenPaper, detectPage, encodeScan, scanSize} from '../src/scanPage.ts'

const w=400, h=300
const flat = [{x:60,y:55},{x:340,y:55},{x:340,y:245},{x:60,y:245}]
const tilted = [{x:65,y:32},{x:360,y:76},{x:320,y:268},{x:28,y:212}]

function scene(page, {hand=false, overlap=false, clutter=false, background=55}={}) {
  const data = new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const inside = page.every((a,k)=>{
      const b=page[(k+1)%4]
      return (b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x)>=0
    })
    const wall=clutter ? 65+(Math.floor(x/44)+Math.floor(y/53))%2*78 : background
    let rgb=[wall,wall,wall]
    if(hand && x<135 && y>124 && y<195) rgb=[163,106,72]
    if(inside){
      const level=clutter ? 160+Math.round(x*.23) : 213
      rgb=[level,level,level]
      if(x>=93&&x<152&&y>=97&&y<185) rgb=[153,82,59]
      if(x>170&&x<300&&y>100&&y<202&&y%14<3) rgb=[28,24,33]
    }
    if(overlap && x<101 && y>=139 && y<173) rgb=[104,68,41]
    data.set([...rgb,255],4*(y*w+x))
  }
  return data
}

for(const [description,points,options] of [
  ['dark surface',flat,{}],['light wall',flat,{background:238}],
  ['hand behind page',flat,{hand:true}],['tilted page with a hand and patterned background',tilted,{hand:true,clutter:true}],
  ['tilted page on a table',tilted,{}],
]){
  test(description,()=>{
    const data=scene(points,options)
    const found=pageCorners(data,w,h)
    assert.ok(found)
    assert.ok(found.every((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y)<3),JSON.stringify(found))
    assert.equal(edgeCovered(data,w,h,found),false)
  })
}

test('a finger over the edge blocks export without painting over it',()=>{
  const data=scene(flat,{overlap:true})
  assert.ok(edgeCovered(data,w,h,flat))
  const ctx={getImageData:()=>({data})}
  assert.equal(scanPage({width:w,height:h},ctx,flat),false)
})

test('empty and partially clipped pages do not auto-scan',()=>{
  assert.equal(pageCorners(new Uint8ClampedArray(w*h*4),w,h),undefined)
  assert.equal(pageCorners(scene(flat.map(p=>({...p,x:p.x-80}))),w,h),undefined)
})

test('the exported crop removes a hand and wall, preserves ink, and has a pure white margin',()=>{
  const data=scene(tilted,{hand:true,clutter:true})
  let result
  const frame={width:w,height:h}
  const ctx={
    drawImage(){}, getImageData:()=>({data}),
    createImageData:(width,height)=>({data:new Uint8ClampedArray(width*height*4)}),
    putImageData(out){result=out.data},
  }
  globalThis.document={createElement:()=>({getContext:()=>ctx})}
  try {
    const points=detectPage(frame)
    assert.ok(points)
    assert.ok(scanPage(frame,ctx,points))
    const {width,height}=frame
    let ink=0, color=0, darkEdges=0
    for(let y=0;y<height;y++) for(let x=0;x<width;x++){
      const i=4*(y*width+x)
      const r=result[i],g=result[i+1],b=result[i+2]
      const border=Math.min(x,y,width-1-x,height-1-y)
      if(border<2) assert.equal(r+g+b,765)
      if(border<6&&r<150) darkEdges++
      if(r<45)ink++
      if(r===153&&g===82&&b===59)color++
      assert.ok(!(r===163&&g===106&&b===72))
    }
    assert.equal(darkEdges,0)
    assert.ok(ink>300 && color>2000)
  } finally { delete globalThis.document }
})

test('neutral shadows lift without bleaching text or a colored area',()=>{
  const pixels=new Uint8ClampedArray(w*h*4)
  for(let i=0;i<w*h;i++){
    const level=103+Math.round(i%w*.3)
    pixels.set([level,level,level,255],4*i)
  }
  const i=4*(w*100+45)
  pixels.set([23,21,24,255,153,88,62,255],i)
  whitenPaper(pixels,w,h,0)
  assert.ok(pixels[i-4]>=230)
  assert.deepEqual([...pixels.slice(i,i+8)],[23,21,24,255,153,88,62,255])
})

test('3840px long edge retains proportions and adaptive compression fits the PDF budget',async()=>{
  assert.deepEqual(scanSize(1600,1000),{width:3840,height:2400})
  assert.deepEqual(scanSize(1000,1600),{width:2400,height:3840})
  const qualities=[]
  const ctx={drawImage(){},fillRect(){}}
  globalThis.document={createElement:()=>({
    getContext:()=>ctx,
    toBlob(cb,type,q){
      assert.equal(type,'image/jpeg')
      qualities.push(q)
      cb({size:q>.90 ? 5*1024*1024 : 4300000})
    }
  })}
  try{
    const file=await encodeScan({width:1280,height:800})
    assert.deepEqual(qualities,[.95,.9])
    assert.equal(file.width,3840)
    assert.equal(file.height,2400)
    assert.ok(file.blob.size<5*1024*1024-4096)
  }finally{delete globalThis.document}
})

test('a covered edge pauses auto capture and notifies the user',()=>{
  const data=scene(flat,{overlap:true})
  globalThis.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data})})})}
  try {
    let covered=false
    assert.equal(detectPage({width:w,height:h},()=>{covered=true}),undefined)
    assert.equal(covered,true)
  } finally {delete globalThis.document}
})

test('a noisy surface alone does not start a capture',()=>{
  const data=new Uint8ClampedArray(320*180*4)
  let seed=15
  for(let i=0;i<data.length;i+=4){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const n=seed%40
    data.set([n,n,n,255],i)
  }
  assert.equal(pageCorners(data,320,180),undefined)
})
