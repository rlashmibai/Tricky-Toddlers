import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff, Loader2, Volume2, VolumeX } from 'lucide-react';
import { playSound } from '../lib/sounds';

const SPEECH_LANG_MAP: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  mr: 'mr-IN',
  gu: 'gu-IN',
  bn: 'bn-IN',
  pa: 'pa-IN',
  or: 'or-IN',
  ur: 'ur-IN',
};

interface VoiceDictationButtonProps {
  onTranscript: (text: string) => void;
  language?: string;
  label?: string;
  mobileLabel?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Downsamples Float32 audio frames from device sample rate (e.g. 44100/48000Hz) to 16kHz 16-bit signed PCM.
 */
function downsampleFloat32To16kInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const nextIdx = Math.min(input.length - 1, idx + 1);
    const frac = pos - idx;
    const sample = input[idx] * (1 - frac) + input[nextIdx] * frac;
    const s = Math.max(-1, Math.min(1, sample));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function encodeWavFromInt16Chunks(chunks: Int16Array[], sampleRate: number = 16000): string {
  const totalSamples = chunks.reduce((acc, c) => acc + c.length, 0);
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i], true);
      offset += 2;
    }
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Production Live Audio Transcription Pipeline:
 * 1. Primary: Streams 16kHz PCM audio in real time over `/ws/live-transcribe` (`gemini-3.5-transcribe-live`),
 *    emitting live interim captions while speaking and finalized sentences directly into the input.
 * 2. Universal Fallback: Automatically encodes clean WAV audio and calls `/api/transcribe-audio` (`gemini-3.5-transcribe`)
 *    plus optional Web Speech API interim feedback when WebSockets are unavailable (e.g. serverless deployments).
 */
