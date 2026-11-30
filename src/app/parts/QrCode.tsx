import { useEffect, useState } from 'react';
import QR from 'qrcode';

/** Class-card QR: encodes the index number, scanned at the door for attendance. */
export function QrCode({ value, size = 120, dark = '#0E1420', light = '#FFFFFF' }: {
  value: string; size?: number; dark?: string; light?: string;
}) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QR.toDataURL(value, { margin: 1, width: size * 2, color: { dark, light }, errorCorrectionLevel: 'M' })
      .then(url => live && setSrc(url));
    return () => { live = false; };
  }, [value, size, dark, light]);
  return src ? <img src={src} width={size} height={size} alt={`QR code ${value}`} className="qr" /> : <span className="qr" style={{ width: size, height: size }} />;
}
