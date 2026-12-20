import { useEffect, useId, useRef, useState } from 'react'
import './camera.css'

type CameraProps = {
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

function CameraDialog({ subject, filename, facingMode: preferredFacingMode, onCapture, onClose }: CameraProps & { onClose: () => void }) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [encoding, setEncoding] = useState(false)
  const [photo, setPhoto] = useState<{ file: File; width: number; height: number }>()
  const [crop, setCrop] = useState<typeof emptyCrop>()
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
        })
        if (!active) {
          camera.getTracks().forEach(track => track.stop())
          return
        }
        stream = camera
        const track = camera.getVideoTracks()[0]
        const facing = track?.getSettings().facingMode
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
  }, [preferredFacingMode, requestedFacingMode])

  const currentFacingMode = activeFacingMode ?? requestedFacingMode ?? preferredFacingMode
  function switchCamera() {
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

  function takePhoto() {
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
    setEncoding(true)
    frame.toBlob(blob => {
      setEncoding(false)
      if (!blob || blob.size > 5 * 1024 * 1024) {
        setError('Could not save the image within the 5 MB limit. Try taking it again.')
        return
      }
      setPhoto({ file: new File([blob], filename, { type: 'image/jpeg' }), width: frame.width, height: frame.height })
    }, 'image/jpeg', 0.9)
  }

  function usePhoto() {
    if (!photo) return
    if (!crop || cropEdges.every(edge => crop[edge] === 0)) {
      onCapture(photo.file)
      onClose()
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
      onCapture(new File([blob], filename, { type: 'image/jpeg' }))
      onClose()
    }, 'image/jpeg', 0.9)
  }

  return <dialog className="camera-dialog" ref={dialog} aria-labelledby={title} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <h2 id={title}>{subject}</h2>
    {!ready && !error && <p role="status">Starting camera…</p>}
    {error && <p role="alert">{error}</p>}
    <video ref={video} muted playsInline hidden={!ready || !!photo} onPlaying={() => setReady(true)} />
    <div className="camera-photo-frame" hidden={!photo} style={photo && { maxWidth: `${(crop ? 45 : 62) * photo.width / photo.height}dvh` }}>
      <canvas ref={canvas} role="img" aria-label={`Captured ${subject.toLowerCase()}`} />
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
    <div className="camera-actions">
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      {photo ? <>
        {crop ? <button type="button" className="secondary" disabled={encoding} onClick={() => { setCrop(undefined); setError('') }}>
          Cancel crop
        </button> : <>
          <button type="button" className="secondary" onClick={() => { setPhoto(undefined); setError('') }}>Retake</button>
          <button type="button" className="secondary" onClick={() => setCrop(emptyCrop)}>Crop</button>
        </>}
        <button type="button" className="primary" disabled={encoding} onClick={usePhoto}>{crop ? 'Use cropped photo' : 'Use photo'}</button>
      </> : <>
        {(ready || (requestedFacingMode && error)) && <button type="button" className="secondary" disabled={encoding || settingTorch} onClick={switchCamera}>
          {currentFacingMode === 'user' ? 'Switch to rear camera' : 'Switch to front camera'}
        </button>}
        {ready && torchSupported && <button type="button" className="secondary" aria-pressed={torchEnabled} disabled={encoding || settingTorch} onClick={toggleTorch}>
          Flash
        </button>}
        <button type="button" className="primary" disabled={!ready || encoding || settingTorch} onClick={() => {
          setError('')
          takePhoto()
        }}>Take photo</button>
      </>}
    </div>
  </dialog>
}
