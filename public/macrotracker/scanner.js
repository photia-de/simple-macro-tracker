import './vendor/zxing-browser.min.js';

const scanInterval = 200;
const retryableErrors = ['NotFoundException', 'ChecksumException', 'FormatException'];

function readFrame(video, guide, canvas, ctx, reader) {
  const side = Math.min(video.videoWidth, video.videoHeight);
  const preview = video.getBoundingClientRect();
  const target = guide.getBoundingClientRect();
  if (!side || !preview.width || !preview.height) return null;

  // The square preview shows the center of the video with object-fit: cover.
  const width = Math.round(side * target.width / preview.width);
  const height = Math.round(side * target.height / preview.height);
  if (!width || !height) return null;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const x = Math.round((video.videoWidth - width) / 2);
  const y = Math.round((video.videoHeight - height) / 2);
  ctx.drawImage(video, x, y, width, height, 0, 0, width, height);
  try {
    const code = reader.decodeFromCanvas(canvas).getText();
    return /^(\d{8}|\d{12,14})$/.test(code) ? code : null;
  } catch (error) {
    if (!retryableErrors.includes(error?.getKind?.())) throw error;
    return null;
  }
}

export async function scanBarcode(video, guide, signal) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create a scanner canvas.');
  const reader = new globalThis.ZXingBrowser.BrowserMultiFormatOneDReader();
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  const stop = () => {
    for (const track of stream.getTracks()) {
      if (track.readyState !== 'ended') track.stop();
    }
    if (video.srcObject === stream) {
      video.pause();
      video.srcObject = null;
    }
  };
  try {
    if (signal.aborted) return null;
    signal.addEventListener('abort', stop, { once: true });
    video.srcObject = stream;
    await video.play();
    while (!signal.aborted) {
      if (video.error || !stream.active) throw new Error('The camera stream ended.');
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const code = readFrame(video, guide, canvas, ctx, reader);
        if (code) return code;
      }
      await new Promise((resolve) => setTimeout(resolve, scanInterval));
    }
    return null;
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
