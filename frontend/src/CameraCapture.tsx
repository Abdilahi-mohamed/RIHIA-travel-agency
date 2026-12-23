import { useEffectEvent, useEffect, useId, useRef, useState } from 'react'
import './camera.css'
import { scanPage, detectPage, encodeScan, scanLongEdge, scanSize, type Point } from './scanPage'

type CameraProps = {
  documentScan?: boolean
  subject: string
  filename: string
  facingMode: 'user' | 'environment'
  onCapture: (file: File) => void
}

const cropEdges = ['top', 'right', 'bottom', 'left'] as const
const oppositeEdge = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const
const emptyCrop = { top: 0, right: 0, bottom: 0, left: 0 }

function errorName(cause: unknown) {
  return cause && typeof cause === 'object' && 'name' in cause ? String(cause.name) : ''
}

function cameraMessage(cause: unknown) {
  switch (errorName(cause)) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'Camera blocked. Allow camera access for this site in your browser and device settings, then retry.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'No available camera found. Connect a camera or open this page on your phone.'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
    case 'TimeoutError':
      return 'Camera unavailable. Close other camera apps and tabs, check the camera privacy switch, then retry.'
    default:
      return 'Camera could not open. Retry or open this page directly in Chrome, Edge or Safari.'
  }
}

export default function CameraCapture(props: CameraProps) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="secondary camera-trigger" aria-label={`Open camera for ${props.subject.toLowerCase()}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      Open camera
    </button>
    {open && <CameraDialog {...props} onClose={() => setOpen(false)} />}
  </>
}

function CameraDialog({ documentScan: passport = false, subject, filename, facingMode: preferredFacingMode, onCapture, onClose }: CameraProps & { onClose: () => void }) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const nativeInput = useRef<HTMLInputElement>(null)
  const [cameraError, setCameraError] = useState('')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [encoding, setEncoding] = useState(false)
  const [photo, setPhoto] = useState<{ width: number; height: number }>()
  const [crop, setCrop] = useState<typeof emptyCrop>()
  const [cameraAttempt, setCameraAttempt] = useState(0)
  const [requestedFacingMode, setRequestedFacingMode] = useState<CameraProps['facingMode']>()
  const [activeFacingMode, setActiveFacingMode] = useState<CameraProps['facingMode']>()
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchEnabled, setTorchEnabled] = useState(false)
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [adjust, setAdjust] = useState(false)

  const [auto, setAuto] = useState(false)
  const [holding, setHolding] = useState(false)
  const [covered, setCovered] = useState(false)
  const [settingTorch, setSettingTorch] = useState(false)

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  const reviewing = !!photo
  useEffect(() => {
    if (reviewing) return
    const preview = video.current!
    let active = true
    let stream: MediaStream | undefined
    let timeout: number | undefined
    function release() {
      window.clearTimeout(timeout)
      preview.srcObject = null
      stream?.getTracks().forEach(track => track.stop())
      stream = undefined
    }

    function failed(message: string) {
      if (!active) return
      release()
      setReady(false)
      setAuto(false)
      setCameraError(message)
    }

    async function startCamera() {
      const devices = navigator.mediaDevices
      if (!devices?.getUserMedia) {
        failed('Camera access is unavailable here. Open this page directly in Chrome, Edge or Safari over HTTPS.')
        return
      }
      const choices: (MediaTrackConstraints | true)[] = [{
        facingMode: requestedFacingMode ? { exact: requestedFacingMode } : { ideal: preferredFacingMode },
        width: { ideal: passport ? scanLongEdge : 1920 },
        height: { ideal: passport ? 2160 : 1080 },
      }, true]
      let lastError: unknown
      for (const video of choices) {
        if (!active) return
        try {
          const camera = await devices.getUserMedia({ audio: false, video })
          if (!active) {
            camera.getTracks().forEach(track => track.stop())
            return
          }
          stream = camera
          const track = camera.getVideoTracks()[0]
          if (!track || track.readyState !== 'live') throw new DOMException('No video', 'NotReadableError')
          // Camera metadata and flash are optional even when streaming works.
          try {
            const facing = track.getSettings?.().facingMode
            const caps: (MediaTrackCapabilities & { torch?: boolean }) | undefined = track.getCapabilities?.()
            setActiveFacingMode(facing === 'user' || facing === 'environment' ? facing : undefined)
            setTorchSupported(caps?.torch === true)
          } catch {
            setTorchSupported(false)
          }
          preview.muted = true
          preview.srcObject = camera
          await Promise.race([
            preview.play(),
            new Promise<never>((_, reject) => {
              timeout = window.setTimeout(() => reject(new DOMException('Preview stalled', 'TimeoutError')), 6000)
            }),
          ])
          window.clearTimeout(timeout)
          if (!active) return
          if (!camera.active) throw new DOMException('Camera stopped', 'NotReadableError')
          track.addEventListener('ended', () => {
            if (active && stream === camera) failed('Camera disconnected. Check your camera, then retry.')
          }, { once: true })
          setReady(true)
          return
        } catch (cause) {
          if (!active) return
          release()
          lastError = cause
          const name = errorName(cause)
          if (['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(name)) break
          // Allow a busy camera to release before retrying without constraints.
          if (video === true) {
            if (!['NotReadableError', 'TrackStartError', 'AbortError', 'TimeoutError'].includes(name)) break
            try {
              const cameras = (await devices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId)
              // Windows may list an infrared sign-in sensor before the color webcam.
              const webcams = cameras.filter(d => !/\b(IR|infrared)\b/i.test(d.label))
              if (cameras.length > 1) {
                for (const device of webcams.slice(0, 3)) choices.push({ deviceId: { exact: device.deviceId } })
              }
            } catch { /* Device lists may be restricted by the browser. */ }
          } else if (choices.length === 2) {
            await new Promise(resolve => window.setTimeout(resolve, 350))
          }
        }
      }
      failed(cameraMessage(lastError))
    }

    queueMicrotask(() => {
      if (active) void startCamera()
    })
    return () => {
      active = false
      release()
    }
  }, [preferredFacingMode, requestedFacingMode, cameraAttempt, reviewing, passport])

  const currentFacingMode = activeFacingMode ?? requestedFacingMode ?? preferredFacingMode
  function restartCamera(mode?: CameraProps['facingMode']) {
    setCameraError('')
    setPhoto(undefined)
    setAdjust(false)
    setCrop(undefined)
    setOriginal(null)
    setAuto(false)
    setCameraAttempt(n => n+1)
    setReady(false)
    setError('')
    setActiveFacingMode(undefined)
    setTorchEnabled(false)
    setTorchSupported(false)
    setRequestedFacingMode(mode)
  }

  async function toggleTorch() {
    const stream = video.current?.srcObject as MediaStream | null
    const track = stream?.getVideoTracks()[0]
    if (!track || settingTorch) return

    const next = !torchEnabled
    const torchConstraint: MediaTrackConstraintSet & { torch: boolean } = { torch: next }
    setSettingTorch(true)
    setError('')
    try {
      await track.applyConstraints({ advanced: [torchConstraint] })
      setTorchEnabled(next)
    } catch {
      setError('Could not change the flash. You can still take a photo.')
    } finally {
      setSettingTorch(false)
    }
  }

  const [outdated, setOutdated] = useState(false)
  useEffect(() => {
    if (!passport || !import.meta.env.PROD) return
    const controller = new AbortController()
    const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
    if (!current) return
    void fetch('/', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.text() : '')
      .then(html => {
        const entry = html.match(/<script[^>]+src=["'](\/assets\/index-[\w-]+\.js)["']/)?.[1]
        if (entry && !controller.signal.aborted) setOutdated(new URL(entry,location.origin).href !== current)
      }).catch(() => { /* A failed version check must never block the camera. */ })
    return () => controller.abort()
  }, [passport])

  function restoreScan() {
    const frame = canvas.current!, source = original!
    frame.width = source.width
    frame.height = source.height
    frame.getContext('2d')!.drawImage(source,0,0)
    setError('')
    setCrop(undefined)
    setAdjust(true)
  }

  function applyCorners() {
    const frame = canvas.current!
    try {
      if (!scanPage(frame,frame.getContext('2d')!,points)) {
        setError('Check the four corners. If a finger covers the page, retake with your hand behind it.')
        return
      }
    } catch {
      setError('Unable to straighten this image. Try a smaller photo.')
      return
    }
    setError('')
    reviewFrame(frame)
  }

  function takePhoto(forceManual = false) {
    setAuto(false)
    setError('')
    const source = video.current!
    if (!source.videoWidth || !source.videoHeight) {
      setError('A camera frame is unavailable. Reopen the camera and try again.')
      return
    }

    try {
      drawPhoto(source, source.videoWidth, source.videoHeight, forceManual)
    } catch {
      setError('Unable to process this photo. Close other tabs or try Choose photo.')
    }
  }

  async function importPhoto(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    setEncoding(true)
    setError('')
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      if (!dialog.current?.open) return
      drawPhoto(image, image.naturalWidth, image.naturalHeight, false)
    } catch {
      setEncoding(false)
      setError('Could not read the photo. Choose a JPEG or PNG image.')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function drawPhoto(source: CanvasImageSource, width: number, height: number, forceManual: boolean) {
    const frame = canvas.current!
    const context = frame.getContext('2d')
    if (!context) {
      setEncoding(false)
      setError('Unable to process this image. Close other tabs and retry.')
      return
    }
    const scale = passport
      ? Math.min(1, 4096 / Math.max(width,height), Math.sqrt(12500000/(width*height)))
      : Math.min(1, 2560 / Math.max(width,height))
    frame.width = Math.round(width * scale)
    frame.height = Math.round(height * scale)
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, frame.width, frame.height)
    setOriginal(null)
    let manual = false
    if (passport) {
      const copy = document.createElement('canvas')
      copy.width = frame.width
      copy.height = frame.height
      const buffer = copy.getContext('2d')
      if (!buffer) {
        setEncoding(false)
        setError('Not enough memory to process the scan. Close other tabs and retry.')
        return
      }
      buffer.drawImage(frame,0,0)
      setOriginal(copy)
      const detected = detectPage(frame, () => setError('An edge looks covered. Move your fingers behind the page and retake.'))
      setPoints(detected || [[.1,.1],[.9,.1],[.9,.9],[.1,.9]].map(([x,y]) => ({x:x*copy.width,y:y*copy.height})))
      manual = forceManual || !detected || !scanPage(frame,context,detected)
    }
    reviewFrame(frame,manual)
  }

  function reviewFrame(frame: HTMLCanvasElement, manual = false) {
    setEncoding(false)
    setAdjust(manual)
    setPhoto({ width: frame.width, height: frame.height })
  }

  const captureStable = useEffectEvent((manual = false) => {
    if (auto && ready && !photo && !encoding && !settingTorch) takePhoto(manual)
  })

  useEffect(() => {
    if (!auto || !ready || photo || encoding || settingTorch) return
    const source = video.current!
    const sample = document.createElement('canvas')
    const context = sample.getContext('2d', { willReadFrequently: true })
    if (!context) {
      queueMicrotask(() => {
        setAuto(false)
        setError('Camera preview unavailable. Try Take.')
      })
      return
    }
    let anchor: Point[] | undefined
    let count = 0
    let frames = 0
    const timer = window.setInterval(() => {
      if (document.hidden || source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
        frames = 0
        count = 0
        anchor = undefined
        setHolding(false)
        return
      }
      try {
        const scale = 320 / Math.max(source.videoWidth,source.videoHeight)
        const w = Math.round(source.videoWidth*scale), h = Math.round(source.videoHeight*scale)
        if (sample.width !== w || sample.height !== h) {
          sample.width = w
          sample.height = h
          anchor = undefined
        }
        context.drawImage(source,0,0,w,h)
        let blocked = false
        const page = detectPage(sample, () => { blocked = true })
        setCovered(blocked)
        if (blocked) {
          frames = 0
          count = 0
          anchor = undefined
          setHolding(false)
          return
        }
        const previous = anchor
        if (!page || !previous || page.some((p,i) => Math.hypot(p.x-previous[i].x,p.y-previous[i].y) > 6)) {
          anchor = page
          count = 0
        }
        setHolding(Boolean(page))
        const stable = !!page && ++count >= 4
        if (++frames >= 23 || stable) {
          window.clearInterval(timer)
          captureStable(!stable)
        }
      } catch {
        window.clearInterval(timer)
        captureStable(true)
      }
    }, 220)
    return () => window.clearInterval(timer)
  }, [auto,ready,photo,encoding,settingTorch])

  function cropBounds(width: number, height: number) {
    if (!crop || cropEdges.every(edge => crop[edge] === 0)) return
    const left = Math.round(width * crop.left / 100)
    const top = Math.round(height * crop.top / 100)
    return {
      left, top,
      width: Math.max(1, Math.round(width * (100 - crop.right) / 100) - left),
      height: Math.max(1, Math.round(height * (100 - crop.bottom) / 100) - top),
    }
  }

  async function confirmPhoto(asPdf = false) {
    if (!photo || adjust || encoding) return
    const frame = canvas.current!
    const bounds = cropBounds(frame.width,frame.height)
    setEncoding(true)
    setError('')
    try {
      let encoded
      if (passport) {
        encoded = await encodeScan(frame,bounds)
      } else {
        let output = frame
        if (bounds) {
          const { left,top,width,height } = bounds
          output = document.createElement('canvas')
          output.width = width
          output.height = height
          const ctx = output.getContext('2d')
          if (!ctx) throw new Error('Crop unavailable')
          ctx.drawImage(frame,left,top,width,height,0,0,width,height)
        }
        const blob = await new Promise<Blob|null>(resolve => output.toBlob(resolve,'image/jpeg',.9))
        if (blob) encoded = {blob, width:output.width, height:output.height}
      }
      if (!dialog.current?.open) return
      if (!encoded) throw new Error('Encoding failed')
      const jpeg = new File([encoded.blob], filename, { type:'image/jpeg' })
      const file = asPdf ? passportPdf(jpeg,encoded.width,encoded.height) : jpeg
      if (file.size>5*1024*1024) throw new Error('File size limit')
      onCapture(file)
      onClose()
    } catch {
      setError('Could not save within the 5 MB limit. Try a clearer photo or adjust the crop.')
    } finally {
      setEncoding(false)
    }
  }

  const output = photo && !adjust && passport ? scanSize(photo.width,photo.height) : undefined
  return <dialog className="camera-dialog" ref={dialog} aria-labelledby={title} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <h2 id={title}>{subject}</h2>
    {outdated && <p role="status">A newer scanner is available. Save your form before refreshing this page.</p>}
    {!photo && cameraError && <p role="alert">{cameraError}</p>}
    {!photo && !cameraError && !ready && !error && <p role="status">Starting camera…</p>}
    {error && <p role="alert">{error}</p>}
    <video ref={video} autoPlay muted playsInline hidden={!!photo || !!cameraError} />
    <div className="camera-photo-frame" hidden={!photo} style={photo && { maxWidth: `${adjust && original ? 52*original.width/original.height : (crop ? 45 : 62)*photo.width/photo.height}dvh` }}>
      <canvas ref={canvas} role="img" aria-label={`Captured ${subject.toLowerCase()}`} />
      {adjust && original && <svg viewBox={`0 0 ${original.width} ${original.height}`}
        style={{position:'absolute', inset:0, width:'100%', height:'100%', touchAction:'none'}}>
        <polygon points={points.map(p => p.x+','+p.y).join(' ')} fill="#00dbbb24" stroke="#00ffc8" strokeWidth={3} vectorEffect="non-scaling-stroke" />
        {points.map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={original!.width*.05}
          fill="#008c80" fillOpacity={0.8} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || encoding) return
            const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
            const clamp = (v:number) => Math.min(1,Math.max(0,v))
            const x = clamp((e.clientX-box.left)/box.width)*original!.width
            const y = clamp((e.clientY-box.top)/box.height)*original!.height
            setPoints(prev => prev.map((pt,j) => j===i ? {x,y} : pt))
          }} />)}
      </svg>}
      {crop && <div className="camera-crop-selection" aria-hidden="true" style={{
        inset: cropEdges.map(edge => `${crop[edge]}%`).join(' '),
      }} />}
    </div>
    {crop && <fieldset className="camera-crop-controls" disabled={encoding}>
      <legend>Adjust crop edges</legend>
      {cropEdges.map(edge => <label key={edge}>
        <span>{edge}</span>
        <input type="range" min={0} max={95 - crop[oppositeEdge[edge]]} value={crop[edge]}
          onChange={event => setCrop({ ...crop, [edge]: event.currentTarget.valueAsNumber })} />
      </label>)}
    </fieldset>}
    {passport && (photo || ready) && <p role="status">{
      encoding ? 'Preparing scan…'
      : adjust ? 'Place the dots on the four page corners, then tap Straighten. Retake if fingers cover the page.'
      : output ? `${output.width} × ${output.height} px · ${photo && Math.max(photo.width,photo.height)<scanLongEdge ? 'Upscaled. ' : ''}Check all text before saving.`
      : auto && covered ? 'An edge looks covered. Move your fingers behind the passport.'
      : auto ? (holding ? 'Hold still — capturing automatically…' : 'Show all four corners. Manual adjustment opens after 5 seconds.')
      : 'Hold the passport from behind or lay it flat. Tap Scan for automatic capture.'
    }</p>}
    <div className="camera-actions">
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      {!photo && (cameraError || (passport && ready && !auto)) && <>
        <input hidden type="file" accept="image/*" ref={photoInput} onChange={e => void importPhoto(e.currentTarget)} />
        <button type="button" className="secondary" disabled={encoding || settingTorch} onClick={() => photoInput.current?.click()}>Choose photo</button>
      </>}
      {adjust ? <>
        <button type="button" className="secondary" disabled={encoding} onClick={() => restartCamera(requestedFacingMode)}>Retake</button>
        <button type="button" className="primary" disabled={encoding} onClick={applyCorners}>Straighten</button>
      </> : photo ? <>
        {original && !crop && <button type="button" className="secondary" disabled={encoding} onClick={restoreScan}>Adjust corners</button>}
        {crop ? <button type="button" className="secondary" disabled={encoding} onClick={() => { setCrop(undefined); setError('') }}>
          Cancel crop
        </button> : <>
          <button type="button" className="secondary" disabled={encoding} onClick={() => restartCamera(requestedFacingMode)}>Retake</button>
          <button type="button" className="secondary" disabled={encoding} onClick={() => setCrop(emptyCrop)}>Crop</button>
        </>}
        <button type="button" className="primary" disabled={encoding} onClick={() => confirmPhoto()}>{passport ? 'JPEG' : crop ? 'Use cropped photo' : 'Use photo'}</button>
        {passport && <button type="button" className="primary" disabled={encoding} onClick={() => confirmPhoto(true)}>
          PDF
        </button>}
      </> : cameraError ? <>
        <button type="button" className="primary" disabled={encoding} onClick={() => restartCamera()}>Retry camera</button>
        {navigator.maxTouchPoints > 0 && <>
          <input hidden type="file" accept="image/*" capture={preferredFacingMode} ref={nativeInput} onChange={e => void importPhoto(e.currentTarget)} />
          <button type="button" className="secondary" disabled={encoding} onClick={() => nativeInput.current?.click()}>Use device camera</button>
        </>}
      </> : <>
        {ready && <button type="button" className="secondary" disabled={encoding || settingTorch} onClick={() => restartCamera(currentFacingMode === 'user' ? 'environment' : 'user')}>
          {currentFacingMode === 'user' ? 'Switch to rear camera' : 'Switch to front camera'}
        </button>}
        {ready && torchSupported && <button type="button" className="secondary" aria-pressed={torchEnabled} disabled={encoding || settingTorch} onClick={toggleTorch}>
          Flash
        </button>}
        {passport ? <div role="group" aria-label="Passport capture" style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, width:'100%'}}>
          <button type="button" className="secondary" disabled={!ready || encoding || settingTorch} onClick={() => takePhoto()}>Take</button>
          <button type="button" className="primary" disabled={!ready || encoding || settingTorch} onClick={() => {
            if (auto) takePhoto(true)
            else { setHolding(false); setCovered(false); setError(''); setAuto(true) }
          }}>{auto ? 'Set corners' : 'Scan'}</button>
        </div> : <button type="button" className="primary" disabled={!ready || encoding || settingTorch} onClick={() => takePhoto()}>Take photo</button>}
      </>}
    </div>
  </dialog>
}

function passportPdf(jpeg: File, width: number, height: number) {
  // Embed the original camera JPEG without re-encoding or uploading it.
  const landscape = width > height
  const w = landscape ? 842 : 595
  const h = landscape ? 595 : 842
  const scale = Math.min((w - 48) / width, (h - 48) / height)
  const x = width * scale
  const y = height * scale
  const draw = 'q ' + [x, 0, 0, y, (w-x)/2, (h-y)/2].map(n => n.toFixed(3)).join(' ') + ' cm /Scan Do Q\n'
  const parts: BlobPart[] = []
  const offsets: number[] = []
  let size = 0
  function append(data: string | Blob) {
    // All PDF syntax below is ASCII, so character counts equal byte counts.
    parts.push(data)
    size += typeof data === 'string' ? data.length : data.size
  }
  function object(body: string, stream?: Blob | string) {
    offsets.push(size)
    append(offsets.length + ' 0 obj\n<< ' + body + ' >>\n')
    if (stream) {
      append('stream\n')
      append(stream)
      append('\nendstream\n')
    }
    append('endobj\n')
  }
  append('%PDF-1.4\n')
  object('/Type /Catalog /Pages 2 0 R')
  object('/Type /Pages /Kids [3 0 R] /Count 1')
  object('/Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R')
  object('/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.size, jpeg)
  object('/Length ' + draw.length, draw)
  const start = size
  append('xref\n0 6\n0000000000 65535 f \n')
  for (const offset of offsets) append(String(offset).padStart(10, '0') + ' 00000 n \n')
  append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n')
  return new File(parts, 'passport-scan.pdf', { type: 'application/pdf' })
}
