import { useEffect, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import { ClipboardPaste, ImagePlus, ScanText, X } from 'lucide-react';

type Screen = { file: File; preview: string; text: string };

export default function OcrImport() {
  const [screens, setScreens] = useState<(Screen | null)[]>([null, null]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [combinedText, setCombinedText] = useState('');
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
      setMessage('Capture collée. Tu peux ajouter la deuxième image.');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => () => {
    screens.forEach(screen => { if (screen?.preview) URL.revokeObjectURL(screen.preview); });
  }, [screens]);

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
  }

  async function recognize() {
    const selected = screens.filter((screen): screen is Screen => screen !== null);
    if (!selected.length || busy) return;
    setBusy(true);
    setProgress(0);
    setMessage('Chargement du moteur OCR gratuit…');
    setCombinedText('');
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker('eng', 1, {
        logger: event => {
          if (event.status === 'recognizing text') setProgress(Math.round(event.progress * 100));
          if (event.status === 'loading language traineddata') setMessage('Téléchargement du modèle de reconnaissance (une seule fois en cache)…');
        }
      });
      const results: string[] = [];
      for (let index = 0; index < selected.length; index += 1) {
        setMessage(`Lecture de la capture ${index + 1}/${selected.length}…`);
        const result = await worker.recognize(selected[index].file);
        results.push(`CAPTURE ${index + 1}\n${result.data.text.trim()}`);
        setScreens(current => current.map(screen => screen?.file === selected[index].file
          ? { ...screen, text: result.data.text.trim() }
          : screen));
      }
      setCombinedText(results.join('\n\n'));
      setMessage('Lecture terminée. Vérifie le texte reconnu : les valeurs ne sont pas encore enregistrées.');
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
        <p className="text-xs text-zinc-400">Deux captures · reconnaissance gratuite dans ton navigateur</p></div>
    </div>
    <p className="text-sm text-zinc-300">Colle une capture avec <b>Ctrl + V</b> ou sélectionne une image dans chaque emplacement. Les images restent dans ton navigateur ; seul le modèle OCR est téléchargé depuis Internet.</p>
    <div className="grid gap-3 md:grid-cols-2">
      {screens.map((screen, index) => <div key={index} className="rounded-lg border border-zinc-700 bg-zinc-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between"><span className="text-sm font-medium">Capture {index + 1}</span>
          {screen && <button type="button" onClick={() => removeScreen(index)} className="text-zinc-500 hover:text-red-400" aria-label={`Retirer la capture ${index + 1}`}><X className="h-4 w-4" /></button>}
        </div>
        {screen ? <img src={screen.preview} alt={`Capture de course ${index + 1}`} className="max-h-56 w-full rounded-md object-contain bg-black" />
          : <button type="button" onClick={() => inputRefs[index].current?.click()} className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-zinc-700 text-sm text-zinc-400 hover:border-sky-500 hover:text-white"><ImagePlus className="h-6 w-6" />Coller ou choisir une image</button>}
        <input ref={inputRefs[index]} type="file" accept="image/*" className="hidden" onChange={event => addFile(index, event.target.files?.[0])} />
        {screen?.text && <p className="text-xs text-emerald-300">Texte reconnu pour cette capture.</p>}
      </div>)}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={recognize} disabled={busy || !screens.some(Boolean)} className="rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50">{busy ? `Reconnaissance… ${progress}%` : 'Reconnaître les captures'}</button>
      {busy && <div className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-zinc-800"><div className="h-full bg-sky-400 transition-all" style={{ width: `${progress}%` }} /></div>}
    </div>
    {message && <p className="text-xs text-zinc-300" role="status">{message}</p>}
    {combinedText && <label className="block space-y-2 text-xs text-zinc-400">Texte brut reconnu — contrôle OCR
      <textarea readOnly value={combinedText} rows={10} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-200" />
    </label>}
  </section>;
}
