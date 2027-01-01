import { useState } from 'react';
import { ClipboardPaste, Table2 } from 'lucide-react';

export type OcrMetrics = {
  finalTime?: number; zeroTo100?: number; zeroTo160?: number; vmax?: number;
  sixtyFt?: number; quarterMile?: number; halfMile?: number; launchRpm?: number;
  shifts?: { time_s:number; speed_kmh:number; rpm:number }[];
};
type Props = { gearsCount:number; onExtract:(values:OcrMetrics)=>void };
const field = "w-full min-h-40 rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:outline-none focus:ring-2 focus:ring-sky-500";
const num = (s:string) => { const m=s.replace(/,/g,'.').match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : undefined; };
function rowsOf(input:string):string[][] {
  // Certains presse-papiers renvoient les séparateurs sous forme littérale (« \\n », « \\t »).
  const text=input.replace(/\\r?\\n/g,'\n').replace(/\\t/g,'\t').replace(/\r/g,'');
  return text.trim().split(/\n/).map(line => {
    if(line.includes('|')) return line.replace(/^\s*\|/,'').replace(/\|\s*$/,'').split('|').map(x=>x.trim());
    return line.split('\t').map(x=>x.trim());
  }).filter(row=>row.some(Boolean) && !row.every(x=>/^:?-{2,}:?$/.test(x)));
}
const cleanLabel = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
function parsePerformance(text:string):Partial<OcrMetrics> {
  const rows=rowsOf(text), out:Partial<OcrMetrics>={};
  // Format tabulaire classique : une ligne par mesure, résultat dans la 2e colonne.
  for(const row of rows) {
    const label=cleanLabel(row[0]??'');
    const valueCell=row.slice(1).find(cell=>/\d/.test(cell) && !/^--/.test(cell.trim()));
    const value=num(valueCell??'');
    if(value===undefined) continue;
    if(label.includes('temps final')) out.finalTime=value;
    else if(label.includes('0-100')||label.includes('0–100')) out.zeroTo100=value;
    else if(label.includes('0-160')||label.includes('0–160')) out.zeroTo160=value;
    else if(label.includes('vitesse')||label.includes('vmax')) out.vmax=value;
    else if(label.includes('60 ft')||label.includes('60 f1')) out.sixtyFt=value;
    else if(label.includes('1/4')||label.includes('14mil')) out.quarterMile=value;
    else if(label.includes('1/2')) out.halfMile=value;
  }
  if(out.finalTime!==undefined && out.vmax!==undefined) return out;

  // Format « Copier en tant que texte » : d'abord tous les libellés,
  // puis l'en-tête VOTRE RESULTAT, puis les valeurs de cette colonne.
  const normalized=text.replace(/\\r/g,'').replace(/\\\\r?\\\\n/g,'\\n').replace(/\\\\t/g,'\\t');
  const lines=normalized.split(/\\n/).map(line=>line.trim()).filter(Boolean);
  const headerIndex=lines.findIndex(line=>cleanLabel(line).includes('votre resultat'));
  if(headerIndex<0) return out;
  let resultColumn=lines.slice(headerIndex+1);
  const referenceStart=resultColumn.findIndex(line=>/^--\\s*\\/\\s*--$/.test(line));
  if(referenceStart>=0) resultColumn=resultColumn.slice(0,referenceStart);
  const numbers=resultColumn.map(line=> {
    const match=line.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:s|km\s*\/\s*h)?\s*$/i);
    return match ? Number(match[1].replace(',','.')) : undefined;
  }).filter((value):value is number=>value!==undefined).slice(0,8);

  if(numbers.length>=7) {
    // Le temps de réaction peut être vide : dans ce cas, seules 7 valeurs sont copiées.
    const offset=numbers.length>=8 ? 0 : -1;
    out.finalTime=numbers[0];
    out.zeroTo100=numbers[2+offset];
    out.zeroTo160=numbers[3+offset];
    out.vmax=numbers[4+offset];
    out.sixtyFt=numbers[5+offset];
    out.quarterMile=numbers[6+offset];
    out.halfMile=numbers[7+offset];
  }
  return out;
}
function parseStats(text:string,gearsCount:number):Partial<OcrMetrics> {
  const rows=rowsOf(text);
  const values=(pattern:RegExp)=>rows.flatMap(row=>row.flatMap(cell=>[...cell.matchAll(pattern)].map(m=>Number(m[1].replace(',','.')))));
  const times=values(/(\d+(?:[.,]\d+)?)\s*s\b/gi);
  const speeds=values(/(\d+(?:[.,]\d+)?)\s*km\s*\/\s*h/gi);
  const rpms=values(/(\d+(?:[.,]\d+)?)\s*rpm\b/gi);
  const count=Math.max(0,Math.min(8,gearsCount-1));
  const shifts=Array.from({length:Math.min(count,times.length,speeds.length,Math.max(0,rpms.length-1))},(_,i)=>({time_s:times[i],speed_kmh:speeds[i],rpm:rpms[i+1]}));
  return {launchRpm:rpms[0],shifts};
}
export default function OcrImport({gearsCount,onExtract}:Props) {
  const [performance,setPerformance]=useState('');
  const [stats,setStats]=useState('');
  const [message,setMessage]=useState('');
  function handleTablePaste(event:React.ClipboardEvent<HTMLTextAreaElement>, setter:(value:string)=>void) {
    const plain=event.clipboardData.getData('text/plain');
    const html=event.clipboardData.getData('text/html');
    if(plain.trim()) {
      event.preventDefault();
      setter(plain);
      setMessage('Tableau collé. Tu peux maintenant coller le second tableau.');
      return;
    }
    if(html.trim()) {
      event.preventDefault();
      const doc=new DOMParser().parseFromString(html,'text/html');
      const table=doc.querySelector('table');
      if(table) {
        const text=Array.from(table.querySelectorAll('tr')).map(row =>
          Array.from(row.querySelectorAll('th,td')).map(cell =>
            (cell.textContent??'').replace(/\s+/g,' ').trim()
          ).join('\t')
        ).join('\n');
        setter(text);
        setMessage('Tableau HTML collé et converti. Tu peux maintenant coller le second tableau.');
      } else {
        setter(doc.body.innerText || doc.body.textContent || '');
        setMessage('Texte collé depuis le presse-papiers.');
      }
      return;
    }
    setMessage('Le presse-papiers ne contient pas de texte ni de tableau exploitable.');
  }
  function apply() {
    if(!performance.trim() || !stats.trim()) { setMessage('Colle les deux tableaux avant de préremplir le run.'); return; }
    const result={...parsePerformance(performance),...parseStats(stats,gearsCount)};
    if(!result.finalTime || !result.vmax) { setMessage('Je n’ai pas reconnu le temps final ou la vitesse maximale dans TABLE. Vérifie que les lignes « Temps final » et « Vitesse max » sont bien présentes.'); return; }
    if(!result.launchRpm || !result.shifts?.length) { setMessage('Le tableau STATS VITESSES n’a pas permis de lire le lancement et les passages. Vérifie le collage.'); return; }
    onExtract(result);
    setMessage('Champs préremplis. Complète le régime à l’arrivée et le comportement au départ, puis vérifie avant Enregistrer le run.');
  }
  return <section className="rounded-xl border border-sky-900/60 bg-zinc-900 p-5 space-y-4">
    <div className="flex items-center gap-3"><div className="rounded-lg bg-sky-500/15 p-2 text-sky-300"><ClipboardPaste className="h-5 w-5"/></div><div><h2 className="font-semibold text-lg">Coller les tableaux</h2><p className="text-xs text-zinc-400">Copie les tableaux depuis Capture d’écran Windows, puis colle-les ici avec Ctrl + V.</p></div></div>
    <label className="block space-y-2 text-sm text-zinc-300"><span className="flex items-center gap-2"><Table2 className="h-4 w-4 text-sky-300"/>TABLE — TEMPS / performances</span><textarea value={performance} onChange={e=>setPerformance(e.target.value)} onPaste={e=>handleTablePaste(e,setPerformance)} placeholder="Colle ici le tableau TEMPS (VOTRE RESULTAT)…" className={field}/></label>
    <label className="block space-y-2 text-sm text-zinc-300"><span className="flex items-center gap-2"><Table2 className="h-4 w-4 text-sky-300"/>TABLE -1 — STATS VITESSES / passages</span><textarea value={stats} onChange={e=>setStats(e.target.value)} onPaste={e=>handleTablePaste(e,setStats)} placeholder="Colle ici le tableau STATS VITESSES…" className={field}/></label>
    <button type="button" onClick={apply} className="rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400">Préremplir les champs du run</button>
    {message&&<p role="status" className="text-xs text-zinc-300">{message}</p>}
  </section>;
}
