import type { Car, Run } from './supabase';

export type ShiftRecommendation = { gear:number; shiftRpm:number; afterShiftRpm:number; cutMs:number };
export type GearAnalysisRow = { gear:number; rb:number; rf:number; dt:number; rpmAfter:number|null; vmax:number };
export type RunComparison = { reference:Run; test:Run; timeDelta:number|null; vmaxDelta:number|null };
export type CarOptimization = {
  finalDrive:number; referenceFinalDrive:number; targetFinalDrive:number;
  rpmConstraintFinalDrive:number|null; arrivalRpm:number|null; predictedArrivalRpm:number|null;
  predictedVmax:number; rpmConflict:boolean;
  gears:number[]; rows:GearAnalysisRow[];
  launchRpm:number|null; launchFeedback:'spin'|'good'|'wheelie'|null;
  shifts:ShiftRecommendation[]; referenceTime:number; referenceRun:string;
  measuredVmax:number; targetVmax:number; comparison:RunComparison|null; notes:string[];
};
const round3=(v:number)=>Math.round(v*1000)/1000;
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const num=(v:unknown)=>typeof v==='number'?v:Number(v);
const snapshotOf=(r:Run)=>r.car_snapshot as Partial<Car>|undefined;
const sameBox=(a:Run,b:Run)=>{
  const x=snapshotOf(a),y=snapshotOf(b);
  return !!x&&!!y&&Number(x.final_drive)===Number(y.final_drive)&&
    JSON.stringify(x.ratios??[])===JSON.stringify(y.ratios??[])&&Number(x.gears_count)===Number(y.gears_count);
};

/**
 * Propose un RF en croisant deux contraintes mesurées :
 * 1) la Vmax cible ;
 * 2) le régime réellement observé à l'arrivée, qui doit rester dans la plage optimale.
 * Les rapports RB sont conservés : ce calcul isole volontairement l'effet du pont.
 */