export const VoiceDictationButton: React.FC<VoiceDictationButtonProps> = ({
  onTranscript,
  language = 'en',
  label = 'Voice Input',
  mobileLabel,
  compact = false,
  className = '',
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [hasSpeechSignal, setHasSpeechSignal] = useState(false);

  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const wsFailedRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const recognitionRef = useRef<any>(null);
  const pcmChunksRef = useRef<Int16Array[]>([]);
  const totalSamplesRef = useRef(0);
  const deliveredCountRef = useRef(0);
  const latestInterimRef = useRef('');
  const speechDeliveredRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const stopWaitTimerRef = useRef<number | null>(null);

  const showTempStatus = (msg: string, durationMs: number = 4500) => {
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    setStatusMessage(msg);
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, durationMs);
  };

  const cleanupAudioPipeline = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {}
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {}
      sourceRef.current = null;
    }
    if (gainRef.current) {
      try {
        gainRef.current.disconnect();
      } catch {}
      gainRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
      if (stopWaitTimerRef.current) window.clearTimeout(stopWaitTimerRef.current);
      cleanupAudioPipeline();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
    };
  }, []);

  const startWebSpeechFallback = () => {
    if (recognitionRef.current) return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = SPEECH_LANG_MAP[language] || 'en-IN';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: any) => {
        let finalChunk = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }
        if (interim.trim()) {
          latestInterimRef.current = interim.trim();
          setInterimText(interim.trim());
        }
        if (finalChunk.trim()) {
          speechDeliveredRef.current = true;
          deliveredCountRef.current += 1;
          latestInterimRef.current = '';
          setInterimText('');
          onTranscriptRef.current(finalChunk.trim());
        }
      };

      recognition.onerror = () => {
        // Fallback WAV transcription on stop handles everything reliably
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      // Ignore if browser SpeechRecognition is blocked
    }
  };

  const transcribeCapturedWavFallback = async () => {
    const chunks = pcmChunksRef.current;
    const totalSamples = totalSamplesRef.current;
    // Require at least ~0.25s of audio (4000 samples at 16kHz)
    if (!chunks.length || totalSamples < 4000) {
      if (deliveredCountRef.current === 0) {
        showTempStatus('Recording too short — speak for at least 1 second.');
      }
      return;
    }

    setIsTranscribing(true);
    try {
      const wavBase64 = encodeWavFromInt16Chunks(chunks, 16000);
      const response = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          language,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const text = String(data.transcript || '').trim();
        if (text) {
          deliveredCountRef.current += 1;
          onTranscriptRef.current(text);
        } else if (deliveredCountRef.current === 0) {
          showTempStatus('No clear speech detected. Please speak closer to the mic.');
        }
      } else {
        showTempStatus(data.error || 'Voice transcription failed. Please try again.');
      }
    } catch {
      showTempStatus('Network error during voice transcription.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const finishStopFlow = async () => {
    setIsRecording(false);
    setHasSpeechSignal(false);
    cleanupAudioPipeline();

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && wsReadyRef.current) {
      setIsTranscribing(true);
      try {
        ws.send(JSON.stringify({ type: 'stop' }));
      } catch {}

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (stopWaitTimerRef.current) {
            window.clearTimeout(stopWaitTimerRef.current);
            stopWaitTimerRef.current = null;
          }
          resolve();
        };

        const prevOnMessage = ws.onmessage;
        ws.onmessage = (ev) => {
          if (prevOnMessage) prevOnMessage.call(ws, ev);
          try {
            const msg = JSON.parse(ev.data);
            if (msg?.type === 'done' || msg?.type === 'error') {
              finish();
            }
          } catch {}
        };
        ws.addEventListener('close', finish, { once: true });
        stopWaitTimerRef.current = window.setTimeout(finish, 1300);
      });

      try {
        ws.close();
      } catch {}
      wsRef.current = null;
      setIsTranscribing(false);
    } else if (ws) {
      try {
        ws.close();
      } catch {}
      wsRef.current = null;
    }

    // Commit any trailing uncommitted interim phrase, or run full WAV fallback if nothing was delivered yet
    if (latestInterimRef.current) {
      deliveredCountRef.current += 1;
      onTranscriptRef.current(latestInterimRef.current);
      latestInterimRef.current = '';
      setInterimText('');
    } else if (deliveredCountRef.current === 0 && !speechDeliveredRef.current) {
      await transcribeCapturedWavFallback();
    }
    setInterimText('');
  };

  const stopRecording = () => {
    void finishStopFlow();
  };

  const startRecording = async () => {
    playSound('pop');
    setStatusMessage(null);
    setInterimText('');
    latestInterimRef.current = '';
    speechDeliveredRef.current = false;
    deliveredCountRef.current = 0;
    pcmChunksRef.current = [];
    totalSamplesRef.current = 0;
    wsReadyRef.current = false;
    wsFailedRef.current = false;
    setSeconds(0);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      startWebSpeechFallback();
      if (recognitionRef.current) {
        setIsRecording(true);
        timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      } else {
        showTempStatus('Microphone is not supported in this browser.');
      }
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
    } catch (err: any) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        showTempStatus('Microphone permission blocked. Allow mic access in browser settings.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        showTempStatus('No microphone found on this device.');
      } else {
        showTempStatus('Could not access microphone.');
      }
      return;
    }

    // Initialize Web Audio 16kHz PCM capture
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx: AudioContext = new AudioCtx({ sampleRate: 16000 });
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      audioCtxRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      sourceRef.current = source;

      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Silent gain node keeps ScriptProcessor ticking in Chrome/Safari without speaker feedback
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      gainRef.current = silentGain;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      // Connect real-time Gemini Live Transcribe WebSocket (/ws/live-transcribe)
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws/live-transcribe?lang=${encodeURIComponent(language)}`;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        const connectTimeout = window.setTimeout(() => {
          if (!wsReadyRef.current && !wsFailedRef.current) {
            wsFailedRef.current = true;
            try {
              ws.close();
            } catch {}
            startWebSpeechFallback();
          }
        }, 2500);

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg?.type === 'ready') {
              window.clearTimeout(connectTimeout);
              wsReadyRef.current = true;
            } else if (msg?.type === 'interim' && typeof msg.text === 'string') {
              const txt = msg.text.trim();
              if (txt) {
                latestInterimRef.current = txt;
                setInterimText(txt);
              }
            } else if (msg?.type === 'final' && typeof msg.text === 'string') {
              const txt = msg.text.trim();
              if (txt) {
                deliveredCountRef.current += 1;
                latestInterimRef.current = '';
                setInterimText('');
                onTranscriptRef.current(txt);
              }
            } else if (msg?.type === 'error') {
              window.clearTimeout(connectTimeout);
              wsFailedRef.current = true;
              startWebSpeechFallback();
            }
          } catch {}
        };

        ws.onerror = () => {
          window.clearTimeout(connectTimeout);
          wsFailedRef.current = true;
          startWebSpeechFallback();
        };

        ws.onclose = () => {
          window.clearTimeout(connectTimeout);
        };
      } catch {
        wsFailedRef.current = true;
        startWebSpeechFallback();
      }

      processor.onaudioprocess = (event) => {
        const channelData = event.inputBuffer.getChannelData(0);
        // Simple RMS check for visual listening indicator
        let sumSq = 0;
        for (let i = 0; i < channelData.length; i += 8) {
          sumSq += channelData[i] * channelData[i];
        }
        const rms = Math.sqrt(sumSq / (channelData.length / 8));
        setHasSpeechSignal(rms > 0.015);

        const pcm16k = downsampleFloat32To16kInt16(channelData, audioCtx.sampleRate);

        // Store up to ~60s (960,000 samples) for seamless WAV fallback if needed
        if (totalSamplesRef.current < 960000) {
          pcmChunksRef.current.push(pcm16k);
          totalSamplesRef.current += pcm16k.length;
        }

        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && !wsFailedRef.current) {
          try {
            ws.send(JSON.stringify({ type: 'audio', audio: int16ToBase64(pcm16k) }));
          } catch {}
        }
      };

      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch {
      // If AudioContext unavailable, use Web Speech API alone
      cleanupAudioPipeline();
      startWebSpeechFallback();
      if (recognitionRef.current) {
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setSeconds((s) => s + 1);
        }, 1000);
      } else {
        showTempStatus('Live voice capture failed in this browser.');
      }
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="relative inline-flex items-center gap-2">
      <button
        type="button"
        onClick={toggleRecording}
        disabled={isTranscribing}
        title={isRecording ? 'Stop live audio transcription' : 'Start live audio transcription (Speech-to-Text)'}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-bold transition-all cursor-pointer select-none ${
          compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2 text-xs'
        } ${
          isRecording
            ? 'bg-red-500/25 border border-red-400 text-red-200 shadow-lg shadow-red-500/20'
            : isTranscribing
            ? 'bg-indigo-500/20 border border-indigo-400/40 text-indigo-200'
            : 'bg-white/10 hover:bg-white/15 border border-white/15 text-white/80 hover:text-white'
        } ${className}`}
      >
        {isTranscribing ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
            {!compact && <span>Transcribing...</span>}
          </>
        ) : isRecording ? (
          <>
            <span className={`w-2 h-2 rounded-full ${hasSpeechSignal ? 'bg-emerald-400 scale-125' : 'bg-red-400 animate-pulse'} transition-transform shrink-0`} />
            <MicOff className="w-3.5 h-3.5 text-red-300 shrink-0" />
            <span>Stop ({formatDuration(seconds)})</span>
          </>
        ) : (
          <>
            <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            {!compact && (
              mobileLabel ? (
                <>
                  <span className="sm:hidden">{mobileLabel}</span>
                  <span className="hidden sm:inline">{label}</span>
                </>
              ) : (
                <span>{label}</span>
              )
            )}
          </>
        )}
      </button>

      {(isRecording || statusMessage) && (
        <div className="absolute bottom-full mb-2 right-0 sm:left-0 sm:right-auto z-50 min-w-[210px] max-w-[300px] px-3 py-2 rounded-xl bg-slate-900/95 border border-white/15 shadow-xl text-[11px] leading-snug pointer-events-none">
          {statusMessage ? (
            <span className="font-semibold text-amber-300">{statusMessage}</span>
          ) : interimText ? (
            <div className="text-slate-100">
              <span className="text-[10px] uppercase tracking-wider font-black text-emerald-400 block mb-0.5">
                Live Transcribing
              </span>
              <span className="italic text-slate-200">&ldquo;{interimText}&rdquo;</span>
            </div>
          ) : (
            <span className="text-emerald-300 font-semibold">
              {hasSpeechSignal ? 'Hearing speech...' : 'Listening — speak clearly into your mic...'}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

interface CloudTTSButtonProps {
  text: string;
  language?: string;
  className?: string;
}

/**
 * Production Cloud TTS Button using Gemini 3.8 Flash Lite TTS (`/api/tts`)
 * with instant fallback to browser SpeechSynthesis.
 */
export const CloudTTSButton: React.FC<CloudTTSButtonProps> = ({
  text,
  language = 'en',
  className = '',
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleTogglePlay = async () => {
    playSound('pop');
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsPlaying(false);
      return;
    }

    const cleanText = text
      .replace(/[#*_`~>-]/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);

    if (!cleanText) return;

    setIsLoadingAudio(true);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText, language }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.audioBase64) {
          const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
          audioRef.current = audio;
          audio.onended = () => setIsPlaying(false);
          audio.onerror = () => setIsPlaying(false);
          setIsLoadingAudio(false);
          setIsPlaying(true);
          await audio.play();
          return;
        }
      }
    } catch {
      setIsPlaying(false);
    }

    setIsLoadingAudio(false);
    if ('speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      const wasBusy = synth.speaking || synth.pending;
      if (wasBusy) synth.cancel();
      if (synth.paused) synth.resume();

      const speakNow = () => {
        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.lang = SPEECH_LANG_MAP[language] || 'en-IN';
        utterance.onend = () => setIsPlaying(false);
        utterance.onerror = () => setIsPlaying(false);
        setIsPlaying(true);
        synth.speak(utterance);
      };

      if (wasBusy) {
        window.setTimeout(speakNow, 55);
      } else {
        speakNow();
      }
    }
  };

  return (
    <button
      type="button"
      onClick={handleTogglePlay}
      disabled={isLoadingAudio}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
        isPlaying
          ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
          : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/75 hover:text-white'
      } ${className}`}
    >
      {isLoadingAudio ? (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
          <span>Preparing Voice...</span>
        </>
      ) : isPlaying ? (
        <>
          <VolumeX className="w-3.5 h-3.5 text-amber-400" />
          <span>Stop Audio</span>
        </>
      ) : (
        <>
          <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
          <span>Listen</span>
        </>
      )}
    </button>
  );
};
