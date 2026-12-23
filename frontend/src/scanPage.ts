export type Point = { x: number; y: number }

type Line = { slope: number; intercept: number; score: number }
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y)

// Find long, straight runs of edges. A hand joined to the paper or a busy
// background need not have a different brightness from the image perimeter.
function candidateLines(data: Uint8ClampedArray, w: number, h: number, vertical: boolean) {
  const span = vertical ? h : w
  const depth = vertical ? w : h
  const stride = vertical ? 4 : 4*w
  const edges = new Uint8Array(span*depth)
  const samples: number[] = []
  for (let x=1; x<span-1; x++) {
    for (let y=3; y<depth-3; y++) {
      const i = vertical ? 4*(x*w+y) : 4*(y*w+x)
      let change = 0
      for (let c=i; c<i+3; c++) {
        change = Math.max(change, Math.abs(data[c+stride]+data[c+2*stride]-data[c-stride]-data[c-2*stride]))
      }
      edges[x*depth+y] = Math.min(255,change)
    }
    // Keep one local maximum per transition, including low contrast edges.
    for (let y=2; y<depth-2; y++) {
      const i = x*depth+y
      if (edges[i]>=24 && edges[i]>edges[i-1] && edges[i]>=edges[i+1]) samples.push(i)
    }
  }

  // Highly textured frames do not give reliable outer edges.
  if (samples.length>span*depth*.16) samples.length=0
  const xs = new Int16Array(samples.length)
  const ys = new Int16Array(samples.length)
  const weights = new Float32Array(samples.length)
  for (let i=0; i<samples.length; i++) {
    xs[i] = Math.floor(samples[i]/depth)
    ys[i] = samples[i]%depth
    weights[i] = Math.min(1,.55+edges[samples[i]]/160)
  }
  const peaks: Line[] = []
  const bins = new Float32Array(depth)
  const middle = span/2
  const steps = Math.ceil(span*.72/3)
  for (let k=-steps; k<=steps; k++) {
    const slope = k*.72/steps
    bins.fill(0)
    for (let i=0; i<xs.length; i++) {
      const y = Math.round(ys[i]-(xs[i]-middle)*slope)
      if (y>=0 && y<depth) bins[y]+=weights[i]
    }
    for (let y=2; y<depth-2; y++) {
      const score = bins[y]+bins[y-1]+bins[y+1]
      if (score>span*.095 && bins[y]>=bins[y-1] && bins[y]>bins[y+1]) {
        peaks.push({slope,intercept:y-middle*slope,score})
      }
    }
  }

  const low: Line[] = [], high: Line[] = []
  for (const p of peaks.sort((a,b)=>b.score-a.score).slice(0,180)) {
    const center = p.intercept + middle*p.slope
    const group = center < depth/2 ? low : high
    if (group.length>=6 || group.some(q =>
      Math.abs(q.intercept+middle*q.slope-center)<4 && Math.abs(q.slope-p.slope)*span<12)) continue
    // Refine the quantized peak with a least-squares line through its inliers.
    let n=0, sx=0, sy=0, xx=0, xy=0
    for (let i=0; i<xs.length; i++) {
      const x=xs[i], y=ys[i]
      if (Math.abs(p.slope*x+p.intercept-y)>1.8) continue
      n++
      sx+=x
      sy+=y
      xx+=x*x
      xy+=x*y
    }
    if (n<4 || n*xx===sx*sx) continue
    const slope = (n*xy-sx*sy)/(n*xx-sx*sx)
    group.push({slope,intercept:(sy-slope*sx)/n,score:p.score})
    if (low.length===6 && high.length===6) break
  }
  function support(a: Point,b: Point) {
    let hits=0, start=0, end=0
    for (let j=0; j<40; j++) {
      const t=(j+.5)/40
      const u=Math.round(a.x+(b.x-a.x)*t), v=Math.round(a.y+(b.y-a.y)*t)
      const i=vertical ? v*depth+u : u*depth+v
      if (Math.max(edges[i-1],edges[i],edges[i+1])>=24) {
        hits++
        if (j<6) start++
        if (j>=34) end++
      }
    }
    return hits>=27 && start>=2 && end>=2 ? hits/40 : 0
  }
  return {low,high,support}
}

function intersection(row: Line, col: Line) {
  const x = (col.intercept+row.intercept*col.slope)/(1-col.slope*row.slope)
  return {x, y:row.slope*x+row.intercept}
}

