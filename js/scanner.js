import { isValidJan } from './logic.js';

// BarcodeDetector が無いブラウザ（iPhoneのSafariなど）で使う読取ライブラリ
const ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm';

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  const formats = await window.BarcodeDetector.getSupportedFormats();
  return formats.includes('ean_13') ? new window.BarcodeDetector({ formats: ['ean_13', 'ean_8'] }) : null;
}

// カメラを開き、JANコードを読めたらその文字列を、閉じたら null を返す
export async function scanBarcode() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('カメラは HTTPS（または localhost）で開いたときだけ使えます');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  const dialog = document.createElement('dialog');
  dialog.className = 'scanner';
  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  const hint = document.createElement('p');
  hint.textContent = 'バーコードを画面の中央に写してください';
  const close = document.createElement('button');
  close.textContent = '閉じる';
  dialog.append(video, hint, close);
  document.body.append(dialog);
  dialog.showModal();

  let stop = () => {};
  let closed = false;
  try {
    return await new Promise((resolve, reject) => {
      const found = (code) => { if (isValidJan(code)) resolve(code); };
      close.onclick = () => resolve(null);
      dialog.oncancel = () => resolve(null);
      window.addEventListener('hashchange', () => resolve(null), { once: true });

      (async () => {
        const detector = await nativeDetector();
        if (detector) {
          video.srcObject = stream;
          await video.play();
          const tick = async () => {
            if (closed) return;
            const codes = await detector.detect(video).catch(() => []);
            codes.forEach((c) => found(c.rawValue));
            if (!closed) setTimeout(tick, 200);
          };
          tick();
        } else {
          const { BrowserMultiFormatReader } = await import(ZXING);
          if (closed) return;
          const controls = await new BrowserMultiFormatReader().decodeFromStream(stream, video, (result) => {
            if (result) found(result.getText());
          });
          if (closed) controls.stop();
          else stop = () => controls.stop();
        }
      })().catch(reject);
    });
  } finally {
    closed = true;
    stop();
    stream.getTracks().forEach((t) => t.stop());
    dialog.remove();
  }
}
