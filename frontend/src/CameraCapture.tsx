import { useEffectEvent, useEffect, useId, useRef, useState } from 'react'
import './camera.css'
import { scanPage, detectPage, type Point } from './scanPage'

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
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [encoding, setEncoding] = useState(false)
  const [photo, setPhoto] = useState<{ file: File; width: number; height: number }>()
  const [crop, setCrop] = useState<typeof emptyCrop>()
  const [cameraAttempt, setCameraAttempt] = useState(0)
  const [requestedFacingMode, setRequestedFacingMode] = useState<CameraProps['facingMode']>()
  const [activeFacingMode, setActiveFacingMode] = useState<CameraProps['facingMode']>()
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchEnabled, setTorchEnabled] = useState(false)
  const [settingTorch, setSettingTorch] = useState(false)

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useEffect(() => {
    const preview = video.current!
    let active = true
    let stream: MediaStream | undefined

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access requires a supported browser on HTTPS or localhost.')
        return
      }
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: requestedFacingMode ? { exact: requestedFacingMode } : { ideal: preferredFacingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        }).catch((cause: unknown) => {
          if (!active || !(cause instanceof Error) ||
              !['OverconstrainedError','NotFoundError','NotReadableError','AbortError','TypeError'].includes(cause.name)) throw cause
          return navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        })
        if (!active) {
          camera.getTracks().forEach(track => track.stop())
          return
        }
        stream = camera
        const track = camera.getVideoTracks()[0]
        const facing = track?.getSettings?.().facingMode
        const capabilities: (MediaTrackCapabilities & { torch?: boolean }) | undefined = track?.getCapabilities?.()
        setActiveFacingMode(facing === 'user' || facing === 'environment' ? facing : undefined)
        setTorchSupported(capabilities?.torch === true)
        preview.srcObject = camera
        await preview.play()
      } catch (cause) {
        if (!active) return
        stream?.getTracks().forEach(track => track.stop())
        if (cause instanceof DOMException && cause.name === 'NotAllowedError') {
          setError('Camera access was denied. Check your browser permissions and reopen the camera.')
        } else if (requestedFacingMode) {
          setError('That camera is unavailable. Switch back to try the other camera.')
        } else {
          setError('Could not start the camera. Check that it is connected and available.')
        }
      }
    }

    queueMicrotask(() => {
      if (active) void startCamera()
    })
    return () => {
      active = false
      preview.srcObject = null
      stream?.getTracks().forEach(track => track.stop())
    }
  }, [preferredFacingMode, requestedFacingMode, cameraAttempt])

  const currentFacingMode = activeFacingMode ?? requestedFacingMode ?? preferredFacingMode
  function switchCamera() {
    setAuto(false)
    setCameraAttempt(n => n+1)
    setReady(false)
    setError('')
    setActiveFacingMode(undefined)
    setTorchEnabled(false)
    setTorchSupported(false)
    setRequestedFacingMode(currentFacingMode === 'user' ? 'environment' : 'user')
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
  const original = useRef<HTMLCanvasElement | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [adjust, setAdjust] = useState(false)

  function restoreScan() {
    const frame = canvas.current!, source = original.current!
    frame.width = source.width
    frame.height = source.height
    frame.getContext('2d')!.drawImage(source,0,0)
    setError('')
    setCrop(undefined)
    setAdjust(true)
  }

  function applyCorners() {
    const frame = canvas.current!
    if (!scanPage(frame,frame.getContext('2d')!,points)) {
      setError('Move the handles to four separate corners in clockwise order.')
      return
    }
    setError('')
    saveFrame(frame)
  }

  const [auto, setAuto] = useState(false)
  const [holding, setHolding] = useState(false)
  const captureStable = useEffectEvent((manual = false) => {
    if (auto && ready && !photo && !encoding && !settingTorch) takePhoto(true, manual)
  })

  useEffect(() => {
    if (!auto || !ready || photo || encoding || settingTorch) return
    const source = video.current!
    const sample = document.createElement('canvas')
    const context = sample.getContext('2d', { willReadFrequently: true })
    if (!context) {
      setAuto(false)
      setError('Camera preview unavailable. Try Take.')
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
        const page = detectPage(sample)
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

  function takePhoto(scan = false, forceManual = false) {
    setAuto(false)
    setError('')
    const source = video.current!
    const frame = canvas.current!
    const context = frame.getContext('2d')
    if (!context || !source.videoWidth || !source.videoHeight) {
      setError('A camera frame is unavailable. Reopen the camera and try again.')
      return
    }

    const scale = Math.min(1, 2560 / Math.max(source.videoWidth, source.videoHeight))
    frame.width = Math.round(source.videoWidth * scale)
    frame.height = Math.round(source.videoHeight * scale)
    context.drawImage(source, 0, 0, frame.width, frame.height)
    original.current = null
    let manual = false
    if (scan) {
      const copy = document.createElement('canvas')
      copy.width = frame.width
      copy.height = frame.height
      copy.getContext('2d')!.drawImage(frame,0,0)
      original.current = copy
      const detected = forceManual ? undefined : detectPage(frame)
      setPoints(detected || [[.1,.1],[.9,.1],[.9,.9],[.1,.9]].map(([x,y]) => ({x:x*copy.width,y:y*copy.height})))
      manual = !detected || !scanPage(frame,context,detected)
    }
    saveFrame(frame,manual)
  }

  function saveFrame(frame: HTMLCanvasElement, manual = false) {
    setEncoding(true)
    frame.toBlob(blob => {
      setEncoding(false)
      if (!blob || blob.size > 5 * 1024 * 1024) {
        if (original.current && photo) restoreScan()
        setError('Could not save the image within the 5 MB limit. Try taking it again.')
        return
      }
      setAdjust(manual)
      setPhoto({ file: new File([blob], filename, { type: 'image/jpeg' }), width: frame.width, height: frame.height })
    }, 'image/jpeg', 0.9)
  }

  function usePhoto(asPdf = false) {
    function finish(image: File, width: number, height: number) {
      const file = asPdf ? passportPdf(image, width, height) : image
      if (file.size > 5 * 1024 * 1024) {
        setError('File exceeds 5 MB. Crop the scan or retake the photo.')
        return
      }
      onCapture(file)
      onClose()
    }
    if (!photo) return
    if (!crop || cropEdges.every(edge => crop[edge] === 0)) {
      finish(photo.file, photo.width, photo.height)
      return
    }

    const frame = canvas.current!
    const left = Math.round(frame.width * crop.left / 100)
    const top = Math.round(frame.height * crop.top / 100)
    const width = Math.max(1, Math.round(frame.width * (100 - crop.right) / 100) - left)
    const height = Math.max(1, Math.round(frame.height * (100 - crop.bottom) / 100) - top)
    const cropped = document.createElement('canvas')
    cropped.width = width
    cropped.height = height
    const context = cropped.getContext('2d')
    if (!context) {
      setError('Could not crop the image. You can keep the original photo.')
      return
    }
    context.drawImage(frame, left, top, width, height, 0, 0, width, height)
    setEncoding(true)
    setError('')
    cropped.toBlob(blob => {
      setEncoding(false)
      if (!dialog.current?.open) return
      if (!blob || blob.size > 5 * 1024 * 1024) {
        setError('Could not save the cropped image. Adjust the crop or keep the original photo.')
        return
      }
      finish(new File([blob], filename, { type: 'image/jpeg' }), width, height)
    }, 'image/jpeg', 0.9)
  }

  return <dialog className="camera-dialog" ref={dialog} aria-labelledby={title} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <h2 id={title}>{subject}</h2>
    {outdated && <p role="status">A newer scanner is available. Save your form before refreshing this page.</p>}
    {!ready && !error && <p role="status">Starting camera…</p>}
    {error && <p role="alert">{error}</p>}
    <video ref={video} autoPlay muted playsInline hidden={!!photo || (!ready && !!error)} onPlaying={() => setReady(true)} />
    <div className="camera-photo-frame" hidden={!photo} style={photo && { maxWidth: `${adjust && original.current ? 52*original.current.width/original.current.height : (crop ? 45 : 62)*photo.width/photo.height}dvh` }}>
      <canvas ref={canvas} role="img" aria-label={`Captured ${subject.toLowerCase()}`} />
      {adjust && original.current && <svg viewBox={`0 0 ${original.current.width} ${original.current.height}`}
        style={{position:'absolute', inset:0, width:'100%', height:'100%', touchAction:'none'}}>
        <polygon points={points.map(p => p.x+','+p.y).join(' ')} fill="#00dbbb24" stroke="#00ffc8" strokeWidth={3} vectorEffect="non-scaling-stroke" />
        {points.map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={original.current!.width*.05}
          fill="#008c80" fillOpacity={0.8} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || encoding) return
            const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
            const clamp = (v:number) => Math.min(1,Math.max(0,v))
            const x = clamp((e.clientX-box.left)/box.width)*original.current!.width
            const y = clamp((e.clientY-box.top)/box.height)*original.current!.height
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
    {passport && <p role="status">{adjust ? 'Drag the four dots to the page corners, then tap Straighten.' : photo ? 'Check the image and choose a format' : auto ? (holding ? 'Hold still — capturing automatically…' : 'Show all four corners. Manual adjustment opens after 5 seconds.') : 'Tap Scan to start. Use Set corners to place the four dots yourself.'}</p>}
    <div className="camera-actions">
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      {adjust ? <>
        <button type="button" className="secondary" disabled={encoding} onClick={() => { setAdjust(false); setPhoto(undefined); setError('') }}>Retake</button>
        <button type="button" className="primary" disabled={encoding} onClick={applyCorners}>Straighten</button>
      </> : photo ? <>
        {original.current && !crop && <button type="button" className="secondary" disabled={encoding} onClick={restoreScan}>Adjust corners</button>}
        {crop ? <button type="button" className="secondary" disabled={encoding} onClick={() => { setCrop(undefined); setError('') }}>
          Cancel crop
        </button> : <>
          <button type="button" className="secondary" onClick={() => { setPhoto(undefined); setError('') }}>Retake</button>
          <button type="button" className="secondary" onClick={() => setCrop(emptyCrop)}>Crop</button>
        </>}
        <button type="button" className="primary" disabled={encoding} onClick={() => usePhoto()}>{passport ? 'JPEG' : crop ? 'Use cropped photo' : 'Use photo'}</button>
        {passport && <button type="button" className="primary" disabled={encoding} onClick={() => usePhoto(true)}>
          PDF
        </button>}
      </> : <>
        {(ready || (requestedFacingMode && error)) && <button type="button" className="secondary" disabled={encoding || settingTorch} onClick={switchCamera}>
          {currentFacingMode === 'user' ? 'Switch to rear camera' : 'Switch to front camera'}
        </button>}
        {ready && torchSupported && <button type="button" className="secondary" aria-pressed={torchEnabled} disabled={encoding || settingTorch} onClick={toggleTorch}>
          Flash
        </button>}
        {passport ? <div role="group" aria-label="Passport capture" style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, width:'100%'}}>
          <button type="button" className="secondary" disabled={!ready || encoding || settingTorch} onClick={() => takePhoto()}>Take</button>
          <button type="button" className="primary" disabled={!ready || encoding || settingTorch} onClick={() => {
            if (auto) takePhoto(true, true)
            else { setHolding(false); setError(''); setAuto(true) }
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