export function pageCorners(data: Uint8ClampedArray, w: number, h: number) {
  if (w<24 || h<24) return
  // Suppress sensor noise and fine print before voting for page edges.
  const smooth=new Uint8ClampedArray(data.length)
  const row=4*w
  for (let y=1; y<h-1; y++) {
    for (let i=y*row+4; i<(y+1)*row-4; i++) {
      smooth[i]=(data[i-row-4]+data[i-row]+data[i-row+4]+data[i-4]+data[i]+data[i+4]
        +data[i+row-4]+data[i+row]+data[i+row+4])/9
    }
  }
  const rows=candidateLines(smooth,w,h,false)
  const cols=candidateLines(smooth,w,h,true)
  let best=0, result: Point[] | undefined
  for (const top of rows.low) for (const bottom of rows.high) {
    if (Math.abs(top.slope-bottom.slope)>.5) continue
    for (const left of cols.low) for (const right of cols.high) {
      if (Math.abs(left.slope-right.slope)>.5) continue
      const a=intersection(top,left), b=intersection(top,right)
      const c=intersection(bottom,right), d=intersection(bottom,left)
      const points=[a,b,c,d]
      if (points.some(p=>p.x<3 || p.y<3 || p.x>=w-3 || p.y>=h-3)) continue
      const area=((c.x-a.x)*(d.y-b.y)-(c.y-a.y)*(d.x-b.x))/2
      if (area<w*h*.12) continue
      const ab=distance(a,b), bc=distance(b,c), cd=distance(c,d), da=distance(d,a)
      if (Math.min(ab/cd,cd/ab,bc/da,da/bc)<.62 || area<(ab+cd)*(bc+da)*.20) continue
      const ratio=Math.max((ab+cd)/(bc+da),(bc+da)/(ab+cd))
      if (ratio>1.95) continue
      const sides=[rows.support(a,b),cols.support(b,c),rows.support(c,d),cols.support(d,a)]
      if (sides.includes(0)) continue
      const score = Math.sqrt(area) * (sides.reduce((sum,n)=>sum+n,0)/4)**2
      if (score>best) {
        best=score
        result=points
      }
    }
  }
  return result
}

// Map the unit square to the detected page, preserving straight lines.
export function projection([a,b,c,d]: Point[]) {
  const dx = b.x-c.x, dy = b.y-c.y, ex = d.x-c.x, ey = d.y-c.y
  const sx = a.x-b.x+c.x-d.x, sy = a.y-b.y+c.y-d.y
  const det = dx*ey-ex*dy
  const g = (sx*ey-ex*sy)/det, h = (dx*sy-sx*dy)/det
  return (u: number,v: number) => {
    const z = 1+g*u+h*v
    return {
      x: (a.x*(1-u-v)+b.x*(1+g)*u+d.x*(1+h)*v)/z,
      y: (a.y*(1-u-v)+b.y*(1+g)*u+d.y*(1+h)*v)/z,
    }
  }
}

// A continuous patch crossing the border may be a finger. Never fill in
// missing document pixels. Compare with nearby paper, independently of skin tone.
export function edgeCovered(data: Uint8ClampedArray, w: number, h: number, points: Point[]) {
  const index = (x: number,y: number) => 4*(Math.min(h-1,Math.max(0,Math.round(y)))*w+Math.min(w-1,Math.max(0,Math.round(x))))
  const delta = (a: number,b: number) => Math.max(
    Math.abs(data[a]-data[b]), Math.abs(data[a+1]-data[b+1]), Math.abs(data[a+2]-data[b+2]))
  for (let side=0; side<4; side++) {
    const a=points[side], b=points[(side+1)%4]
    const dx=b.x-a.x, dy=b.y-a.y
    const stride=Math.max(2,Math.min(distance(a,b),distance(b,points[(side+2)%4]))*.018)
    const nx=-dy*stride/distance(a,b), ny=dx*stride/distance(a,b)
    const inner: number[]=[], crossing: boolean[]=[]
    for (let i=0; i<80; i++) {
      const t=(i+.5)/80
      const x=a.x+dx*t, y=a.y+dy*t
      const outside=index(x-nx,y-ny), inside=index(x+nx,y+ny)
      inner.push(inside)
      crossing.push(delta(outside,inside)<34 && delta(inside,index(x+nx*2,y+ny*2))<32)
    }
    let run=0
    for (let i=0; i<80; i++) {
      run=crossing[i] ? run+1 : 0
      if (run<4) continue
      const current=inner[i-2]
      const difference = (offset: number) => delta(current,inner[Math.max(0,Math.min(79,i-2+offset))])
      if (Math.max(difference(-12),difference(12))>48 &&
          (i<14 || i>66 || Math.min(difference(-16),difference(16))>35)) return true
    }
  }
  return false
}

