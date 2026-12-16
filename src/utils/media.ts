const SUPPORTED_IMAGE_EXT = /\.(png|jpe?g|webp|heic|heif)$/i;
const SUPPORTED_AUDIO_EXT = /\.(wav|mp3|webm|ogg|flac|aac|m4a|mp4|aiff)$/i;
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

export function validateImageFile(file: File): string | null {
  if (file.size === 0) return 'Selected image file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'Image exceeds the 12MB size limit.';
  const validMime = file.type.startsWith('image/') && !file.type.includes('svg');
  if (!validMime && !SUPPORTED_IMAGE_EXT.test(file.name)) {
    return 'Unsupported image format. Use PNG, JPEG, WEBP, or HEIC.';
  }
  return null;
}

export function validateAudioFile(file: File): string | null {
  if (file.size === 0) return 'Selected audio file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'Audio file exceeds the 12MB size limit.';
  const validMime = file.type.startsWith('audio/');
  if (!validMime && !SUPPORTED_AUDIO_EXT.test(file.name)) {
    return 'Unsupported audio format. Use WAV, MP3, WEBM, OGG, FLAC, AAC, or M4A.';
  }
  return null;
}

export async function fileToBase64(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Invalid file data'));
        return;
      }
      const base64 = dataUrl.slice(commaIdx + 1);
      const inferredMime =
        file.type ||
        (file.name.toLowerCase().endsWith('.wav')
          ? 'audio/wav'
          : file.name.toLowerCase().endsWith('.mp3')
            ? 'audio/mp3'
            : file.name.toLowerCase().endsWith('.m4a')
              ? 'audio/mp4'
              : 'image/jpeg');
      resolve({
        base64,
        mimeType: inferredMime,
        previewUrl: dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export async function urlToBase64(url: string): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
}> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Unable to load sample receipt image');
  }
  const blob = await res.blob();
  const file = new File([blob], 'sample-receipt.jpg', { type: blob.type || 'image/jpeg' });
  return fileToBase64(file);
}

export interface RecordedAudio {
  base64: string;
  mimeType: string;
  durationSec: number;
}

export class MicrophoneRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startTime = 0;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;

  async start(onLevel?: (level: number) => void): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.startTime = Date.now();

    const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

    this.mediaRecorder = new MediaRecorder(this.stream, { mimeType: preferredMime });
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };
    this.mediaRecorder.start(100);

    if (onLevel) {
      try {
        this.audioContext = new AudioContext();
        const source = this.audioContext.createMediaStreamSource(this.stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);
        const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
        const tick = () => {
          if (!this.analyser) return;
          this.analyser.getByteFrequencyData(dataArray);
          const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
          onLevel(Math.min(1, avg / 90));
          this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      } catch {
        // Fallback silently if AudioContext level meter fails
      }
    }
  }

  async stop(): Promise<RecordedAudio> {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioContext) {
      await this.audioContext.close().catch(() => {});
      this.audioContext = null;
      this.analyser = null;
    }

    const recorder = this.mediaRecorder;
    if (!recorder) {
      throw new Error('No active recording');
    }

    const durationSec = Math.max(1, Math.round((Date.now() - this.startTime) / 1000));

    return new Promise((resolve, reject) => {
      recorder.onstop = async () => {
        try {
          const rawMime = recorder.mimeType || 'audio/webm';
          const cleanMime = rawMime.split(';')[0] || 'audio/webm';
          const blob = new Blob(this.chunks, { type: cleanMime });
          if (blob.size === 0) {
            this.cleanupStream();
            reject(new Error('No audio was captured. Please speak clearly and try again.'));
            return;
          }
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = String(reader.result || '');
            const commaIdx = dataUrl.indexOf(',');
            const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
            this.cleanupStream();
            resolve({ base64, mimeType: cleanMime, durationSec });
          };
          reader.onerror = () => {
            this.cleanupStream();
            reject(new Error('Failed to encode audio recording'));
          };
          reader.readAsDataURL(blob);
        } catch (err) {
          this.cleanupStream();
          reject(err);
        }
      };
      recorder.stop();
    });
  }

  cancel(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.cleanupStream();
  }

  private cleanupStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.mediaRecorder = null;
  }
}
