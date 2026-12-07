import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

function detectorCtor(): BarcodeDetectorCtor | null {
  return (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/**
 * Packet scan box. A USB scanner types the code and presses Enter, so a plain input works.
 * On phones and Chrome the camera button reads the QR with the browser's BarcodeDetector;
 * where that is missing (e.g. Safari) type the code or receipt number instead.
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
  const { t } = useTranslation('vault');
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const [camError, setCamError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const canCamera = !!detectorCtor() && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let stop = false;
    const Detector = detectorCtor();
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new Detector!({ formats: ['qr_code'] });
        const tick = async () => {
          if (stop || !video.current) return;
          try {
            const codes = await detector.detect(video.current);
            if (codes[0]?.rawValue) {
              setCamera(false);
              onScan(codes[0].rawValue);
              return;
            }
          } catch {
            /* next frame */
          }
          window.setTimeout(tick, 250);
        };
        void tick();
      } catch {
        setCamError(t('scan.camera_denied'));
        setCamera(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [camera, onScan, t]);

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
        <label className="flex min-h-11 min-w-0 flex-[1_1_260px] items-center gap-2 rounded-[10px] border border-line-2 bg-white px-3 focus-within:border-navy">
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
      {camera && <video ref={video} className="aspect-video w-full max-w-sm rounded-xl bg-black" muted playsInline />}
      {camError && <p className="text-sm font-semibold text-alert">{camError}</p>}
    </div>
  );
}
