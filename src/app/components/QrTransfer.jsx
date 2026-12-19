import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  CameraIcon, UploadIcon, CopyIcon, CheckIcon, PlayIcon, PauseIcon,
  ChevronLeftIcon, ChevronRightIcon, WifiIcon, QrCodeIcon, XIcon, DownloadIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { summarizeForTeacher } from '@/engine/index.js';
import {
  encodeSummaryQR,
  decodeSummaryQR,
  encodeAssignmentQR,
  decodeAssignmentQR,
  encodePackToQRChunks,
  parsePackQRChunk,
  assemblePackFromChunks,
  detectQRType,
} from '@/engine/qrCodec.js';
import { savePack } from '@/packs/registry.js';
import { db } from '@/storage/db.js';
import { useApp } from '../store.jsx';

export function QrCanvas({ value, size = 220, label, errorCorrectionLevel = 'M' }) {
  const ref = useRef(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!ref.current || !value) return;
    let alive = true;
    QRCode.toCanvas(
      ref.current,
      value,
      { width: size, margin: 2, errorCorrectionLevel, color: { dark: '#111827', light: '#ffffff' } },
      (e) => { if (alive) setErr(e ? e.message : ''); },
    );
    return () => { alive = false; };
  }, [value, size, errorCorrectionLevel]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* ignore */ }
  };

  const downloadPng = () => {
    if (!ref.current) return;
    const a = document.createElement('a');
    a.href = ref.current.toDataURL('image/png');
    a.download = `${(label || 'memora-qr').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="rounded-lg border bg-white p-3">
        {err ? <p className="text-xs text-destructive" style={{ width: size }}>{err}</p> : <canvas ref={ref} />}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">{value.length} bytes · offline QR ({errorCorrectionLevel})</p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          {copied ? 'Copied' : 'Copy code'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={downloadPng} disabled={!!err}>
          <DownloadIcon className="size-3.5" />
          PNG
        </Button>
      </div>
    </div>
  );
}

export function QrScanModal({ open, title, description, continuous = false, onClose, onScan }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const lastRef = useRef({ text: '', at: 0 });
  const [camError, setCamError] = useState('');
  const [active, setActive] = useState(false);
  const [manual, setManual] = useState('');

  const stop = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setActive(false);
  };

  useEffect(() => {
    if (!open) { stop(); setCamError(''); return; }
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera not available here. Upload a QR PNG or paste the code below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setActive(true);
        const tick = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const img = ctx.getImageData(0, 0, c.width, c.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (code?.data) {
              const now = Date.now();
              if (code.data !== lastRef.current.text || now - lastRef.current.at > 1200) {
                lastRef.current = { text: code.data, at: now };
                onScan(code.data);
                if (!continuous) { stop(); onClose(); return; }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        if (!cancelled) setCamError('Camera permission denied or unavailable. Upload a QR image or paste the code below.');
      }
    })();
    return () => { cancelled = true; stop(); };
  }, [open, continuous]);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height);
        const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
        if (code?.data) {
          onScan(code.data);
          if (!continuous) onClose();
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-xl border bg-popover p-5 text-popover-foreground shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-semibold">{title}</h3>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <XIcon className="size-4" />
          </Button>
        </div>

        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-slate-950 flex items-center justify-center">
          <video ref={videoRef} playsInline muted className={active ? 'h-full w-full object-cover' : 'hidden'} />
          <canvas ref={canvasRef} className="hidden" />
          {!active ? <p className="px-6 text-center text-xs text-slate-300">{camError || 'Starting camera…'}</p> : null}
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent">
          <UploadIcon className="size-4" />
          Scan QR from image file
          <input type="file" accept="image/*" className="hidden" onChange={handleFile} />
        </label>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manual.trim()) return;
            onScan(manual.trim());
            setManual('');
            if (!continuous) onClose();
          }}
          className="flex gap-2"
        >
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Paste MS1:, MA1:, or MP1| code" className="font-mono text-xs" />
          <Button type="submit" size="sm">Import</Button>
        </form>
      </div>
    </div>
  );
}

/** Compact section for Settings / Progress so a student can show their anonymous Summary QR or scan an Assignment QR. */
export function StudentQrCard() {
  const { rawPack, state, now, addAssignment, assignments } = useApp();
  const [showQr, setShowQr] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [status, setStatus] = useState('');

  const summary = useMemo(() => (rawPack && state ? summarizeForTeacher(rawPack, state, now()) : null), [rawPack, state, now]);
  const qrValue = useMemo(() => (summary ? encodeSummaryQR(summary) : ''), [summary]);

  const handleScan = async (raw) => {
    try {
      const kind = detectQRType(raw);
      if (kind !== 'assignment') throw new Error('Expected a teacher assignment QR code (MA1).');
      const asg = decodeAssignmentQR(raw);
      await addAssignment(asg);
      setStatus(`Saved assignment "${asg.title}" (due ${asg.dueDate}).`);
    } catch (e) {
      setStatus(e.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setShowQr((v) => !v)} disabled={!qrValue}>
          <QrCodeIcon className="size-4" />
          {showQr ? 'Hide summary QR' : 'Show summary QR'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setScanOpen(true)}>
          <CameraIcon className="size-4" />
          Scan assignment QR
        </Button>
      </div>
      {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
      {showQr && qrValue ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Aggregate-only summary for <strong>{rawPack?.topic}</strong> — day precision only, no name or answers.
          </p>
          <QrCanvas value={qrValue} label={`summary-${rawPack?.id}`} />
        </div>
      ) : null}
      {assignments?.length ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Assignments received ({assignments.length})</p>
          <ul className="divide-y rounded-lg border">
            {assignments.map((a) => (
              <li key={a.id} className="px-3 py-2 text-sm flex flex-wrap justify-between gap-2">
                <span><strong>{a.title}</strong> · {a.skills.length} skills · {a.questionCount} questions</span>
                <span className="text-xs text-muted-foreground tabular-nums">Due {a.dueDate}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <QrScanModal
        open={scanOpen}
        title="Scan assignment QR"
        description="Point camera at the teacher's assignment QR code."
        onClose={() => setScanOpen(false)}
        onScan={handleScan}
      />
    </div>
  );
}

/** Teacher QR panel: scan student summaries, build assignment QR, share packs via QR carousel or local WebRTC. */
export function TeacherQrPanel({ pack, onSummaryImported, onPackInstalled }) {
  const { reloadPacks } = useApp();
  const [tab, setTab] = useState('scan');
  const [scanOpen, setScanOpen] = useState(false);
  const [scanMode, setScanMode] = useState('summary');
  const [msg, setMsg] = useState('');

  // Assignment builder
  const [asgTitle, setAsgTitle] = useState('Weekly Recall Check');
  const [asgDue, setAsgDue] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [asgCount, setAsgCount] = useState(6);
  const [asgTimed, setAsgTimed] = useState(0);
  const [asgSkills, setAsgSkills] = useState(() => pack?.skills?.map((s) => s.id) ?? []);

  useEffect(() => {
    setAsgSkills(pack?.skills?.map((s) => s.id) ?? []);
  }, [pack?.id]);

  const assignmentQr = useMemo(() => {
    if (!pack) return '';
    return encodeAssignmentQR({
      id: `asg-${pack.id.slice(0, 6)}-${asgDue.replace(/-/g, '')}`,
      title: asgTitle,
      packId: pack.id,
      skills: asgSkills.length ? asgSkills : pack.skills.map((s) => s.id),
      dueDate: asgDue,
      questionCount: asgCount,
      timedMinutes: asgTimed,
      requireConfidence: true,
    });
  }, [pack, asgTitle, asgSkills, asgDue, asgCount, asgTimed]);

  // Multi-part pack QR carousel
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [chunksMap, setChunksMap] = useState(() => new Map());
  const chunks = useMemo(() => (pack ? encodePackToQRChunks(pack, 380) : []), [pack]);

  useEffect(() => { setFrame(0); setPlaying(false); }, [pack?.id]);
  useEffect(() => {
    if (!playing || chunks.length < 2) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % chunks.length), 600);
    return () => clearInterval(id);
  }, [playing, chunks.length]);

  // Local WebRTC serverless transfer
  const [rtcMode, setRtcMode] = useState(false);
  const [rtcStatus, setRtcStatus] = useState('Idle (local Wi-Fi/hotspot, no server)');
  const [offerOut, setOfferOut] = useState('');
  const [answerOut, setAnswerOut] = useState('');
  const [remoteIn, setRemoteIn] = useState('');
  const pcRef = useRef(null);
  const dcRef = useRef(null);

  const wireDc = (dc) => {
    dcRef.current = dc;
    let buf = '';
    dc.onopen = () => setRtcStatus('Connected over local network — ready to send pack.');
    dc.onmessage = async (ev) => {
      if (ev.data === '__END__') {
        try {
          const incoming = JSON.parse(buf);
          buf = '';
          const res = await savePack(incoming);
          if (res.ok) {
            await reloadPacks();
            onPackInstalled?.(res.pack);
            setRtcStatus(`Installed "${res.pack.topic}" via local WebRTC.`);
          } else {
            setRtcStatus(`Pack validation failed: ${res.errors.join(', ')}`);
          }
        } catch (e) {
          setRtcStatus(e.message);
        }
      } else {
        buf += String(ev.data);
      }
    };
  };

  const makeOffer = async () => {
    pcRef.current?.close();
    const pc = new RTCPeerConnection({ iceServers: [] });
    pcRef.current = pc;
    wireDc(pc.createDataChannel('memora-pack'));
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((res) => setTimeout(res, 1000));
    setOfferOut(btoa(JSON.stringify(pc.localDescription)));
    setRtcStatus('Share Offer with receiver, then paste their Answer.');
  };

  const acceptOffer = async () => {
    try {
      pcRef.current?.close();
      const pc = new RTCPeerConnection({ iceServers: [] });
      pcRef.current = pc;
      pc.ondatachannel = (e) => wireDc(e.channel);
      await pc.setRemoteDescription(JSON.parse(atob(remoteIn.trim())));
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise((res) => setTimeout(res, 1000));
      setAnswerOut(btoa(JSON.stringify(pc.localDescription)));
      setRtcStatus('Send Answer back to sender.');
    } catch { setRtcStatus('Invalid Offer text.'); }
  };

  const finishAnswer = async () => {
    try {
      await pcRef.current?.setRemoteDescription(JSON.parse(atob(remoteIn.trim())));
      setRtcStatus('Handshake accepted — waiting for channel open.');
    } catch { setRtcStatus('Invalid Answer text.'); }
  };

  const sendPackRtc = () => {
    if (!dcRef.current || dcRef.current.readyState !== 'open' || !pack) return;
    const raw = JSON.stringify(pack);
    for (let i = 0; i < raw.length; i += 12000) dcRef.current.send(raw.slice(i, i + 12000));
    dcRef.current.send('__END__');
    setRtcStatus(`Sent "${pack.topic}" (${raw.length} bytes).`);
  };

  const handleScan = async (raw) => {
    try {
      const kind = detectQRType(raw);
      if (scanMode === 'summary' || kind === 'summary') {
        const s = decodeSummaryQR(raw);
        await db.put('summaries', undefined, s);
        await onSummaryImported?.();
        setMsg(`Imported anonymous summary for ${s.packId} (${s.day}).`);
        return;
      }
      if (scanMode === 'pack' || kind === 'pack') {
        const ch = parsePackQRChunk(raw);
        setChunksMap((prev) => {
          const same = !prev.size || prev.values().next().value.fullCrc === ch.fullCrc;
          const next = same ? new Map(prev) : new Map();
          next.set(ch.index, ch);
          if (next.size >= ch.total) {
            try {
              const assembled = assemblePackFromChunks(next);
              savePack(assembled).then(async (res) => {
                if (res.ok) {
                  await reloadPacks();
                  onPackInstalled?.(res.pack);
                  setMsg(`Verified & installed "${res.pack.topic}" from ${ch.total} QR frames.`);
                  setScanOpen(false);
                } else {
                  setMsg(`Pack failed validation: ${res.errors.join(', ')}`);
                }
              });
            } catch (e) { setMsg(e.message); }
          } else {
            setMsg(`Captured frame ${ch.index}/${ch.total} (${next.size} collected).`);
          }
          return next;
        });
        return;
      }
      throw new Error('Unrecognized Memora QR code.');
    } catch (e) {
      setMsg(e.message);
    }
  };

  if (!pack) return null;
  const current = chunks[frame];

  return (
    <section aria-labelledby="qr-h" className="mt-10 rounded-lg border p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 id="qr-h" className="flex items-center gap-2 text-lg font-semibold">
            <QrCodeIcon className="size-5 text-primary" aria-hidden="true" />
            Offline QR & local pack transfer
          </h4>
          <p className="text-sm text-muted-foreground">
            Run a whole classroom offline: scan anonymous summaries, send assignment QRs, or share packs via multi-part QR / local WebRTC.
          </p>
        </div>
        <div className="flex gap-1 rounded-md border bg-muted/40 p-1">
          {[
            { id: 'scan', label: 'Scan summary' },
            { id: 'assignment', label: 'Assignment QR' },
            { id: 'pack', label: 'Share pack' },
          ].map((item) => (
            <Button key={item.id} type="button" size="sm" variant={tab === item.id ? 'default' : 'ghost'} onClick={() => setTab(item.id)}>
              {item.label}
            </Button>
          ))}
        </div>
      </div>

      {msg ? <p role="status" className="rounded-md border bg-card px-3 py-2 text-sm">{msg}</p> : null}

      {tab === 'scan' ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => { setScanMode('summary'); setScanOpen(true); }}>
            <CameraIcon className="size-4" />
            Scan student summary QR
          </Button>
          <p className="text-sm text-muted-foreground">Accepts MS1 summary QR codes generated from each student’s Progress or Settings view.</p>
        </div>
      ) : null}

      {tab === 'assignment' ? (
        <div className="grid gap-6 md:grid-cols-[1fr_auto] items-start">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="asg-title">Title</Label>
                <Input id="asg-title" value={asgTitle} onChange={(e) => setAsgTitle(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="asg-due">Due date</Label>
                <Input id="asg-due" type="date" value={asgDue} onChange={(e) => setAsgDue(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="asg-q">Questions</Label>
                <Input id="asg-q" type="number" min={2} max={30} value={asgCount} onChange={(e) => setAsgCount(Number(e.target.value) || 6)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="asg-t">Time limit (min, 0 = none)</Label>
                <Input id="asg-t" type="number" min={0} max={60} value={asgTimed} onChange={(e) => setAsgTimed(Number(e.target.value) || 0)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Skills ({asgSkills.length}/{pack.skills.length})</p>
              <div className="flex flex-wrap gap-2">
                {pack.skills.map((s) => {
                  const on = asgSkills.includes(s.id);
                  return (
                    <Button key={s.id} type="button" size="sm" variant={on ? 'default' : 'outline'}
                      onClick={() => setAsgSkills((prev) => (on ? prev.filter((id) => id !== s.id) : [...prev, s.id]))}>
                      {s.name}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
          <QrCanvas value={assignmentQr} label={`assignment-${pack.id}`} />
        </div>
      ) : null}

      {tab === 'pack' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={!rtcMode ? 'default' : 'outline'} onClick={() => setRtcMode(false)}>
              <QrCodeIcon className="size-4" /> Multi-part QR carousel ({chunks.length} frames)
            </Button>
            <Button type="button" size="sm" variant={rtcMode ? 'default' : 'outline'} onClick={() => setRtcMode(true)}>
              <WifiIcon className="size-4" /> Local Wi-Fi WebRTC
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setScanMode('pack'); setScanOpen(true); }}>
              <CameraIcon className="size-4" /> Receive pack frames
            </Button>
          </div>

          {!rtcMode && current ? (
            <div className="flex flex-col items-center gap-3">
              <p className="text-sm font-medium">{pack.topic} — frame {current.index} of {current.total} (CRC {current.fullCrc})</p>
              <QrCanvas value={current.frameText} size={240} label={`${pack.id}-part-${current.index}`} errorCorrectionLevel="L" />
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" onClick={() => { setPlaying(false); setFrame((f) => (f - 1 + chunks.length) % chunks.length); }}>
                  <ChevronLeftIcon className="size-4" />
                </Button>
                <Button type="button" size="sm" onClick={() => setPlaying((p) => !p)}>
                  {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
                  {playing ? 'Pause' : 'Auto-cycle'}
                </Button>
                <Button type="button" variant="outline" size="icon" onClick={() => { setPlaying(false); setFrame((f) => (f + 1) % chunks.length); }}>
                  <ChevronRightIcon className="size-4" />
                </Button>
              </div>
              {chunksMap.size ? (
                <p className="text-xs text-muted-foreground">Received {chunksMap.size} frames in buffer.</p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3 rounded-md border p-4">
              <p className="text-xs font-medium">{rtcStatus}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={makeOffer}>Create Offer</Button>
                <Button type="button" size="sm" variant="outline" onClick={sendPackRtc}>Send “{pack.topic}”</Button>
              </div>
              {offerOut ? <textarea readOnly rows={3} value={offerOut} className="w-full rounded border bg-muted/40 p-2 font-mono text-[11px]" /> : null}
              <textarea value={remoteIn} onChange={(e) => setRemoteIn(e.target.value)} rows={2} placeholder="Paste Offer or Answer from peer device…" className="w-full rounded border p-2 font-mono text-[11px]" />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={acceptOffer}>Accept Offer → Answer</Button>
                <Button type="button" size="sm" variant="outline" onClick={finishAnswer}>Finish with Answer</Button>
              </div>
              {answerOut ? <textarea readOnly rows={3} value={answerOut} className="w-full rounded border bg-muted/40 p-2 font-mono text-[11px]" /> : null}
            </div>
          )}
        </div>
      ) : null}

      <QrScanModal
        open={scanOpen}
        title={scanMode === 'pack' ? 'Scan multi-part pack QR frames' : 'Scan student anonymous summary QR'}
        description={scanMode === 'pack' ? 'Scan cycling frames in any order until the pack verifies.' : 'Decodes MS1 QR codes without storing learner identifiers.'}
        continuous={scanMode === 'pack'}
        onClose={() => setScanOpen(false)}
        onScan={handleScan}
      />
    </section>
  );
}
