import { useEffect, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import { ImagePlus, ScanText, X } from 'lucide-react';

type Screen = { file: File; preview: string; text: string };
type OcrZone = { x:number; y:number; w:number; h:number; color:string; label:string };
const DEFAULT_ZONES: OcrZone[][] = [
  [{x:.205,y:.416,w:.13,h:.022,color:'#f59e0b',label:'Lancement'}, ...[.368,.397,.426].flatMap((y,row)=>[.322,.479,.637].map((x,col)=>({x,y,w:.10,h:.022,color:row===0?'#ef4444':row===1?'#3b82f6':'#22c55e',label:(row===0?'Temps ':row===1?'Vitesse ':'Régime ')+(col+1)})))],
  [.326,.394,.458,.523,.587,.654,.718,.783].map((y,row)=>({x:.49,y:y-.025,w:.16,h:.05,color:row===0?'#f59e0b':row===1?'#71717a':'#a855f7',label:['Temps final','Réaction ignorée','0–100','0–160','Vmax','60 ft','1/4 mile','1/2 mile'][row]}))
];

export type OcrMetrics = {
  finalTime?: number;
  zeroTo100?: number;
  zeroTo160?: number;
  vmax?: number;
  sixtyFt?: number;
  quarterMile?: number;
  halfMile?: number;
  launchRpm?: number;
  shifts?: { time_s: number; speed_kmh: number; rpm: number }[];
};

type Props = {
  gearsCount: number;
  onExtract: (values: OcrMetrics) => void;
};

const numberTokens = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)?/g) ?? [])
    .map(value => Number(value.replace(',', '.')))
    .filter(value => Number.isFinite(value));

async function cropAndRead(
  worker: Awaited<ReturnType<typeof createWorker>>,
  file: File,
  x: number, y: number, width: number, height: number,
) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = 5;
  canvas.width = Math.round(width * bitmap.width * scale);
  canvas.height = Math.round(height * bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Impossible de préparer la capture.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, x * bitmap.width, y * bitmap.height, width * bitmap.width, height * bitmap.height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const gray = image.data[i] * 0.299 + image.data[i + 1] * 0.587 + image.data[i + 2] * 0.114;
    const contrast = Math.max(0, Math.min(255, (gray - 105) * 1.55 + 128));
    image.data[i] = contrast;
    image.data[i + 1] = contrast;
    image.data[i + 2] = contrast;
  }
  ctx.putImageData(image, 0, 0);
  const result = await worker.recognize(canvas);
  return result.data.text.trim();
}

function parseStats(texts: string[], gearsCount: number): OcrMetrics {
  const count = Math.max(3, Math.min(8, gearsCount - 1));
  const launchRpm = parseMetric(texts[0] ?? '', 1000, 15000);
  const timeRows = texts.slice(1, 1 + count);
  const speedRows = texts.slice(1 + count, 1 + count * 2);
  const rpmRows = texts.slice(1 + count * 2, 1 + count * 3);
  const shifts = Array.from({ length: count }, (_, index) => ({
    time_s: parseMetric(timeRows[index] ?? '', 1, 60) ?? 0,
    speed_kmh: parseMetric(speedRows[index] ?? '', 30, 500) ?? 0,
    rpm: parseMetric(rpmRows[index] ?? '', 1000, 15000) ?? 0,
  }));
  return { launchRpm, shifts };
}

