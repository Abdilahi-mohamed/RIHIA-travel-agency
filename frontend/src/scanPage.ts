export type Point = { x: number; y: number }

// Estimate the surface from the frame perimeter, allowing either contrast polarity.
export function pageCorners(data: Uint8ClampedArray, w: number, h: number) {
  const gray = new Uint8Array(w*h)
  const border: number[] = []
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[4*i] + 2*data[4*i+1] + data[4*i+2]) >> 2
    if (i < w || i >= w*(h-1) || i%w === 0 || i%w === w-1) border.push(gray[i])
  }
  border.sort((a,b) => a-b)
  const surface = border[Math.floor(border.length/2)]
  const deviations = border.map(value => Math.abs(value-surface)).sort((a,b) => a-b)
  const noise = deviations[Math.floor(deviations.length/2)]
  const contrast = new Uint8Array(gray.length)
  for (let i = 0; i < gray.length; i++) contrast[i] = Math.abs(gray[i]-surface)
  // Prefer strong boundaries. Retry with a lower cutoff on similar surfaces.
  for (const cutoff of [Math.max(32,noise*3), Math.max(12,noise*2)]) {
    const corners = findPage(contrast.slice(),w,h,cutoff)
    if (corners) return corners
  }
  return undefined
}

function findPage(gray: Uint8Array, w: number, h: number, threshold: number) {
  const queue = new Int32Array(gray.length)
  let best = gray.length * 0.12
  let result: Point[] | undefined
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] < threshold) continue
    queue[0] = i
    gray[i] = 0
    let count = 1
    const scores = [-Infinity,-Infinity,-Infinity,-Infinity]
    const corners: Point[] = []
    for (let k = 0; k < count; k++) {
      const p = queue[k], x = p%w, y = Math.floor(p/w)
      const values = [-x-y,x-y,x+y,y-x]
      for (let j = 0; j < 4; j++) {
        if (values[j] > scores[j]) {
          scores[j] = values[j]
          corners[j] = { x, y }
        }
      }
      for (const q of [p-w,p+w,x ? p-1 : -1,x < w-1 ? p+1 : -1]) {
        if (gray[q] >= threshold) {
          gray[q] = 0
          queue[count++] = q
        }
      }
    }
    if (count <= best || corners.some(p => p.x < 2 || p.y < 2 || p.x >= w-2 || p.y >= h-2)) continue
    let area = 0
    let valid = true
    for (let j = 0; j < 4; j++) {
      const a = corners[j], b = corners[(j+1)%4], c = corners[(j+2)%4]
      area += (a.x*b.y-a.y*b.x)/2
      if ((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x) < w*h*0.06) valid = false
    }
    if (valid && count > area*0.5 && count < area*1.25) {
      best = count
      result = corners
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

export function detectPage(frame: HTMLCanvasElement) {
  const preview = document.createElement('canvas')
  const scale = Math.min(1,400/Math.max(frame.width,frame.height))
  const w = preview.width = Math.round(frame.width*scale)
  const h = preview.height = Math.round(frame.height*scale)
  const small = preview.getContext('2d')
  if (!small) return undefined
  small.drawImage(frame,0,0,w,h)
  const corners = pageCorners(small.getImageData(0,0,w,h).data,w,h)
  if (!corners) return undefined
  return corners.map(p => ({ x: (p.x+0.5)*frame.width/w, y: (p.y+0.5)*frame.height/h }))
}

export function scanPage(frame: HTMLCanvasElement, ctx: CanvasRenderingContext2D, points: Point[]) {
  for (let i = 0; i < 4; i++) {
    const p = points[i], q = points[(i+1)%4], r = points[(i+2)%4]
    if ((q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x) < frame.width*frame.height*0.005) return false
  }
  const [a,b,c,d] = points
  const length = (p: Point,q: Point) => Math.hypot(p.x-q.x,p.y-q.y)
  const width = Math.round(Math.max(length(a,b),length(d,c)))
  const height = Math.round(Math.max(length(a,d),length(b,c)))
  if (width*height > 8000000) return false
  const map = projection(points)
  const source = ctx.getImageData(0,0,frame.width,frame.height).data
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
  frame.width = width
  frame.height = height
  ctx.putImageData(out,0,0)
  return true
}

// Estimate local paper brightness using neutral pixels only, excluding the white border.
export function whitenPaper(data: Uint8ClampedArray, width: number, height: number, pad: number) {
  const step = Math.max(24, Math.round(Math.min(width,height)/14))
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
          if (low<120 || Math.max(data[i],data[i+1],data[i+2])-low>22) continue
          histogram[low]++
          count++
        }
      }
      let paper=255
      if (count>=Math.max(8,total*0.55)) {
        let remaining=count*0.12
        while (paper>120 && (remaining-=histogram[paper])>0) paper--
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
      if (low<120 || chroma>=26) continue
      const u=Math.max(0,Math.min(cols-1,(x+0.5)/step-0.5))
      const left=Math.floor(u), right=Math.min(cols-1,left+1), fx=u-left
      const a=levels[top*cols+left]*(1-fx)+levels[top*cols+right]*fx
      const b=levels[bottom*cols+left]*(1-fx)+levels[bottom*cols+right]*fx
      const paper=a*(1-fy)+b*fy
      // Scale the local white point without flattening light gray detail.
      const weight=Math.min(1,(26-chroma)/14,(low-110)/35,Math.max(0,1-(paper-low)/65))
      const gain=weight*Math.min(88,255-paper)
      for (let k=i;k<i+3;k++) data[k]+=gain
    }
  }
}
