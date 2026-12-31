import type { Car } from './supabase';

export type SimulatedShift = { fromGear:number; toGear:number; distanceM:number; timeS:number; speedKmh:number; rpmBefore:number; rpmAfter:number; cutMs:number };
export type MileSimulation = { theoreticalTimeS:number; distanceM:number; speedKmh:number; arrivalRpm:number; arrivalGear:number; shifts:SimulatedShift[]; notes:string[]; complete:boolean };
export type AccelerationCalibration = { coefficient:number; intervals:number; measuredMean:number; theoreticalMean:number };

type Point={rpm:number; value:number};
const MILE_M=1609.344;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
function interpolate(points:Point[], rpm:number):number|null {
  const p=points.filter(x=>finite(x.rpm)&&finite(x.value)).sort((a,b)=>a.rpm-b.rpm);
  if(p.length<2||rpm<p[0].rpm||rpm>p[p.length-1].rpm)return null;
  for(let i=1;i<p.length;i++) if(rpm<=p[i].rpm){
    const a=p[i-1],b=p[i],f=(rpm-a.rpm)/(b.rpm-a.rpm);
    return a.value+(b.value-a.value)*f;
  }
  return p[p.length-1].value;
}
function validate(car:Car) {
  const n=Number(car.gears_count), gears=(car.ratios??[]).slice(0,n).map(Number);
  const torque=(car.torque_curve??[]).map(p=>({rpm:Number(p.rpm),value:Number(p.nm)}));
  const power=(car.power_curve??[]).map(p=>({rpm:Number(p.rpm),value:Number(p.kw)}));
  const mass=Number(car.mass_kg),grip=Number(car.grip_rating),rf=Number(car.final_drive),diameter=Number(car.wheel_diameter_in);
  const errors:string[]=[];
  if(!Number.isInteger(n)||n<1||n>9)errors.push('Nombre de rapports invalide.');
  if(gears.length!==n||gears.some(x=>!finite(x)||x<=0))errors.push('Renseigne tous les rapports actifs.');
  if(!finite(rf)||rf<=0)errors.push('Rapport final manquant ou invalide.');
  if(!finite(diameter)||diameter<=0)errors.push('Diamètre de roue manquant ou invalide.');
  if(!finite(mass)||mass<=0)errors.push('Masse du véhicule manquante : renseigne-la dans Voitures.');
  if(!finite(grip)||grip<=0)errors.push('Adhérence manquante : renseigne-la dans Voitures.');
  if(torque.length<2)errors.push('Il faut au moins deux points sur la courbe de couple.');
  if(power.length<2)errors.push('Il faut au moins deux points sur la courbe de puissance.');
  const ecu=Number(car.max_ecu_rpm);
  if(!finite(ecu)||ecu<=0)errors.push('Régime maximal ECU manquant.');
  if(errors.length)throw new Error(errors.join(' '));
  return {n,gears,torque,power,mass,grip,rf,diameter,ecu};
}
function rpmAtSpeed(speedMs:number, totalRatio:number, circumference:number) {
  return speedMs/circumference*60*totalRatio;
}
function forceAt(rpm:number, gear:number, speedMs:number, data:ReturnType<typeof validate>, radius:number):number|null {
  const t=interpolate(data.torque,rpm), p=interpolate(data.power,rpm);
  if(t===null||p===null||t<0||p<0)return null;
  const torqueForce=t*data.rf*gear/radius;
  if(speedMs<0.25)return torqueForce;
  const powerForce=p*1000/speedMs;
  return Math.min(torqueForce,powerForce);
}
function findShiftRpm(index:number,data:ReturnType<typeof validate>,radius:number):number {
  const current=data.gears[index],next=data.gears[index+1];
  const min=Math.max(...[Math.min(...data.torque.map(p=>p.rpm)),Math.min(...data.power.map(p=>p.rpm))]);
  const max=Math.min(data.ecu,Math.max(...data.torque.map(p=>p.rpm)),Math.max(...data.power.map(p=>p.rpm)));
  let previousDiff:number|null=null;
  for(let rpm=Math.ceil(min/10)*10;rpm<=max-10;rpm+=10){
    const after=rpm*next/current;
    const t1=interpolate(data.torque,rpm),t2=interpolate(data.torque,after);
    if(t1===null||t2===null)continue;
    const beforeForce=t1*data.rf*current/radius;
    const afterForce=t2*data.rf*next/radius;
    const diff=afterForce-beforeForce;
    if(previousDiff!==null&&previousDiff<0&&diff>=0)return rpm;
    previousDiff=diff;
  }
  return Math.max(min, max-50);
}

/**
 * Calibrates the model against measured intervals between consecutive gear changes.
 * The launch-to-first-shift interval is intentionally excluded because launch grip,
 * wheelspin and wheelies are not represented by the current model.
 */