export function detectPage(frame: HTMLCanvasElement, onCovered?: () => void) {
  const preview = document.createElement('canvas')
  const scale = Math.min(1,400/Math.max(frame.width,frame.height))
  const w = preview.width = Math.round(frame.width*scale)
  const h = preview.height = Math.round(frame.height*scale)
  const small = preview.getContext('2d')
  if (!small) return undefined
  small.drawImage(frame,0,0,w,h)
  const data=small.getImageData(0,0,w,h).data
  const corners=pageCorners(data,w,h)
  if (!corners) return
  if (edgeCovered(data,w,h,corners)) {
    onCovered?.()
    return
  }
  // Step inside the sampled edge to avoid mixing table pixels into the crop.
  const map=projection(corners)
  const u=1.8/Math.min(distance(corners[0],corners[1]),distance(corners[2],corners[3]))
  const v=1.8/Math.min(distance(corners[1],corners[2]),distance(corners[3],corners[0]))
  return [map(u,v),map(1-u,v),map(1-u,1-v),map(u,1-v)]
    .map(p => ({ x:(p.x+.5)*frame.width/w, y:(p.y+.5)*frame.height/h }))
}

export function scanPage(frame: HTMLCanvasElement, ctx: CanvasRenderingContext2D, points: Point[]) {
  for (let i = 0; i < 4; i++) {
    const p = points[i], q = points[(i+1)%4], r = points[(i+2)%4]
    if ((q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x) < frame.width*frame.height*0.005) return false
  }
  const [a,b,c,d] = points
  const rawWidth = Math.max(distance(a,b),distance(d,c))
  const rawHeight = Math.max(distance(a,d),distance(b,c))
  const scale = Math.min(1,scanLongEdge/Math.max(rawWidth,rawHeight),Math.sqrt(12000000/(rawWidth*rawHeight)))
  const width = Math.round(rawWidth*scale)
  const height = Math.round(rawHeight*scale)
  const map = projection(points)
  const source = ctx.getImageData(0,0,frame.width,frame.height).data
  if (edgeCovered(source,frame.width,frame.height,points)) return false
  const out = ctx.createImageData(width,height)
  // Replace the surrounding table with an even white margin.
  const pad = Math.max(2, Math.round(Math.min(width,height)*0.015))
  if (Math.min(width,height) <= pad*2+1) return false
  out.data.fill(255)
  for (let y = pad; y < height-pad; y++) {
    for (let x = pad; x < width-pad; x++) {
      const p = map((x-pad)/(width-2*pad-1),(y-pad)/(height-2*pad-1))
      const px = Math.max(0,Math.min(frame.width-1.001,p.x))
      const py = Math.max(0,Math.min(frame.height-1.001,p.y))
      const i = 4*(Math.floor(py)*frame.width+Math.floor(px)), j = i+4*frame.width
      const fx = px%1, fy = py%1, dst = 4*(y*width+x)
      for (let channel = 0; channel < 3; channel++) {
        const top = source[i+channel]*(1-fx)+source[i+4+channel]*fx
        const bottom = source[j+channel]*(1-fx)+source[j+4+channel]*fx
        out.data[dst+channel] = top*(1-fy)+bottom*fy
      }
    }
  }
  whitenPaper(out.data,width,height,pad)
  sharpenText(out.data,width,height,pad)
  frame.width = width
  frame.height = height
  ctx.putImageData(out,0,0)
  return true
}

