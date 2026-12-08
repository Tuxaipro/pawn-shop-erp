import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type BarcodeDetectorCtor = (new (opts: { formats: string[] }) => BarcodeDetectorLike) & {
  getSupportedFormats?: () => Promise<string[]>;
};

function detectorCtor(): BarcodeDetectorCtor | null {
  return (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/** Reads a QR from a video frame; null when nothing is found. */
type FrameReader = (video: HTMLVideoElement) => Promise<string | null>;

/**
 * Packet labels and pawn tickets print a QR code only (qrcode.react / qrcode), so QR is all we read.
 * Chrome/Edge: the built-in BarcodeDetector. Firefox/Safari (iOS): jsQR, loaded only then.
 */
async function makeReader(): Promise<FrameReader> {
  const Detector = detectorCtor();
  const native = Detector && (!Detector.getSupportedFormats || (await Detector.getSupportedFormats().catch((): string[] => [])).includes('qr_code'));
  if (Detector && native) {
    const detector = new Detector({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue || null;
  }
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!ctx || !video.videoWidth) return null;
    // Downscale large frames: faster, and a label QR is still readable at 640 px.
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

/** Clear message for why the camera could not start. */
function cameraErrorKey(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'scan.camera_insecure';
  if (!navigator.mediaDevices?.getUserMedia) return 'scan.camera_unsupported';
  const name = (err as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'scan.camera_denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'scan.camera_missing';
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') return 'scan.camera_busy';
  return 'scan.camera_unsupported';
}

/**
 * Packet scan box. A USB scanner types the code and presses Enter, so a plain input works.
 * The camera button reads the packet QR in any modern browser (see makeReader).
 */
export function ScanInput({
  onScan,
  placeholder,
  autoFocus = true,
  busy,
  label,
}: {
  onScan: (code: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  busy?: boolean;
  label?: string;
}) {
  const { t } = useTranslation(['vault', 'pwa']);
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const [starting, setStarting] = useState(false);
  const [camError, setCamError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Latest callback without restarting the camera on every parent render.
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const canCamera = typeof navigator !== 'undefined' && typeof window !== 'undefined';

  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let stop = false;
    let timer: number | undefined;
    setCamError('');
    setStarting(true);
    (async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const read = await makeReader();
        if (stop) return;
        setStarting(false);
        const tick = async () => {
          if (stop || !video.current) return;
          try {
            const code = await read(video.current);
            if (code && !stop) {
              setCamera(false);
              onScanRef.current(code.trim());
              return;
            }
          } catch {
            /* next frame */
          }
          timer = window.setTimeout(tick, 200);
        };
        void tick();
      } catch (err) {
        if (stop) return;
        setCamError(t(`pwa:${cameraErrorKey(err)}`));
        setCamera(false);
      } finally {
        if (!stop) setStarting(false);
      }
    })();
    return () => {
      stop = true;
      if (timer !== undefined) window.clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
      setStarting(false);
    };
  }, [camera, t]);

  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const v = value.trim();
          if (!v) return;
          onScan(v);
          setValue('');
          input.current?.focus();
        }}
      >
        <label className="flex min-h-10 min-w-0 flex-[1_1_260px] items-center gap-2 rounded-[10px] border border-line-2 bg-white px-3 focus-within:border-navy">
          <svg className="h-[18px] w-[18px] shrink-0 text-ink-2" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 12h10" />
          </svg>
          <span className="sr-only">{label ?? t('scan.label')}</span>
          <input
            ref={input}
            autoFocus={autoFocus}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder ?? t('scan.placeholder')}
            className="min-w-0 flex-1 bg-transparent font-mono text-[15px] text-ink placeholder:font-sans placeholder:text-[#6B7589] focus:outline-none"
            data-testid="scan-input"
          />
        </label>
        <Button type="submit" variant="dark" disabled={busy || !value.trim()}>
          {t('scan.find')}
        </Button>
        {canCamera && (
          <Button type="button" variant="secondary" onClick={() => setCamera((c) => !c)} aria-pressed={camera}>
            {camera ? t('scan.camera_stop') : t('scan.camera')}
          </Button>
        )}
      </form>
      {camera && (
        <>
          <video ref={video} className="aspect-video w-full max-w-sm rounded-xl bg-black" muted playsInline />
          <p className="text-sm text-ink-2" role="status">
            {starting ? t('pwa:scan.starting') : t('pwa:scan.hint')}
          </p>
        </>
      )}
      {camError && (
        <p className="text-sm font-semibold text-alert" role="alert">
          {camError}
        </p>
      )}
    </div>
  );
}