export function deriveAccelerationCoefficient(car:Car, run: { shifts?: Array<{gear:number;time_s:number;speed_kmh:number;rpm?:number}> }):AccelerationCalibration {
  const d=validate(car);
  const shifts=[...(run.shifts??[])].filter(s=>
    finite(Number(s.gear))&&finite(Number(s.time_s))&&finite(Number(s.speed_kmh))&&
    finite(Number(s.rpm))&&Number(s.rpm)>0
  ).sort((a,b)=>Number(a.time_s)-Number(b.time_s));
  if(shifts.length<2)throw new Error('Il faut au moins deux passages avec temps, vitesse et régime moteur réels pour comparer les accélérations. La première portion du départ est volontairement exclue.');
  const circumference=Math.PI*(d.diameter/39.37007874),radius=circumference/(2*Math.PI);
  const cutS=Math.max(0,Number(car.shift_time_ms)||0)/1000;
  let theoreticalTimeTotal=0,realTimeTotal=0,deltaSpeedTotal=0,count=0;
  for(let i=1;i<shifts.length;i++){
    const previous=shifts[i-1],current=shifts[i];
    const elapsed=Number(current.time_s)-Number(previous.time_s)-cutS;
    const startSpeed=Number(previous.speed_kmh)/3.6;
    const endSpeed=Number(current.speed_kmh)/3.6;
    const deltaSpeed=endSpeed-startSpeed;
    // "gear" is the gear being left (1 for 1→2). The interval after
    // this shift is therefore driven by ratios[gear], the next gear.
    const fromGear=Number(previous.gear);
    const gearIndex=fromGear;
    if(elapsed<=0.05||deltaSpeed<=0||!Number.isInteger(fromGear)||fromGear<1||fromGear>=d.n)continue;
    if(Number(current.gear)!==fromGear+1)continue;
    const ratioBefore=d.gears[fromGear-1],ratioAfter=d.gears[gearIndex];
    // Use the RPM actually recorded at both ends of the interval. This avoids
    // deriving RPM from wheel_diameter_in, which may be only the rim size.
    const startRpm=Number(previous.rpm)*ratioAfter/ratioBefore;
    const endRpm=Number(current.rpm);
    if(!finite(startRpm)||!finite(endRpm)||startRpm<=0||endRpm<=startRpm)continue;
    const slices=40,deltaPerSlice=deltaSpeed/slices;
    let intervalTheoreticalTime=0,validInterval=true;
    for(let j=0;j<slices;j++){
      const fraction=(j+0.5)/slices;
      const speed=startSpeed+fraction*deltaSpeed;
      const rpm=startRpm+fraction*(endRpm-startRpm);
      const force=forceAt(rpm,ratioAfter,speed,d,radius);
      if(force===null){validInterval=false;break;}
      const acceleration=force/d.mass;
      if(!finite(acceleration)||acceleration<=0){validInterval=false;break;}
      intervalTheoreticalTime+=deltaPerSlice/acceleration;
    }
    if(!validInterval||!finite(intervalTheoreticalTime)||intervalTheoreticalTime<=0)continue;
    theoreticalTimeTotal+=intervalTheoreticalTime;
    realTimeTotal+=elapsed;
    deltaSpeedTotal+=deltaSpeed;
    count++;
  }
  if(count===0||theoreticalTimeTotal<=0||realTimeTotal<=0)throw new Error('Aucun intervalle exploitable : vérifie que les passages sont consécutifs, que les régimes réels sont renseignés et que les deux courbes couvrent les régimes mesurés après chaque changement.');
  // With acceleration multiplied by C, theoretical time over the same
  // speed intervals becomes T_theoretical / C. Match it to real time.
  const coefficient=theoreticalTimeTotal/realTimeTotal;
  if(!finite(coefficient)||coefficient<=0)throw new Error('Le coefficient d’accélération calculé est invalide.');
  const measuredMean=deltaSpeedTotal/realTimeTotal;
  const theoreticalMean=deltaSpeedTotal/theoreticalTimeTotal;
  return {coefficient,intervals:count,measuredMean,theoreticalMean};
}
export function simulateMile(car:Car, launchRpmInput?:number|null, accelerationCoefficient=1, effectiveWheelDiameterIn?:number):MileSimulation {
  const d=validate(car);
  if(finite(effectiveWheelDiameterIn)&&effectiveWheelDiameterIn>0)d.diameter=effectiveWheelDiameterIn;
  if(!finite(accelerationCoefficient)||accelerationCoefficient<=0)throw new Error('Coefficient d’accélération invalide.');
  const circumference=Math.PI*(d.diameter/39.37007874),radius=circumference/(2*Math.PI);
  const launchRpm=finite(Number(launchRpmInput))&&Number(launchRpmInput)>0?Number(launchRpmInput):Math.min(d.ecu*0.65,Math.max(...d.torque.map(p=>p.rpm)));
  const cutMs=Math.max(0,Number(car.shift_time_ms)||0);
  const shiftLimits=d.gears.map((_,i)=>i<d.n-1?findShiftRpm(i,d,radius):d.ecu);
  const notes=[
    'Modèle longitudinal théorique : force moteur calculée avec le couple, limitée aussi par la puissance disponible.',
    'La masse et le diamètre des roues sont utilisés directement. La courbe de puissance reste indépendante de la courbe de couple.',
    'La coupure est modélisée sans force motrice ; faute de résistance connue, la vitesse est supposée constante pendant la coupure.',
    'Le passage est déclenché au croisement des efforts calculés ; si les courbes ne montrent aucun croisement exploitable, le modèle passe 50 tr/min sous la limite disponible.',
    'La durée de coupure est intégrée au temps et à la distance parcourue pendant chaque passage, mais elle ne déplace pas encore le régime de passage optimal.',
    'La valeur d’adhérence est enregistrée, mais son échelle de jeu n’est pas convertissable en coefficient de friction sans formule connue : aucune limite de traction inventée ne lui est appliquée.',
    `Le coefficient unique d’accélération (${accelerationCoefficient.toFixed(5)}) multiplie la force d’accélération pendant toute la simulation ; les temps, vitesses, distances et passages sont donc recalculés.`,
    'Traînée aérodynamique et résistance au roulement absentes : le coefficient compense globalement les écarts observés, sans remplacer ces paramètres manquants.'
  ];
  let distance=0,speed=0,time=0,gearIndex=0,steps=0;
  const shifts:SimulatedShift[]=[];
  const dt=0.005;
  const launchLockSpeed=launchRpm*circumference/(60*d.rf*d.gears[0]);
  while(distance<MILE_M&&time<180&&steps<36000){
    steps++;
    const ratio=d.rf*d.gears[gearIndex];
    const rpm=gearIndex===0&&speed<launchLockSpeed?launchRpm:rpmAtSpeed(speed,ratio,circumference);
    const maxCurveRpm=Math.min(d.ecu,Math.max(...d.torque.map(p=>p.rpm)),Math.max(...d.power.map(p=>p.rpm)));
    if(rpm>maxCurveRpm+1&&gearIndex<d.n-1)throw new Error(`La simulation atteint ${Math.round(rpm)} tr/min, au-delà des données moteur disponibles (${Math.round(maxCurveRpm)} tr/min). Ajoute les points manquants ou ajuste la transmission.`);
    if(gearIndex<d.n-1&&rpm>=shiftLimits[gearIndex]){
      const nextRpm=rpm*d.gears[gearIndex+1]/d.gears[gearIndex];
      shifts.push({fromGear:gearIndex+1,toGear:gearIndex+2,distanceM:distance,timeS:time,speedKmh:speed*3.6,rpmBefore:rpm,rpmAfter:nextRpm,cutMs});
      gearIndex++;
      const cutS=cutMs/1000;
      const cutDistance=speed*cutS;
      if(distance+cutDistance>=MILE_M&&speed>0){
        time+=(MILE_M-distance)/speed;
        distance=MILE_M;
        break;
      }
      distance+=cutDistance;time+=cutS;
      continue;
    }
    let force:number|null;
    if(gearIndex===d.n-1&&rpm>=maxCurveRpm){
      const topSpeed=maxCurveRpm*circumference/(60*ratio);
      speed=Math.min(speed,topSpeed);
      force=0;
    } else {
      force=forceAt(rpm,d.gears[gearIndex],speed,d,radius);
    }
    if(force===null)throw new Error(`Courbe moteur insuffisante à ${Math.round(rpm)} tr/min : aucune extrapolation n'est faite.`);
    const acceleration=(force/d.mass)*accelerationCoefficient;
    const nextSpeed=speed+acceleration*dt;
    const nextDistance=distance+(speed+nextSpeed)*0.5*dt;
    if(nextDistance>=MILE_M){
      const fraction=(MILE_M-distance)/Math.max(1e-9,nextDistance-distance);
      const used=dt*fraction;
      time+=used;speed+=(nextSpeed-speed)*fraction;distance=MILE_M;break;
    }
    distance=nextDistance;speed=nextSpeed;time+=dt;
  }
  if(distance<MILE_M)throw new Error('La simulation n’atteint pas le mile : vérifie les courbes et les limites moteur.');
  const finalRatio=d.rf*d.gears[gearIndex];
  const arrivalRpm=rpmAtSpeed(speed,finalRatio,circumference);
  return {theoreticalTimeS:time,distanceM:distance,speedKmh:speed*3.6,arrivalRpm,arrivalGear:gearIndex+1,shifts,notes,complete:true};
}
