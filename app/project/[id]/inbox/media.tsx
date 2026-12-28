'use client';
import { useState, useEffect, useRef } from 'react';
import { Mic, Play, Pause, Trash2, Square, Download, RefreshCw } from 'lucide-react';

export type Attachment = { name: string; data: string; voice?: boolean };
export async function attachment(file: Blob, name: string, voice = false): Promise<Attachment> {
  if (!file.size || file.size > 5242880) throw Error('Tamanho inválido');
  const reader = new FileReader();
  const data = await new Promise<string>((resolve, reject) => {
    reader.onload = () =>
      resolve(
        String(reader.result).replace(
          /^data:[^,]+,/,
          'data:' +
            file.type.split(';')[0].replace('audio/x-m4a', 'audio/mp4').replace('audio/x-wav', 'audio/wav') +
            ';base64,',
        ),
      );
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return { name, data, voice };
}
function duration(n: number) {
  return Number.isFinite(n) ? Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0') : '–:––';
}
export function VoiceRecorder({
  ready,
  finish,
  fail,
}: {
  ready: boolean;
  finish: (a: Attachment) => void;
  fail: (e: string) => void;
}) {
  const [seconds, setSeconds] = useState(-1);
  const rec = useRef<MediaRecorder | null>(null),
    session = useRef(0);
  function stop(discard = false) {
    if (discard) session.current++;
    const r = rec.current;
    rec.current = null;
    if (r && r.state !== 'inactive') r.stop();
    r?.stream.getTracks().forEach((t) => t.stop());
    setSeconds(discard ? -1 : -2);
  }
  useEffect(
    () => () => {
      session.current++;
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  useEffect(() => {
    if (seconds < 0) return;
    const timer = setTimeout(() => (seconds >= 299 ? stop() : setSeconds(seconds + 1)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function start() {
    const ticket = ++session.current;
    setSeconds(-2);
    fail('');
    let stream: MediaStream | undefined;
    try {
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find(
        (v) => MediaRecorder.isTypeSupported(v),
      );
      if (!mimeType) throw Error();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (ticket !== session.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = (rec.current = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 }));
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onerror = () => {
        if (ticket === session.current) {
          stop(true);
          fail('A gravação foi interrompida.');
        }
      };
      r.onstop = async () => {
        r.stream.getTracks().forEach((t) => t.stop());
        if (ticket !== session.current) return;
        try {
          const file = await attachment(new Blob(chunks, { type: mimeType }), 'Mensagem de voz', true);
          if (ticket === session.current) finish(file);
        } catch {
          fail('Gravação vazia ou maior que 5 MB. Tente novamente.');
        } finally {
          if (ticket === session.current) setSeconds(-1);
        }
      };
      r.start();
      setSeconds(0);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (ticket === session.current) {
        setSeconds(-1);
        fail('Não foi possível gravar. Confira a permissão do microfone ou anexe um áudio.');
      }
    }
  }
  return seconds === -1 ? (
    <button
      className="round"
      title="Gravar áudio"
      aria-label="Gravar áudio"
      disabled={!ready}
      onClick={start}
    >
      <Mic size={20} />
    </button>
  ) : (
    <div className="recording bar">
      <button onClick={() => stop(true)} aria-label="Cancelar gravação">
        <Trash2 size={17} />
      </button>
      {seconds < 0 ? (
        'Preparando…'
      ) : (
        <>
          <strong>● {duration(seconds)}</strong>
          <button onClick={() => stop()}>
            <Square size={14} />
            Parar
          </button>
        </>
      )}
    </div>
  );
}

export function TalkMedia({ src, image = false }: { src: string; image?: boolean }) {
  const [url, setUrl] = useState(src.startsWith('data:') ? src : ''),
    [failed, fail] = useState(false),
    [busy, loading] = useState(false);
  const [playing, play] = useState(false),
    [time, setTime] = useState(0),
    [length, setLength] = useState(0),
    [rate, setRate] = useState(1);
  const audio = useRef<HTMLAudioElement>(null),
    root = useRef<HTMLDivElement>(null),
    file = useRef(''),
    controller = useRef<AbortController | null>(null);
  async function load() {
    if (file.current) return file.current;
    if (src.startsWith('data:')) return src;
    if (controller.current) return;
    const c = (controller.current = new AbortController());
    loading(true);
    try {
      const res = await fetch(src, { signal: c.signal });
      if (!res.ok) throw Error();
      const blob = await res.blob();
      if (c.signal.aborted) return;
      file.current = URL.createObjectURL(blob);
      setUrl(file.current);
      return file.current;
    } catch {
      if (!c.signal.aborted) fail(true);
    } finally {
      if (!c.signal.aborted) {
        loading(false);
        controller.current = null;
      }
    }
  }
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (image && entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        void load();
      }
    });
    if (root.current) observer.observe(root.current);
    return () => {
      observer.disconnect();
      controller.current?.abort();
      controller.current = null;
      URL.revokeObjectURL(file.current);
      file.current = '';
    };
  }, [image, src]);
  async function toggle() {
    const a = audio.current;
    if (!a) return;
    if (!a.paused) {
      a.pause();
      return;
    }
    const u = url || (await load());
    if (!u || a !== audio.current) return;
    if (!a.src) a.src = u;
    a.playbackRate = rate;
    try {
      await a.play();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') fail(true);
    }
  }
  return (
    <div ref={root} className="talk-media">
      {failed ? (
        <button
          onClick={() => {
            fail(false);
            URL.revokeObjectURL(file.current);
            file.current = '';
            setUrl('');
            void load();
          }}
        >
          <RefreshCw size={16} /> {image ? 'Imagem' : 'Áudio'} indisponível · Tentar novamente
        </button>
      ) : image ? (
        url ? (
          <a href={url} target="_blank" rel="noreferrer">
            <img alt="Imagem da conversa" src={url} onError={() => fail(true)} />
          </a>
        ) : (
          <span>Carregando imagem…</span>
        )
      ) : (
        <>
          <audio
            ref={audio}
            src={src.startsWith('data:') ? src : undefined}
            preload="metadata"
            onDurationChange={(e) => setLength(e.currentTarget.duration)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onPlay={(e) => {
              document.querySelectorAll('audio').forEach((a) => {
                if (a !== e.currentTarget) a.pause();
              });
              play(true);
            }}
            onPause={() => play(false)}
            onEnded={() => play(false)}
            onError={() => fail(true)}
          />
          <button onClick={toggle} disabled={busy} aria-label={playing ? 'Pausar áudio' : 'Ouvir áudio'}>
            {busy ? '…' : playing ? <Pause size={20} /> : <Play size={20} fill="currentColor" />}
          </button>
          <div className="track">
            <input
              type="range"
              aria-label="Posição do áudio"
              min={0}
              max={Number.isFinite(length) ? length : 0}
              step={0.01}
              value={time}
              disabled={!Number.isFinite(length) || !length}
              onChange={(e) => {
                if (audio.current) audio.current.currentTime = +e.target.value;
              }}
            />
            <span>{time || length ? duration(time || length) : 'Áudio'}</span>
          </div>
          <button
            aria-label="Velocidade do áudio"
            onClick={() => {
              const next = rate === 2 ? 1 : rate + 0.5;
              setRate(next);
              if (audio.current) audio.current.playbackRate = next;
            }}
          >
            {rate}×
          </button>
          {url && (
            <a aria-label="Baixar áudio" download="" href={url}>
              <Download size={15} />
            </a>
          )}
        </>
      )}
    </div>
  );
}
