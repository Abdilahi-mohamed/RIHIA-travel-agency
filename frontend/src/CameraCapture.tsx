import { useEffect, useId, useRef, useState } from 'react'
import './camera.css'

type CameraProps = {
  subject: string
  filename: string
  facingMode: 'user' | 'environment'
  onCapture: (file: File) => void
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

function CameraDialog({ subject, filename, facingMode, onCapture, onClose }: CameraProps & { onClose: () => void }) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [encoding, setEncoding] = useState(false)
  const [photo, setPhoto] = useState<File>()

  useEffect(() => {
    const modal = dialog.current!
    const preview = video.current!
    modal.showModal()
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
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        if (!active) {
          camera.getTracks().forEach(track => track.stop())
          return
        }
        stream = camera
        preview.srcObject = camera
        await preview.play()
      } catch (cause) {
        if (!active) return
        stream?.getTracks().forEach(track => track.stop())
        setError(cause instanceof DOMException && cause.name === 'NotAllowedError'
          ? 'Camera access was denied. Check your browser permissions and reopen the camera.'
          : 'Could not start the camera. Check that it is connected and available.')
      }
    }

    void startCamera()
    return () => {
      active = false
      preview.srcObject = null
      stream?.getTracks().forEach(track => track.stop())
      modal.close()
    }
  }, [facingMode])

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
      setPhoto(new File([blob], filename, { type: 'image/jpeg' }))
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
    <canvas ref={canvas} hidden={!photo} role="img" aria-label={`Captured ${subject.toLowerCase()}`} />
    <div className="camera-actions">
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      {photo ? <>
        <button type="button" className="secondary" onClick={() => setPhoto(undefined)}>Retake</button>
        <button type="button" className="primary" onClick={() => {
          onCapture(photo)
          onClose()
        }}>Use photo</button>
      </> : <button type="button" className="primary" disabled={!ready || encoding} onClick={() => {
        setError('')
        takePhoto()
      }}>Take photo</button>}
    </div>
  </dialog>
}
