import React, { useState } from 'react';
import { qrcodegen } from './vendor/qrcodegen.ts';

function qrImage(url) {
  const qr = qrcodegen.QrCode.encodeText(url, qrcodegen.QrCode.Ecc.LOW);
  const quietZone = 4;
  const scale = Math.max(4, Math.floor(320 / (qr.size + quietZone * 2)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (qr.size + quietZone * 2) * scale;
  const drawing = canvas.getContext('2d');
  drawing.fillStyle = '#fff';
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.fillStyle = '#000';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) {
        drawing.fillRect((x + quietZone) * scale, (y + quietZone) * scale, scale, scale);
      }
    }
  }
  return canvas.toDataURL('image/png');
}

export function LinkQr({ link }) {
  const [image, setImage] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    try {
      if (!image) setImage(qrImage(link.shortUrl));
      setOpen(true);
      setError('');
    } catch {
      setError('Could not generate a QR code for this link.');
    }
  }

  return (
    <div className="link-qr">
      <button className="refresh" type="button" aria-expanded={open} onClick={toggle}>
        {open ? 'Hide QR code' : 'Show QR code'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {open && (
        <div className="qr-preview">
          <img src={image} alt={`QR code for ${link.shortUrl}`} />
          <a href={image} download={`linklet-${link.code}.png`}>Download PNG</a>
        </div>
      )}
    </div>
  );
}
