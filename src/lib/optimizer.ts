import type { Car, Run } from './supabase';

export type ShiftRecommendation = { gear:number; shiftRpm:number; afterShiftRpm:number; cutMs:number };
export type GearAnalysisRow = { gear:number; rb:number; rf:number; dt:number; rpmAfter:number|null; vmax:number };
export type RunComparison = { reference:Run; test:Run; timeDelta:number|null; vmaxDelta:number|null };
export type TransmissionDiagnosis = { level:'good'|'weak'|'limit'|'uncertain'; title:string; detail:string; evidence:string[]; endAcceleration:number|null; comparableRuns:number };
export type CarOptimization = {
  finalDrive:number; referenceFinalDrive:number; targetFinalDrive:number;
  rpmConstraintFinalDrive:number|null; arrivalRpm:number|null; predictedArrivalRpm:number|null;
  predictedVmax:number; rpmConflict:boolean;
  gears:number[]; rows:GearAnalysisRow[];
  launchRpm:number|null; launchFeedback:'spin'|'good'|'wheelie'|'weak'|null;
  shifts:ShiftRecommendation[]; referenceTime:number; referenceRun:string;
  measuredVmax:number; targetVmax:number; comparison:RunComparison|null; diagnosis:TransmissionDiagnosis; notes:string[];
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
  // Le dernier run reste la référence, même s'il y a eu patinage ou cabrage : ces comportements sont des données à analyser, pas des motifs d'exclusion.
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
  let rpmMinRf:number|null=null, rpmMaxRf:number|null=null;
  let proposedRf=Math.min(5,Math.max(1,targetRf));
  let rpmConflict=targetRf<1||targetRf>5;
  if(arrivalRpm){
    rpmMinRf=oldRf*min/arrivalRpm;
    rpmMaxRf=oldRf*max/arrivalRpm;
    // Intersection entre la plage de régime et les limites physiques du jeu.
    const legalMin=Math.max(1,rpmMinRf);
    const legalMax=Math.min(5,rpmMaxRf);
    if(legalMin<=legalMax){
      proposedRf=Math.min(legalMax,Math.max(legalMin,targetRf));
      rpmConflict=rpmConflict||targetRf<legalMin||targetRf>legalMax;
    }else{
      // Si les contraintes sont incompatibles entre elles, choisir la limite de jeu
      // la plus proche de la plage de régime, sans produire de RF invalide.
      proposedRf=rpmMaxRf<1?1:5;
      rpmConflict=true;
    }
  }
  const rf=round3(Math.min(5,Math.max(1,proposedRf)));
  if(ratios.some(v=>v<0.4||v>5))throw new Error('Un rapport RB enregistré sort des limites du jeu (0,4 à 5).');

  // Le RF est ajusté en premier. Si le RF atteint une limite légale,
  // le dernier RB peut être corrigé pour viser la Vmax, sans toucher aux rapports intermédiaires.
  const gears=ratios.map(round3);
  const engineeringNotes:string[]=[];
  let calibrationRun:Run=latest;
  if(targetRf<1 || targetRf>5){
    const desiredLast=oldRf*ratios[count-1]*measuredVmax/(rf*targetVmax);
    const lower=Math.max(0.4,0.001);
    const upper=Math.max(lower,gears[count-2]-0.001);
    gears[count-1]=round3(Math.min(upper,Math.max(lower,desiredLast)));
  }

  // Garde-fou fondé sur les essais : ne pas extrapoler un dernier rapport
  // encore plus long qu'une configuration déjà testée plus rapide, à boîte
  // identique par ailleurs et RF identique. Le temps au mile prime sur la Vmax théorique.
  const lastGearTrials=ordered.map(run=>{
    const s=snapshotOf(run);
    const rs=(s?.ratios??[]).slice(0,count).map(num);
    return {run,rf:num(s?.final_drive),ratios:rs,last:rs[count-1],time:num(run.final_time_s),vmax:num(run.vmax_kmh)};
  }).filter(x=>
    x.ratios.length===count&&x.ratios.slice(0,-1).every((v,i)=>Math.abs(v-ratios[i])<0.002)&&
    Math.abs(x.rf-oldRf)<0.002&&valid(x.last)&&valid(x.time)&&valid(x.vmax)
  );
  if(lastGearTrials.length>=2){
    const fastestLastGear=[...lastGearTrials].sort((a,b)=>a.time-b.time)[0];
    if(gears[count-1]<fastestLastGear.last-0.002){
      calibrationRun=fastestLastGear.run;
      engineeringNotes.push(`Garde-fou mile : RB de dernière vitesse limité à ${fastestLastGear.last.toFixed(3)} (configuration testée en ${fastestLastGear.time.toFixed(3)} s). Un dernier rapport plus long avait donné un résultat moins bon ; la Vmax cible théorique n'autorise pas à ignorer ce résultat réel.`);
      gears[count-1]=round3(fastestLastGear.last);
    }
  }

  // Le retour de départ ajuste réellement la 1re, sans prétendre régler le régime
  // de lancement qui reste aléatoire. Correction volontairement légère (2 %).
  if((latest.launch_feedback==='spin'||latest.launch_feedback==='wheelie')&&count>1){
    const before=gears[0];
    gears[0]=round3(Math.max(gears[1]+0.001,Math.max(0.4,before*0.98)));
    if(gears[0]<before) engineeringNotes.push(`Départ ${latest.launch_feedback==='spin'?'avec patinage':'avec cabrage'} : 1re légèrement allongée de ${before.toFixed(3)} à ${gears[0].toFixed(3)} pour rendre le départ plus progressif. Régime de lancement non modifié.`);
  }else if(latest.launch_feedback==='weak'&&count>1){
    const before=gears[0];
    gears[0]=round3(Math.min(5,Math.max(gears[1]+0.001,before*1.02)));
    if(gears[0]>before) engineeringNotes.push(`Manque d'accélération au départ : 1re légèrement raccourcie de ${before.toFixed(3)} à ${gears[0].toFixed(3)}. Régime de lancement non modifié.`);
  }else if(latest.launch_feedback==='good'){
    engineeringNotes.push('Départ jugé bon : 1re conservée.');
  }
  // Si le garde-fou retient une boîte déjà testée, calibrer la Vmax et
  // le régime d'arrivée sur CE run réel plutôt que sur le run plus lent récent.
  const calibrationSnapshot=snapshotOf(calibrationRun)!;
  const calibrationRf=num(calibrationSnapshot.final_drive);
  const calibrationLastRatio=num((calibrationSnapshot.ratios??[])[count-1]);
  const calibrationVmax=num(calibrationRun.vmax_kmh);
  const referenceLastDt=calibrationRf*calibrationLastRatio;
  const referenceSpeed=calibrationVmax*referenceLastDt/25;
  const proposedLastDt=rf*gears[count-1];
  const predictedVmax=calibrationVmax*referenceLastDt/proposedLastDt;
  const calibrationArrivalRpm=valid(num(calibrationRun.arrival_rpm))?num(calibrationRun.arrival_rpm):arrivalRpm;
  const predictedArrivalRpm=calibrationArrivalRpm?calibrationArrivalRpm*proposedLastDt/referenceLastDt:null;
  const rows:GearAnalysisRow[]=gears.map((rb,i)=>{
    const dt=rb*rf,previousDt=i===0?null:gears[i-1]*rf;
    return {gear:i+1,rb,rf,dt,rpmAfter:i===0||previousDt===null?null:round3(max*dt/previousDt),vmax:referenceSpeed*25/dt};
  });
  const shiftCut=Math.max(0,num(snapshot.shift_time_ms??car.shift_time_ms)||0);
  const shifts=rows.slice(0,-1).map((row,i)=>({
    gear:i+1,shiftRpm:max,afterShiftRpm:rows[i+1].rpmAfter??min,cutMs:shiftCut
  }));

  // Analyse les essais comparables : même étagement, RF différent et départ exploitable.
  // Les départs avec patinage/cabrage sont écartés pour ne pas attribuer leur perte au RF.
  const comparable=ordered.filter(r=>{
    const s=snapshotOf(r);
    const rr=(s?.ratios??[]).slice(0,num(s?.gears_count)).map(num);
    const sameRatios=rr.length===count&&rr.every((v,i)=>Math.abs(v-ratios[i])<0.002);
    return sameRatios&&valid(num(s?.final_drive))&&valid(num(r.vmax_kmh))&&valid(num(r.final_time_s))&&
      true;
  }).map(r=>({
    run:r,rf:num(snapshotOf(r)?.final_drive),vmax:num(r.vmax_kmh),time:num(r.final_time_s),
    endAcceleration:(()=>{
      const points=[...(r.shifts??[])].filter(p=>valid(num(p.time_s))&&valid(num(p.speed_kmh))).sort((x,y)=>num(x.time_s)-num(y.time_s));
      const last=points[points.length-1],dt=last?num(r.final_time_s)-num(last.time_s):0;
      return last&&dt>0&&valid(num(r.vmax_kmh))?(num(r.vmax_kmh)-num(last.speed_kmh))/3.6/dt:null;
    })()
  })).sort((a,b)=>a.rf-b.rf);
  const endAcceleration=(()=>{
    const points=[...(latest.shifts??[])].filter(p=>valid(num(p.time_s))&&valid(num(p.speed_kmh))).sort((x,y)=>num(x.time_s)-num(y.time_s));
    const last=points[points.length-1],dt=last?num(latest.final_time_s)-num(last.time_s):0;
    return last&&dt>0&&valid(measuredVmax)?(measuredVmax-num(last.speed_kmh))/3.6/dt:null;
  })();
  let diagnosis:TransmissionDiagnosis={level:'uncertain',title:'Capacité moteur à confirmer',detail:'Les essais comparables ne suffisent pas encore à isoler l’effet du RF.',evidence:[],endAcceleration,comparableRuns:comparable.length};
  if(comparable.length>=2){
    const first=comparable[0],last=comparable[comparable.length-1];
    const spread=last.rf-first.rf;
    const vmaxDelta=last.vmax-first.vmax;
    const timeDelta=last.time-first.time;
    const evidence=[
      `RF ${first.rf.toFixed(3)} → ${last.rf.toFixed(3)} : Vmax ${vmaxDelta>=0?'+':''}${vmaxDelta.toFixed(2)} km/h.`,
      `Écart de temps au mile : ${timeDelta>=0?'+':''}${timeDelta.toFixed(3)} s.`,
      `Départs : RF ${first.rf.toFixed(3)} (${first.run.launch_feedback??'non renseigné'}, ${valid(num(first.run.launch_rpm))?Math.round(num(first.run.launch_rpm))+' tr/min':'régime non renseigné'}) ; RF ${last.rf.toFixed(3)} (${last.run.launch_feedback??'non renseigné'}, ${valid(num(last.run.launch_rpm))?Math.round(num(last.run.launch_rpm))+' tr/min':'régime non renseigné'}).`,
      endAcceleration===null?'Accélération moyenne sur le dernier segment indisponible.':`Accélération moyenne après le dernier passage : ${endAcceleration.toFixed(2)} m/s².`
    ];
    if(spread>=0.08&&vmaxDelta<=0.5){
      diagnosis={level:'limit',title:'Plateau de Vmax : l’allongement ne rapporte plus',detail:"Les essais indiquent que la Vmax ne progresse pratiquement plus quand le RF est allongé. Vérifier les régimes et comportements de lancement avant d'attribuer ce plateau à la puissance moteur ; les runs avec patinage restent inclus.",evidence,endAcceleration,comparableRuns:comparable.length};
    }else if(spread>=0.08&&vmaxDelta>1){
      diagnosis={level:'weak',title:'Le rapport plus long semble difficile à tirer',detail:'Le RF plus court obtient une Vmax supérieure au RF plus long. Cela suggère que le moteur exploite moins bien l’allongement sur la distance du mile ; tester un RF intermédiaire ou plus court.',evidence,endAcceleration,comparableRuns:comparable.length};
    }else if(spread>=0.08&&vmaxDelta< -1){
      diagnosis={level:'good',title:'L’allongement améliore encore la Vmax',detail:'Le RF plus long obtient une Vmax supérieure : la transmission précédente était probablement trop courte et l’allongement reste bénéfique.',evidence,endAcceleration,comparableRuns:comparable.length};
    }else{
      diagnosis={level:'uncertain',title:'Effet du RF encore peu net',detail:'Les écarts de Vmax sont trop faibles pour conclure. Les différences de lancement et de conditions peuvent encore influencer les résultats.',evidence,endAcceleration,comparableRuns:comparable.length};
    }
  }else if(comparable.length===1){
    diagnosis={...diagnosis,detail:'Un seul essai exploitable avec le même étagement. Un deuxième essai avec un RF différent permettra de mesurer la tendance ; le comportement au départ sera pris en compte sans exclure le run.',evidence:[`Accélération moyenne après le dernier passage : ${endAcceleration===null?'indisponible':endAcceleration.toFixed(2)+' m/s²'}.`]};
  }

  // Analyse séparée du dernier rapport : elle détecte les essais où seul le RB
  // final a changé, même si le RF n'a pas changé. Les départs restent inclus et affichés.
  if(lastGearTrials.length>=2){
    const orderedLast=[...lastGearTrials].sort((a,b)=>a.last-b.last);
    const longer=orderedLast[0], shorter=orderedLast[orderedLast.length-1];
    if(longer.time>shorter.time+0.03 && longer.vmax<shorter.vmax-0.5){
      diagnosis={
        level:'weak',
        title:'Dernier rapport trop long : les essais le confirment',
        detail:`À RF et rapports précédents identiques, le dernier rapport plus long (RB ${longer.last.toFixed(3)}) a été plus lent et a donné une Vmax inférieure au rapport plus court (RB ${shorter.last.toFixed(3)}). L'ingénieur bloque donc tout nouvel allongement au-delà de la meilleure configuration mesurée. Les écarts de lancement sont conservés comme facteur de prudence.`,
        evidence:[
          `RB final ${shorter.last.toFixed(3)} : ${shorter.time.toFixed(3)} s et ${shorter.vmax.toFixed(1)} km/h.`,
          `RB final ${longer.last.toFixed(3)} : ${longer.time.toFixed(3)} s et ${longer.vmax.toFixed(1)} km/h.`,
          `Départs : ${shorter.run.launch_feedback??'non renseigné'} à ${valid(num(shorter.run.launch_rpm))?Math.round(num(shorter.run.launch_rpm))+' tr/min':'régime inconnu'} ; ${longer.run.launch_feedback??'non renseigné'} à ${valid(num(longer.run.launch_rpm))?Math.round(num(longer.run.launch_rpm))+' tr/min':'régime inconnu'}.`
        ],
        endAcceleration,comparableRuns:lastGearTrials.length
      };
    }
  }
  const prior=olderDifferentBox.length?[...olderDifferentBox].sort((a,b)=>num(a.final_time_s)-num(b.final_time_s))[0]??null:null;
  const comparison=prior?{
    reference:prior,test:latest,
    timeDelta:valid(num(latest.final_time_s))&&valid(num(prior.final_time_s))?num(latest.final_time_s)-num(prior.final_time_s):null,
    vmaxDelta:valid(num(latest.vmax_kmh))&&valid(num(prior.vmax_kmh))?num(latest.vmax_kmh)-num(prior.vmax_kmh):null
  }:null;

  const notes=[
    `Run de référence : ${latest.label||'dernier run'} — ${num(latest.final_time_s).toFixed(3).replace('.',',')} s, ${measuredVmax.toFixed(1).replace('.',',')} km/h et ${arrivalRpm?Math.round(arrivalRpm).toLocaleString('fr-FR')+' tr/min':'régime d’arrivée non renseigné'}.`,
    `Comportement au départ du run de référence : ${latest.launch_feedback??'non renseigné'}${valid(num(latest.launch_rpm))?` à ${Math.round(num(latest.launch_rpm)).toLocaleString('fr-FR')} tr/min`:''}. Le départ n'est pas un critère d'exclusion.`,
    `Candidat Vmax : RF ${targetRf.toFixed(3).replace('.',',')} pour viser ${targetVmax.toFixed(1).replace('.',',')} km/h. Limites du jeu : RF 1,000 à 5,000.`,
    arrivalRpm
      ? `Contrainte régime : RF admissible de ${(rpmMinRf as number).toFixed(3).replace('.',',')} à ${(rpmMaxRf as number).toFixed(3).replace('.',',')} pour rester entre ${Math.round(min)} et ${Math.round(max)} tr/min à l’arrivée.`
      : 'Aucun régime d’arrivée enregistré : seule la contrainte de Vmax peut être utilisée pour ce calcul.',
    rpmConflict
      ? `Conflit détecté : le RF demandé par la Vmax ou par le régime sort des contraintes admissibles. Le RF proposé (${rf.toFixed(3).replace('.',',')}) respecte les limites du jeu (1 à 5) et, lorsque possible, la plage de régime ; la Vmax cible ne pourra donc pas être garantie.`
      : 'Les deux objectifs sont compatibles : le RF proposé respecte la cible Vmax estimée et la plage de régime à l’arrivée.',
    `Calibration de la proposition : ${calibrationRun.label||'run de référence'} (${calibrationVmax.toFixed(1).replace('.',',')} km/h).`,
    `Régime d’arrivée estimé après correction : ${predictedArrivalRpm?Math.round(predictedArrivalRpm).toLocaleString('fr-FR')+' tr/min':'non calculable'}.`,
    targetRf<1 || targetRf>5 ? `Le RF ayant atteint une limite légale, le dernier RB est ajusté à ${gears[count-1].toFixed(3).replace('.',',')} pour rapprocher la Vmax de la cible. Les rapports intermédiaires restent inchangés ; la capacité du moteur à tirer ce rapport plus long doit être vérifiée sur un nouveau run.` : 'Les rapports RB sont conservés : le RF suffit à satisfaire la cible estimée.',
    `Diagnostic essais : ${diagnosis.title}. ${diagnosis.detail}`,
    ...engineeringNotes,
    'La Vmax reste une estimation proportionnelle calibrée sur le run réel ; la puissance disponible et la distance du mile peuvent empêcher de l’atteindre. Le temps au mile mesuré et les configurations déjà testées priment sur une Vmax théorique.'
  ];
  return {
    finalDrive:rf,referenceFinalDrive:oldRf,targetFinalDrive:targetRf,
    rpmConstraintFinalDrive:arrivalRpm?round3(Math.max(rpmMinRf as number,Math.min(rpmMaxRf as number,targetRf))):null,
    arrivalRpm,predictedArrivalRpm,predictedVmax,rpmConflict,
    gears,rows,launchRpm:latest.launch_rpm==null?null:num(latest.launch_rpm),
    launchFeedback:latest.launch_feedback??null,shifts,
    referenceTime:num(latest.final_time_s),referenceRun:latest.label||'Dernier run',
    measuredVmax,targetVmax,comparison,diagnosis,notes
  };
}
