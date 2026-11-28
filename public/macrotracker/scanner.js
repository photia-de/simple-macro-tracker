import './vendor/zxing-browser.min.js';

export function startScanner(video, onCode) {
  const reader = new globalThis.ZXingBrowser.BrowserMultiFormatOneDReader();
  return reader.decodeFromConstraints(
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    video,
    (result, _error, controls) => {
      const code = result?.getText();
      if (code && /^(\d{8}|\d{12,14})$/.test(code)) {
        controls.stop();
        onCode(code);
      }
    },
  );
}
