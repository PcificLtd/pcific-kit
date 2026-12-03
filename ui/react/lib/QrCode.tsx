import { useEffect, useState } from "react";
import QRCode from "qrcode";

export type QrCodeProps = {
  value: string;
  alt: string;
  size?: number;
  /** Quiet zone around the code, in modules. The QR standard asks for four. */
  margin?: number;
  className?: string;
};

/**
 * QR rendered from our own bundle, never a third party QR service. The value
 * of a capture link is a live credential, so it must not be handed to another
 * host to draw.
 */
export function QrCode({ value, alt, size = 180, margin = 1, className }: QrCodeProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (!value) {
      setSrc(null);

      return;
    }

    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin,
      width: size,
      // Fixed high contrast: a QR has to scan in either theme.
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (active) setSrc(dataUrl);
      })
      .catch(() => {
        if (active) setSrc(null);
      });

    return () => {
      active = false;
    };
  }, [margin, size, value]);

  if (!src) return null;

  return <img src={src} alt={alt} width={size} height={size} className={className} />;
}
