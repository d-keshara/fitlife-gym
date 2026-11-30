import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@demo/shell';

/** Camera QR reader using the browser's BarcodeDetector (Chrome / Android). */
export function Scanner({ onCode, hint = 'Point the camera at the member QR code.' }: { onCode: (code: string) => void; hint?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let lastCode = '';
    let lastAt = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        // @ts-expect-error BarcodeDetector is not in the TS DOM lib yet
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const tick = async () => {
          if (!video.current) return;
          const codes: { rawValue: string }[] = await detector.detect(video.current).catch(() => []);
          const c = codes[0]?.rawValue;
          if (c && (c !== lastCode || Date.now() - lastAt > 4000)) { lastCode = c; lastAt = Date.now(); onCode(c); }
          timer = window.setTimeout(tick, 350);
        };
        tick();
      } catch {
        setError('Camera not available. Type or scan the member number instead.');
        setOn(false);
      }
    })();
    return () => { clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, [on, onCode]);

  if (!supported) return <div className="cam off"><Icon name="camera" size={26} /><span>This browser can't read QR codes from the camera (Chrome on Android can). Use a card scanner or type the member number.</span></div>;
  return (
    <div className={`cam${on ? '' : ' off'}`}>
      {on ? <video ref={video} muted playsInline /> : <><Icon name="camera" size={26} /><span>{error || hint}</span></>}
      <Button kind={on ? 'line' : 'fill'} icon="camera" onClick={() => setOn(v => !v)}>{on ? 'Stop camera' : 'Start camera'}</Button>
    </div>
  );
}