// Estimate local paper brightness using neutral pixels only, excluding the white border.
export function whitenPaper(data: Uint8ClampedArray, width: number, height: number, pad: number) {
  const step = Math.max(20, Math.round(Math.min(width,height)/20))
  const cols = Math.ceil(width/step), rows = Math.ceil(height/step)
  const levels = new Float32Array(cols*rows)
  const histogram = new Uint32Array(256)
  for (let row=0; row<rows; row++) {
    for (let col=0; col<cols; col++) {
      histogram.fill(0)
      let count=0, total=0
      for (let y=Math.max(pad,row*step); y<Math.min(height-pad,(row+1)*step); y+=2) {
        for (let x=Math.max(pad,col*step); x<Math.min(width-pad,(col+1)*step); x+=2) {
          const i=4*(y*width+x)
          const low=Math.min(data[i],data[i+1],data[i+2])
          total++
          if (low<80 || Math.max(data[i],data[i+1],data[i+2])-low>32) continue
          histogram[low]++
          count++
        }
      }
      let paper=255
      if (count>=Math.max(8,total*0.46)) {
        let remaining=count*0.12
        while (paper>80 && (remaining-=histogram[paper])>0) paper--
      }
      levels[row*cols+col]=paper
    }
  }
  for (let y=pad; y<height-pad; y++) {
    const v=Math.max(0,Math.min(rows-1,(y+0.5)/step-0.5))
    const top=Math.floor(v), bottom=Math.min(rows-1,top+1), fy=v-top
    for (let x=pad; x<width-pad; x++) {
      const i=4*(y*width+x)
      const low=Math.min(data[i],data[i+1],data[i+2])
      const chroma=Math.max(data[i],data[i+1],data[i+2])-low
      if (low<72 || chroma>=36) continue
      const u=Math.max(0,Math.min(cols-1,(x+0.5)/step-0.5))
      const left=Math.floor(u), right=Math.min(cols-1,left+1), fx=u-left
      const a=levels[top*cols+left]*(1-fx)+levels[top*cols+right]*fx
      const b=levels[bottom*cols+left]*(1-fx)+levels[bottom*cols+right]*fx
      const paper=a*(1-fy)+b*fy
      // Scale the local white point without flattening light gray detail.
      const weight=Math.min(1,(36-chroma)/20,(low-70)/32,Math.max(0,1-(paper-low)/76))
      const gain=weight*Math.min(148,Math.max(0,250-paper),255-low)
      for (let k=i;k<i+3;k++) data[k]+=gain
    }
  }
}

// A mild, bounded edge boost for neutral lettering. Read each row before
// editing it so the result does not depend on the direction of traversal.
function sharpenText(data: Uint8ClampedArray, width: number, height: number, pad: number) {
  const rows=Array.from({length:3},()=>new Uint8Array(width))
  for (let y=pad; y<height-pad; y++) {
    const row=rows[y%3], middle=rows[(y+2)%3], top=rows[(y+1)%3]
    for (let x=pad; x<width-pad; x++) {
      const i=4*(y*width+x)
      row[x]=(data[i]+2*data[i+1]+data[i+2])>>2
    }
    if (y<pad+2) continue
    for (let x=pad+1; x<width-pad-1; x++) {
      const i=4*((y-1)*width+x)
      if (Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>28) continue
      const detail=middle[x]-(top[x]+row[x]+middle[x-1]+middle[x+1])*.25
      if (Math.abs(detail)<7) continue
      const change=Math.max(-10,Math.min(10,detail*.23))
      for (let k=i; k<i+3; k++) data[k]+=change
    }
  }
}

// Keep the document aspect ratio. A lower resolution camera is resampled
// only once, after rectification and exposure correction.
export const scanLongEdge=3840
export function scanSize(width: number, height: number) {
  const scale=scanLongEdge/Math.max(width,height)
  return { width:Math.max(1,Math.round(width*scale)), height:Math.max(1,Math.round(height*scale)) }
}

export async function encodeScan(frame: HTMLCanvasElement, crop?: {left:number; top:number; width:number; height:number}) {
  const {left,top,width,height}=crop ?? {left:0,top:0,width:frame.width,height:frame.height}
  const size=scanSize(width,height)
  const output=document.createElement('canvas')
  output.width=size.width
  output.height=size.height
  try {
    const ctx=output.getContext('2d')
    if (!ctx) return
    const pad=crop ? Math.round(Math.min(output.width,output.height)*.015) : 0
    ctx.fillStyle='white'
    ctx.fillRect(0,0,output.width,output.height)
    ctx.imageSmoothingEnabled=true
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(frame,left,top,width,height,pad,pad,output.width-2*pad,output.height-2*pad)
    // Leave room for the PDF wrapper within the shared 5 MiB upload limit.
    for (const quality of [.95,.90,.84,.76,.66,.56]) {
      const blob=await new Promise<Blob|null>(resolve=>output.toBlob(resolve,'image/jpeg',quality))
      if (!blob) break
      if (blob.size<=5*1024*1024-4096) return {blob,...size}
    }
  } finally {
    output.width=output.height=0
  }
}