export function optimizeCarSetup(car:Car,runs:Run[],targetVmax:number):CarOptimization {
  const carRuns=runs.filter(r=>r.car_id===car.id&&valid(num(r.final_time_s))&&r.car_snapshot);
  if(!carRuns.length)throw new Error('Il faut au moins un run réel enregistré avec son instantané de transmission.');
  const ordered=[...carRuns].sort((a,b)=>String(a.created_at??'').localeCompare(String(b.created_at??'')));
  const latest=ordered[ordered.length-1];
  const olderDifferentBox=ordered.slice(0,-1).filter(r=>!sameBox(latest,r));
  const snapshot=snapshotOf(latest)!;
  const count=num(snapshot.gears_count??car.gears_count);
  const ratios=(snapshot.ratios??car.ratios??[]).slice(0,count).map(num);
  const oldRf=num(snapshot.final_drive??car.final_drive);
  const measuredVmax=num(latest.vmax_kmh);
  const arrivalRpm=valid(num(latest.arrival_rpm))?num(latest.arrival_rpm):null;
  const min=num(car.optimal_min_rpm),max=num(car.optimal_max_rpm);
  if(!Number.isInteger(count)||count<2||count>9)throw new Error('Le nombre de rapports du run de référence est invalide.');
  if(ratios.length!==count||ratios.some(v=>!valid(v)))throw new Error('Le run de référence ne contient pas tous les rapports actifs.');
  if(ratios.some((v,i)=>i>0&&v>=ratios[i-1]))throw new Error('Les rapports du run de référence ne sont pas dans un ordre décroissant.');
  if(!valid(oldRf))throw new Error('Le rapport final du run de référence est manquant.');
  if(!valid(measuredVmax))throw new Error('La Vmax réelle du run de référence est manquante : impossible de calibrer le RF.');
  if(!valid(targetVmax))throw new Error('Renseigne une Vmax souhaitée dans l’onglet Démultiplication.');
  if(!valid(min)||!valid(max)||max<=min)throw new Error('Renseigne une plage de régime optimale valide dans la fiche voiture.');

  // Candidat demandé par la Vmax, calculé à rapports RB constants.
  const targetRf=oldRf*measuredVmax/targetVmax;
  // La plage de régime définit une plage de RF admissibles à la vitesse d'arrivée observée.
  // RF plus faible = régime plus faible ; RF plus élevé = régime plus élevé.
  let rpmMinRf:number|null=null, rpmMaxRf:number|null=null, proposedRf=targetRf;
  let rpmConflict=false;
  if(arrivalRpm){
    rpmMinRf=oldRf*min/arrivalRpm;
    rpmMaxRf=oldRf*max/arrivalRpm;
    proposedRf=Math.min(rpmMaxRf,Math.max(rpmMinRf,targetRf));
    rpmConflict=targetRf<rpmMinRf||targetRf>rpmMaxRf;
  }
  const rf=proposedRf;
  if(rf<1||rf>5)throw new Error(`La combinaison Vmax/régime demanderait un RF de ${rf.toFixed(3).replace('.',',')}, hors limites du jeu (1 à 5). Ajuste la Vmax cible ou vérifie la plage de régime.`);
  if(ratios.some(v=>v<0.4||v>5))throw new Error('Un rapport RB enregistré sort des limites du jeu (0,4 à 5).');

  // On garde exactement les RB du run : seul le RF est modifié pour isoler son effet.
  const gears=ratios.map(round3);
  const referenceLastDt=oldRf*ratios[count-1];
  const referenceSpeed=measuredVmax*referenceLastDt/25;
  const predictedVmax=measuredVmax*oldRf/rf;
  const predictedArrivalRpm=arrivalRpm?arrivalRpm*rf/oldRf:null;
  const rows:GearAnalysisRow[]=gears.map((rb,i)=>{
    const dt=rb*rf,previousDt=i===0?null:gears[i-1]*rf;
    return {gear:i+1,rb,rf,dt,rpmAfter:i===0||previousDt===null?null:round3(max*dt/previousDt),vmax:referenceSpeed*25/dt};
  });
  const shiftCut=Math.max(0,num(snapshot.shift_time_ms??car.shift_time_ms)||0);
  const shifts=rows.slice(0,-1).map((row,i)=>({
    gear:i+1,shiftRpm:max,afterShiftRpm:rows[i+1].rpmAfter??min,cutMs:shiftCut
  }));

  const prior=olderDifferentBox.length?[...olderDifferentBox].sort((a,b)=>num(a.final_time_s)-num(b.final_time_s))[0]??null:null;
  const comparison=prior?{
    reference:prior,test:latest,
    timeDelta:valid(num(latest.final_time_s))&&valid(num(prior.final_time_s))?num(latest.final_time_s)-num(prior.final_time_s):null,
    vmaxDelta:valid(num(latest.vmax_kmh))&&valid(num(prior.vmax_kmh))?num(latest.vmax_kmh)-num(prior.vmax_kmh):null
  }:null;

  const notes=[
    `Run de référence : ${latest.label||'dernier run'} — ${num(latest.final_time_s).toFixed(3).replace('.',',')} s, ${measuredVmax.toFixed(1).replace('.',',')} km/h et ${arrivalRpm?Math.round(arrivalRpm).toLocaleString('fr-FR')+' tr/min':'régime d’arrivée non renseigné'}.`,
    `Candidat Vmax : RF ${targetRf.toFixed(3).replace('.',',')} pour viser ${targetVmax.toFixed(1).replace('.',',')} km/h.`,
    arrivalRpm
      ? `Contrainte régime : RF admissible de ${(rpmMinRf as number).toFixed(3).replace('.',',')} à ${(rpmMaxRf as number).toFixed(3).replace('.',',')} pour rester entre ${Math.round(min)} et ${Math.round(max)} tr/min à l’arrivée.`
      : 'Aucun régime d’arrivée enregistré : seule la contrainte de Vmax peut être utilisée pour ce calcul.',
    rpmConflict
      ? `Conflit détecté : le RF demandé par la Vmax sortirait de la plage de régime. Le RF proposé (${rf.toFixed(3).replace('.',',')}) est ramené à la limite compatible avec le régime ; la Vmax cible ne pourra donc pas être garantie.`
      : 'Les deux objectifs sont compatibles : le RF proposé respecte la cible Vmax estimée et la plage de régime à l’arrivée.',
    `Régime d’arrivée estimé après correction : ${predictedArrivalRpm?Math.round(predictedArrivalRpm).toLocaleString('fr-FR')+' tr/min':'non calculable'}.`,
    'Les rapports RB sont conservés à l’identique : seul le RF change pour isoler son effet pendant le prochain essai.',
    'La Vmax reste une estimation proportionnelle calibrée sur le run réel ; la puissance disponible peut empêcher de l’atteindre.'
  ];
  return {
    finalDrive:rf,referenceFinalDrive:oldRf,targetFinalDrive:targetRf,
    rpmConstraintFinalDrive:arrivalRpm?round3(Math.max(rpmMinRf as number,Math.min(rpmMaxRf as number,targetRf))):null,
    arrivalRpm,predictedArrivalRpm,predictedVmax,rpmConflict,
    gears,rows,launchRpm:latest.launch_rpm==null?null:num(latest.launch_rpm),
    launchFeedback:latest.launch_feedback??null,shifts,
    referenceTime:num(latest.final_time_s),referenceRun:latest.label||'Dernier run',
    measuredVmax,targetVmax,comparison,notes
  };
}