function numericCandidates(raw: string): number[] {
  const cleaned = raw.trim().replace(/[^0-9.,]/g, '');
  if (!cleaned) return [];
  const candidates: number[] = [];
  if (/[.,]/.test(cleaned)) {
    const direct = Number(cleaned.replace(',', '.'));
    if (Number.isFinite(direct)) candidates.push(direct);
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return candidates;
  const directDigits = Number(digits);
  if (Number.isFinite(directDigits)) candidates.push(directDigits);
  // Le jeu affiche généralement trois décimales. L'OCR supprime parfois
  // le séparateur : on teste les placements possibles au lieu de deviner.
  for (let decimals = 1; decimals <= 3; decimals++) {
    if (digits.length > decimals) {
      const value = Number(digits.slice(0, -decimals) + '.' + digits.slice(-decimals));
      if (Number.isFinite(value)) candidates.push(value);
    }
  }
  return [...new Set(candidates)];
}

function parseMetric(raw: string, min: number, max: number): number | undefined {
  const candidates = numericCandidates(raw).filter(value => value >= min && value <= max);
  if (!candidates.length) return undefined;
  // Priorité au format trois décimales lorsque le séparateur a été perdu.
  const digits = raw.replace(/\D/g, '');
  if (!/[.,]/.test(raw) && digits.length >= 4) {
    const threeDecimals = Number(digits.slice(0, -3) + '.' + digits.slice(-3));
    if (threeDecimals >= min && threeDecimals <= max) return Math.floor(threeDecimals * 1000) / 1000;
  }
  return Math.floor(candidates[0] * 1000) / 1000;
}

function parseResultRows(rows: string[]): OcrMetrics {
  // Ligne 2 = temps de réaction (--/--), volontairement ignorée.
  return {
    finalTime: parseMetric(rows[0] ?? '', 10, 60),
    zeroTo100: parseMetric(rows[2] ?? '', 1, 20),
    zeroTo160: parseMetric(rows[3] ?? '', 2, 30),
    vmax: parseMetric(rows[4] ?? '', 100, 500),
    sixtyFt: parseMetric(rows[5] ?? '', 0.5, 10),
    quarterMile: parseMetric(rows[6] ?? '', 5, 30),
    halfMile: parseMetric(rows[7] ?? '', 8, 45),
  };
}

export default function OcrImport({ gearsCount, onExtract }: Props) {
  const [screens, setScreens] = useState<(Screen | null)[]>([null, null]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [combinedText, setCombinedText] = useState('');
  const [previewValues, setPreviewValues] = useState<OcrMetrics | null>(null);
  const [showOcrZones, setShowOcrZones] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [zones, setZones] = useState<OcrZone[][]>(() => {
    try { const saved = localStorage.getItem('nitronation-ocr-zones-v1'); return saved ? JSON.parse(saved) as OcrZone[][] : DEFAULT_ZONES; }
    catch { return DEFAULT_ZONES; }
  });
  const dragRef = useRef<{screen:number;zone:number;mode:'move'|'resize';startX:number;startY:number;original:OcrZone;rect:DOMRect}|null>(null);
  const inputRefs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const image = Array.from(event.clipboardData?.items ?? [])
        .find(item => item.type.startsWith('image/'))?.getAsFile();
      if (!image) return;
      event.preventDefault();
      setScreens(current => {
        const index = current.findIndex(screen => screen === null);
        const target = index === -1 ? 1 : index;
        const preview = URL.createObjectURL(image);
        const next = [...current] as (Screen | null)[];
        if (next[target]?.preview) URL.revokeObjectURL(next[target]!.preview);
        next[target] = { file: image, preview, text: '' };
        return next;
      });
      setCombinedText('');
      setPreviewValues(null);
      setMessage('Capture collée. Tu peux ajouter la deuxième image.');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  function addFile(index: number, file?: File) {
    if (!file || !file.type.startsWith('image/')) return;
    const preview = URL.createObjectURL(file);
    setScreens(current => {
      const next = [...current] as (Screen | null)[];
      if (next[index]?.preview) URL.revokeObjectURL(next[index]!.preview);
      next[index] = { file, preview, text: '' };
      return next;
    });
    setCombinedText('');
    setPreviewValues(null);
    setMessage('');
  }

  function removeScreen(index: number) {
    setScreens(current => {
      const next = [...current] as (Screen | null)[];
      if (next[index]?.preview) URL.revokeObjectURL(next[index]!.preview);
      next[index] = null;
      return next;
    });
    setCombinedText('');
    setPreviewValues(null);
  }

  function updateZone(si:number, zi:number, next:OcrZone) {
    setZones(current => {
      const updated = current.map((group,i) => i===si ? group.map((zone,j) => j===zi ? next : zone) : group);
      localStorage.setItem('nitronation-ocr-zones-v1', JSON.stringify(updated));
      return updated;
    });
  }
  function beginZoneAdjust(event:React.PointerEvent, si:number, zi:number, mode:'move'|'resize') {
    event.preventDefault(); event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).closest('[data-image-stage]')?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {screen:si,zone:zi,mode,startX:event.clientX,startY:event.clientY,original:{...zones[si][zi]},rect};
  }
  function moveZonePointer(event:React.PointerEvent) {
    const d=dragRef.current; if(!d) return;
    const dx=(event.clientX-d.startX)/d.rect.width, dy=(event.clientY-d.startY)/d.rect.height, o=d.original;
    const next=d.mode==='move' ? {...o,x:Math.max(0,Math.min(1-o.w,o.x+dx)),y:Math.max(0,Math.min(1-o.h,o.y+dy))} : {...o,w:Math.max(.025,Math.min(1-o.x,o.w+dx)),h:Math.max(.012,Math.min(1-o.y,o.h+dy))};
    updateZone(d.screen,d.zone,next);
  }
  function endZonePointer(){dragRef.current=null;}

  async function recognize() {
    if (!screens[0] || !screens[1] || busy) {
      setMessage('Ajoute les deux captures dans l’ordre : 1) STATS VITESSES, 2) VOTRE RÉSULTAT.');
      return;
    }
    setBusy(true);
    setProgress(0);
    setMessage('Chargement du moteur OCR gratuit…');
    setCombinedText('');
    setPreviewValues(null);
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker('eng', 1, {
        logger: event => {
          if (event.status === 'recognizing text') setProgress(Math.round(event.progress * 100));
          if (event.status === 'loading language traineddata') setMessage('Téléchargement du modèle de reconnaissance (mis en cache)…');
        }
      });
      await worker.setParameters({
        tessedit_pageseg_mode: '8',
        tessedit_char_whitelist: '0123456789.,',
      });

      // Capture 1 : les trois bandes horizontales contiennent, de gauche à droite,
      // les temps, les vitesses, puis le régime de lancement et les régimes de passage.
      setMessage('Lecture des statistiques de vitesse…');
      // Capture 1 : lecture de chaque chiffre dans une petite zone connue.
      // Pour la configuration minimale (4 rapports), le lancement est à gauche,
      // puis les trois colonnes de passages sont réparties sur le panneau.
      const statsRows = await Promise.all(zones[0].map(zone => cropAndRead(worker!, screens[0]!.file, zone.x, zone.y, zone.w, zone.h)));
      const stats = parseStats(statsRows, gearsCount);

      // Capture 2 : les huit lignes sont lues dans leur colonne de valeurs.
      // Le temps de réaction (index 1) est toujours --/-- et n'est pas importé.
      setMessage('Lecture des résultats du mile…');
      // Valeurs alignées dans la colonne centrale, une petite bande par ligne.
      // Les centres sont calés sur les textes visibles (pas sur les libellés à gauche).
      const resultRows = await Promise.all(zones[1].map(zone => cropAndRead(worker!, screens[1]!.file, zone.x, zone.y, zone.w, zone.h)));
      const result = parseResultRows(resultRows);
      const extracted = { ...result, ...stats };
      setPreviewValues(extracted);
      onExtract(extracted);
      const allText = [
        'CAPTURE 1 — STATS VITESSES',
        ...statsRows.map((row, index) => `Zone stats ${index + 1}: ${row}`),
        'CAPTURE 2 — VOTRE RÉSULTAT',
        ...resultRows.map((row, index) => `Ligne résultat ${index + 1}: ${index === 1 ? '[Temps de réaction ignoré : --/--]' : row}`),
      ].join('\n');
      setCombinedText(allText);
      setMessage('Extraction terminée : les champs détectés ont été préremplis. Vérifie chaque valeur avant Enregistrer le run.');
      setProgress(100);
    } catch (error) {
      setMessage(error instanceof Error ? `Erreur OCR : ${error.message}` : 'La reconnaissance a échoué.');
    } finally {
      if (worker) await worker.terminate();
      setBusy(false);
    }
  }

  return <section className="rounded-xl border border-sky-900/60 bg-zinc-900 p-5 space-y-4">
    <div className="flex items-center gap-3">
      <div className="rounded-lg bg-sky-500/15 p-2 text-sky-300"><ScanText className="h-5 w-5" /></div>
      <div><h2 className="font-semibold text-lg">Import des résultats par OCR</h2>
        <p className="text-xs text-zinc-400">Deux captures · lecture ciblée et gratuite dans ton navigateur</p></div>
    </div>
    <p className="text-sm text-zinc-300">Ajoute dans l’ordre : Capture 1 « STATS VITESSES », puis Capture 2 « VOTRE RÉSULTAT ». Colle avec Ctrl + V ou sélectionne les images. Les images restent dans ton navigateur.</p>
    <div className="grid gap-4 grid-cols-1">
      {screens.map((screen, index) => <div key={index} className="rounded-lg border border-zinc-700 bg-zinc-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between"><span className="text-sm font-medium">Capture {index + 1} — {index === 0 ? 'Stats vitesses' : 'Votre résultat'}</span>
          {screen && <button type="button" onClick={() => removeScreen(index)} className="text-zinc-500 hover:text-red-400" aria-label={`Retirer la capture ${index + 1}`}><X className="h-4 w-4" /></button>}
        </div>
        {screen ? <div className="relative inline-block max-w-full overflow-visible rounded-md bg-black">
          <img src={screen.preview} alt={`Capture de course ${index + 1}`} className="block max-h-[70vh] max-w-full w-auto object-contain" />
          {showOcrZones && <div data-image-stage className="absolute inset-0 touch-none" onPointerMove={moveZonePointer} onPointerUp={endZonePointer} onPointerCancel={endZonePointer}>
            {zones[index].map((zone, zoneIndex) => <div key={zoneIndex} title={zone.label} onPointerDown={event => beginZoneAdjust(event,index,zoneIndex,"move")} className="absolute cursor-move border-2" style={{left:(zone.x*100)+"%",top:(zone.y*100)+"%",width:(zone.w*100)+"%",height:(zone.h*100)+"%",borderColor:zone.color,backgroundColor:"transparent",touchAction:"none"}}>
              <span className="pointer-events-none absolute -top-4 left-0 whitespace-nowrap rounded px-1 text-[9px] leading-3 text-white" style={{backgroundColor:zone.color}}>{zone.label}</span>
              <span onPointerDown={event => beginZoneAdjust(event,index,zoneIndex,"resize")} className="absolute -bottom-1 -right-1 h-3 w-3 cursor-nwse-resize border-2 border-white bg-transparent" />
            </div>)}
          </div>}
        </div>
          : <button type="button" onClick={() => inputRefs[index].current?.click()} className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-zinc-700 text-sm text-zinc-400 hover:border-sky-500 hover:text-white"><ImagePlus className="h-6 w-6" />Coller ou choisir une image</button>}
        <input ref={inputRefs[index]} type="file" accept="image/*" className="hidden" onChange={event => addFile(index, event.target.files?.[0])} />
        {screen?.text && <p className="text-xs text-emerald-300">Capture prête.</p>}
      </div>)}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => setShowOcrZones(value => !value)} disabled={!screens.some(Boolean)} className="rounded-lg border border-amber-500/60 px-4 py-2.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/10 disabled:opacity-40">{showOcrZones ? 'Masquer les zones OCR' : 'Afficher les zones OCR'}</button>
      <button type="button" onClick={recognize} disabled={busy || !screens.some(Boolean)} className="rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50">{busy ? `Reconnaissance… ${progress}%` : 'Reconnaître et préremplir le run'}</button>
      {busy && <div className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-zinc-800"><div className="h-full bg-sky-400 transition-all" style={{ width: `${progress}%` }} /></div>}
    </div>
    {showOcrZones && <div className="rounded-lg border border-amber-900/60 bg-amber-950/10 p-3 text-xs text-zinc-300">
      <p className="mb-2 font-semibold text-amber-200">Repères des zones de lecture</p>
      <p><span className="text-amber-400">■</span> Lancement / temps final · <span className="text-red-400">■</span> Temps de passage · <span className="text-blue-400">■</span> Vitesses · <span className="text-green-400">■</span> Régimes · <span className="text-purple-400">■</span> Statistiques de résultat · Gris : réaction ignorée.</p>
      <p className="mt-1 text-zinc-300">Fais glisser un rectangle pour le déplacer. Attrape le petit carré en bas à droite pour le redimensionner. Les cadres sont transparents : seuls leurs contours colorés restent visibles. Les réglages sont conservés dans ce navigateur.</p>
<button type="button" onClick={() => {setZones(DEFAULT_ZONES);localStorage.removeItem("nitronation-ocr-zones-v1");}} className="mt-2 rounded border border-zinc-600 px-3 py-1.5 text-xs hover:bg-zinc-800">Réinitialiser les zones</button>
    </div>}
    {message && <p className="text-xs text-zinc-300" role="status">{message}</p>}
    {previewValues && <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3 text-xs text-emerald-200">
      <p className="font-semibold mb-2">Valeurs extraites — à vérifier</p>
      <p>Temps : {previewValues.finalTime ?? '—'} s · Vmax : {previewValues.vmax ?? '—'} km/h · 0–100 : {previewValues.zeroTo100 ?? '—'} s · 0–160 : {previewValues.zeroTo160 ?? '—'} s</p>
      <p>60 ft : {previewValues.sixtyFt ?? '—'} s · 1/4 mile : {previewValues.quarterMile ?? '—'} s · 1/2 mile : {previewValues.halfMile ?? '—'} s</p>
      <p>Lancement : {previewValues.launchRpm ?? '—'} tr/min · Passages détectés : {previewValues.shifts?.length ?? 0}/{Math.max(0, gearsCount - 1)}</p>
    </div>}
    {combinedText && <label className="block space-y-2 text-xs text-zinc-400">Contrôle des zones OCR
      <textarea readOnly value={combinedText} rows={10} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-200" />
    </label>}
  </section>;
}
