// Tabla de pintado exacto: "claves | rojo (principal) | naranjo (secundario)". node paint.js -> paint.json
const fs = require('fs');
const A = { BIC: 'bicLong bicShort', TRI: 'triLong triLat triMed', QUAD: 'rectFem vastLat vastMed', HAM: 'hamLat semiTend semiMem', GAST: 'calfMed calfLat', GLU: 'gluteUp gluteLow', ABS: 'absU absM absL',
  lats: 'latsUp latsLow', obliques: 'oblUp oblLow', adductors: 'addLong gracilis addMagnus', hamMed: 'semiTend semiMem', forearmFlex: 'flexRad flexUln', forearmExt: 'extRad extUln', neck: 'neckSCM neckBack' };
const T = `
# PECHO medio (planos)
bench floorPress chestPress benchFeetUp benchPause benchLarsen chestPressConverge benchSqueeze bandChestPress cablePress | pecsM | pecsU pecsL deltsF triLat triMed
pushup pushupWeighted pushupKnee pushupRings pushupClap | pecsM | pecsL deltsF triLat triMed ABS
pushupOneArm | pecsM | TRI deltsF ABS obliques
benchWide pushupWide | pecsM pecsL | deltsF triLat
fly cableFly cableFlySeated cableFlyOne bandFly trxFly pecDeck pecDeckFly aroundWorldDb | pecsM | pecsU pecsL deltsF
svendPress | pecsM | deltsF triMed
pecStretch | pecsM pecsU | deltsF
# PECHO alto (inclinados, de abajo arriba)
incline chestPressIncline pushupDecline | pecsU | pecsM deltsF triLat triMed
flyIncline cableFlyLow | pecsU | pecsM deltsF
benchGuillotine | pecsU pecsM | deltsF triLat
# PECHO bajo (declinados, de arriba abajo, fondos de pecho)
decline declineSmith chestPressDecline | pecsL | pecsM triLat triMed deltsF
pushupIncline | pecsL pecsM | deltsF triLat
flyDecline cableFlyHigh | pecsL | pecsM deltsF
dip dipWeighted dipAssisted dipRings | pecsL | triLat triLong triMed deltsF pecsM
# TRÍCEPS
pushdown | triLat triMed | triLong
pushdownRope pushdownOneArm | triLat | triLong triMed
pushdownReverse | triMed | triLong triLat
skullCrusher ohExt ohExtSeated trxTriceps | triLong | triLat triMed
kickback tatePress | triLat | triLong triMed
benchDip floorDip dipMachine dipTriceps dipTricepsAssisted dipTricepsWeighted | triLat triMed | triLong pecsL deltsF
benchClose benchJM pushupClose pushupDiamond | triLat triMed | triLong pecsM deltsF
# BÍCEPS y antebrazo
curl curlAlt curlOne curlPlate curlKb curlCableOne curlEz curl21 | bicLong bicShort | brachialis brachiorad forearmFlex
curlIncline curlBayesian curlDrag | bicLong | bicShort brachialis
preacherCurl concentrationCurl curlSpider curlWaiter | bicShort | bicLong brachialis
cableCurlHigh | bicShort | bicLong brachialis deltsS
trxCurl | bicShort bicLong | brachialis deltsR ABS
curlHammer curlRope curlHammerBand curlInclineHammer curlCross | brachialis brachiorad | bicLong forearmFlex
curlReverse concentrationCurlRev preacherCurlRev | brachiorad brachialis | forearmExt bicLong
curlZottman | bicLong bicShort | brachiorad forearmExt
bicepStretch | bicLong bicShort | deltsF pecsM
wristCurl | forearmFlex |
wristCurlRev | forearmExt |
wristCurlBehind | forearmFlex | brachiorad
wristRoller | forearmFlex forearmExt | deltsF
deadHang | forearmFlex | lats deltsR
# HOMBRO
ohp ohpSeated ohpMachine ohpSmith ohpZ arnoldPress kbPress landminePress | deltsF | deltsS triLong triLat trapsU
pushPress | deltsF | deltsS triLat pecsU QUAD GLU
pikePushup hspu | deltsF | triLat triLong deltsS trapsU
handstand | deltsF | trapsU triMed ABS
pressBehindNeck pressBradford | deltsF deltsS | triLat trapsU
kbHalo | deltsS deltsF | triLong trapsU ABS
frontRaisePlate frontRaiseBand plateOverhead trxFrontRaise lateral | deltsF | pecsU deltsS
lateralRaise lateralRaiseCable lateralRaiseMachine lateralRaiseBand lateralRaiseSeated lateralLeanAway | deltsS | deltsF trapsU
uprightRow uprightRowDb uprightRowKb | deltsS trapsU | deltsF bicLong
reverseFlyDb reverseFlyMachine reverseFlyCable reverseFlyCableOne reverseFlyChest bandPullApart deltStretch | deltsR | trapsM deltsS
facePull | deltsR | trapsM deltsS brachialis
extRotCable | deltsR | trapsM
yRaise | trapsL deltsS | deltsF
# TRAPECIO y ESPALDA
shrug jumpShrug | trapsU | forearmFlex
kelsoShrug scapPullup | trapsM trapsL | deltsR lats
highPull | trapsU deltsS | deltsF GLU HAM
pullup pullupWeighted pullupAssisted pullupBand pullupWide pullupRings negativePullup kippingPullup pulldown bandPulldown bandPulldownKneel pulldownOneArm | lats | bicLong brachialis deltsR trapsL
pullupSternum pulldownClose pullupNeutral | lats | brachialis bicLong trapsM deltsR
chinup chinupAssisted chinupWeighted pulldownUnder | lats | bicLong bicShort trapsL
muscleUp | lats TRI | pecsL BIC ABS
latStretch | lats | triLong deltsR
pullover pulloverBar pulloverMachine | lats | pecsL triLong
straightArmPulldown straightArmPulldownRope | lats | triLong deltsR
row pendlayRow tBarRow tbarChestRow seatedRow seatedRowBar invertedRow trxRow bandRow rowDb chestSupportedRow | trapsM lats | deltsR bicShort brachialis lowback
dbRow dbRowKb krocRow meadowsRow seatedRowOneArm gorillaRow renegadeRow seatedRowMachine lowRowMachine rowYates rowUnder | lats | trapsM deltsR bicShort brachialis
seatedRowWide highRowMachine | trapsM deltsR | lats trapsL bicLong
frontLever frontLeverRaise | lats ABS | deltsR triLong lowback
# ZONA LUMBAR y bisagra
hyperext hyperextWeighted backExtMachine superman | lowback | gluteLow HAM
reversePlank | lowback gluteLow | HAM deltsR triLong
birdDog | lowback gluteLow | absL deltsF
deadlift deadliftSmith deadliftPause deadliftDeficit bandDeadlift | gluteLow HAM lowback | vastLat vastMed adductors trapsU forearmFlex
deadliftSnatchGrip | gluteLow HAM lowback | trapsM trapsU forearmFlex
rackPull | lowback gluteUp trapsU | HAM forearmFlex
sumoDeadlift | gluteLow adductors vastLat vastMed | HAM lowback trapsU forearmFlex
trapBarDeadlift | vastLat vastMed gluteLow | HAM lowback trapsU forearmFlex
rdl stiffLeg rdlKb goodMorning | HAM | gluteLow lowback adductors
singleLegRdl singleLegRdlBar singleLegRdlKb | HAM gluteLow | gluteMed lowback
pullThrough swing swingDb kbSwingOne | gluteLow gluteUp | HAM lowback ABS
cleanPull | gluteLow HAM trapsU | QUAD lowback
reverseHyper | gluteLow gluteUp | HAM lowback
# GLÚTEO
hipThrust hipThrustMachine hipThrustSingle hipThrustDb hipThrustBW hipThrustSmith gluteBridge gluteBridgeSingle gluteBridgeBar gluteBridgeBarPartial | gluteLow gluteUp | HAM vastMed
hipThrustBand gluteBridgeBand frogPump | gluteUp gluteLow gluteMed | adductors HAM
gluteKickback gluteKickbackMachine donkeyKick | gluteLow gluteUp | HAM
abductionMachine bandAbduction clamshell fireHydrant sideLegRaise bandLateralWalk | gluteMed | gluteUp
adductionMachine | adductors |
curtsyLunge | gluteMed gluteLow vastMed | rectFem vastLat adductors
# ISQUIOS
legCurl legCurlStanding legCurlDb | HAM | GAST
legCurlSeated | hamMed hamLat | GAST
nordic ballLegCurl | HAM | gluteLow GAST
# CUÁDRICEPS
legExt legExtSingle | rectFem vastLat vastMed |
sissySquat sissySquatWeighted | rectFem vastMed | vastLat hipFlex ABS
frontSquat frontSquatBar frontSquatSmith squatSafetyBar hackSquat pendulumSquat beltSquat | vastLat vastMed rectFem | gluteLow adductors
squat squatDb squatBW squatPause boxSquat bandSquat trxSquat wallSit legPress legPressHoriz legPressSingle | vastLat vastMed | rectFem gluteLow adductors
sumoSquat sumoSquatBar sumoSquatKb sumoSquatDb cossackSquat lateralLunge lateralLungeBW | adductors vastMed gluteLow | vastLat HAM
lunge lungeBar lungeBW lungeAlt lungeSmith reverseLunge reverseLungeBar reverseLungeBW reverseLungeDeficit walkingLungeBW walkingLungeBag splitSquat bulgarian bulgarianBar stepUp stepUpBW lateralStepUp jumpLunge | vastLat vastMed gluteLow | rectFem adductors gluteMed
pistol pistolAssisted | vastLat vastMed gluteLow | rectFem gluteMed ABS
jumpSquat boxJump | QUAD gluteLow | GAST HAM
tuckJump | QUAD gluteLow hipFlex | GAST absL
lungeOverhead | vastLat vastMed gluteLow | deltsF absU absL
zercher | QUAD gluteLow | ABS trapsU bicShort
ohSquat | QUAD gluteLow | deltsF trapsU ABS triLat
# PIERNA baja
calf calfPress calfBar calfSingleBar calfSingleBW calfDbSingle | calfMed calfLat | soleus
seatedCalf seatedCalfDb | soleus | calfMed calfLat
tibialisRaise | tibialis |
# ABDOMEN alto
crunch cableCrunch machineCrunch crunchWeighted | absU | absL obliques
# ABDOMEN bajo (sube la pelvis o las piernas)
reverseCrunch legRaise lyingKneeRaise flutterKick scissorKick hangKnee hangLeg captainKneeRaise captainLegRaise | absL hipFlex | absU obliques
toesToBar | absL absU hipFlex | lats forearmFlex
lSit | absL hipFlex | rectFem triMed
mountainClimber trxJackknife highKnees | hipFlex absL | deltsF rectFem
# ABDOMEN entero
plank plankWeighted hollowHold hollowRock abWheel dragonFlag sitUp sitUpWeighted vUp deadBug pilates toeTouch | ABS | obliques hipFlex
shoulderTap spiderman plankLegLift | ABS obliques | deltsF gluteUp
# OBLICUOS
crunchOblique bicycleCrunch heelTouch torsoRotationMachine russianTwist russianTwistBW russianTwistPlate sideBend sideBendDb sidePlank | obliques | ABS
woodchop woodchopLowHigh woodchopBand mbRotThrow landmine180 pallof pallofBand kbAroundWorld suitcaseCarry | obliques | ABS deltsF
# CUELLO
neckFlexion neckFlexionWeighted | neck |
neckExtension | neck trapsU |
# OLÍMPICOS y compuestos
snatch hangSnatch powerSnatch | gluteLow QUAD trapsU | HAM deltsS lowback ABS
powerClean squatClean hangClean | gluteLow QUAD trapsU | HAM deltsF GAST lowback
cleanPress cleanJerk splitJerk | gluteLow QUAD deltsF | trapsU triLat HAM ABS
pressUnder | QUAD gluteLow trapsU | deltsF triLat
kbClean kbSnatch dbSnatch | gluteLow HAM deltsF | trapsU forearmFlex ABS
thruster thrusterKb landmineSquatPress wallBall | QUAD deltsF | gluteLow triLat ABS
burpee devilPress manMaker | QUAD gluteLow pecsM | triLat deltsF ABS
bearCrawl | QUAD deltsF absL | triLat hipFlex
turkishGetUp | deltsF ABS gluteMed | obliques triLat QUAD
squatRow | QUAD lats | gluteLow deltsR bicShort
ballSlam | lats ABS | deltsF triLong gluteLow
# CARDIO y varios
run runOutdoor | QUAD HAM GAST gluteLow |
walk | forearmFlex trapsU | QUAD GAST
walkFree hike treadmillIncline | gluteLow GAST | QUAD HAM tibialis
stairClimber | gluteLow vastLat vastMed | HAM GAST
bike roadCycling | vastLat vastMed rectFem | gluteLow GAST HAM
airBike elliptical | QUAD gluteLow | deltsF lats GAST
rowErg | QUAD lats | gluteLow HAM trapsM bicShort
skiErg | lats triLong ABS | deltsR gluteLow
swim | lats deltsF | triLong pecsM ABS
climbing | lats forearmFlex | bicLong QUAD GAST
boxing | deltsF triLat | obliques pecsM GAST
battleRopes | deltsF forearmFlex | bicShort ABS QUAD
jumpRope | GAST | soleus forearmFlex deltsS
jumpingJack | deltsS GAST | QUAD gluteMed
skating | gluteMed gluteLow QUAD | adductors GAST
snowboard sledDrag | QUAD gluteLow | HAM GAST ABS
sledPush | QUAD gluteLow | GAST deltsF triLat
yoga | QUAD gluteLow adductors | deltsS ABS
downDog | HAM GAST | deltsF lats
stretching | HAM lowback | GAST
# ===== Detalle fino (una línea con ! reemplaza a la de arriba) =====
!pullup pullupWeighted pullupAssisted pullupBand pullupWide pullupRings negativePullup kippingPullup pulldown bandPulldown bandPulldownKneel | latsUp latsLow teresMajor | bicLong brachialis deltsR trapsL rhomboids
!pulldownOneArm pullupSternum pulldownClose pullupNeutral | latsLow latsUp | teresMajor brachialis bicLong trapsM rhomboids deltsR
!chinup chinupAssisted chinupWeighted pulldownUnder | latsLow latsUp | bicLong bicShort teresMajor trapsL
!row pendlayRow tBarRow tbarChestRow seatedRow seatedRowBar invertedRow trxRow bandRow rowDb chestSupportedRow | trapsM rhomboids lats | teresMajor infraspinatus deltsR bicShort brachialis lowback
!dbRow dbRowKb krocRow meadowsRow seatedRowOneArm gorillaRow renegadeRow seatedRowMachine lowRowMachine rowYates rowUnder | latsLow latsUp | teresMajor rhomboids trapsM deltsR bicShort brachialis
!seatedRowWide highRowMachine | trapsM rhomboids deltsR | latsUp teresMajor infraspinatus trapsL bicLong
!pullover pulloverBar pulloverMachine | latsUp latsLow teresMajor | pecsL triLong serratus
!straightArmPulldown straightArmPulldownRope | latsLow latsUp | teresMajor triLong serratus
!kelsoShrug scapPullup | rhomboids trapsM trapsL | deltsR latsUp
!facePull | deltsR infraspinatus | rhomboids trapsM deltsS brachialis
!extRotCable | infraspinatus | deltsR
!reverseFlyDb reverseFlyMachine reverseFlyCable reverseFlyCableOne reverseFlyChest bandPullApart deltStretch | deltsR | infraspinatus rhomboids trapsM deltsS
!ohp ohpSeated ohpMachine ohpSmith ohpZ arnoldPress kbPress landminePress | deltsF | deltsS triLong triLat trapsU serratus
!handstand | deltsF | trapsU triMed serratus ABS
!pushup pushupWeighted pushupKnee pushupRings pushupClap | pecsM | pecsL deltsF triLat triMed serratus ABS
!abWheel | ABS | obliques serratus latsLow hipFlex
!boxing | deltsF triLat | serratus obliques pecsM GAST
!crunch cableCrunch machineCrunch crunchWeighted | absU absM | absL obliques
!reverseCrunch legRaise lyingKneeRaise flutterKick scissorKick hangKnee hangLeg captainKneeRaise captainLegRaise | absL hipFlex | absM rectFem sartorius tfl
!mountainClimber trxJackknife highKnees | hipFlex absL | absM deltsF rectFem tfl sartorius
!sideBend sideBendDb sidePlank | oblLow oblUp | absM serratus
!neckFlexion neckFlexionWeighted | neckSCM |
!neckExtension | neckBack | trapsU
!wristCurl | flexRad flexUln |
!wristCurlRev | extRad extUln |
!curlHammer curlRope curlHammerBand curlInclineHammer curlCross | brachialis brachiorad | bicLong extRad
!adductionMachine | addLong addMagnus gracilis |
!sumoSquat sumoSquatBar sumoSquatKb sumoSquatDb cossackSquat lateralLunge lateralLungeBW | addMagnus addLong vastMed gluteLow | gracilis vastLat HAM
!sumoDeadlift | gluteLow addMagnus vastLat vastMed | addLong HAM lowback trapsU forearmFlex
!rdl stiffLeg rdlKb goodMorning | HAM | gluteLow lowback addMagnus
!legCurl legCurlStanding legCurlDb legCurlSeated | HAM | GAST sartorius gracilis
!abductionMachine bandAbduction sideLegRaise bandLateralWalk | gluteMed tfl | gluteUp
!clamshell fireHydrant | gluteMed | gluteUp tfl
!sissySquat sissySquatWeighted | rectFem vastMed | vastLat sartorius hipFlex ABS
!tibialisRaise | tibialis | peroneals
!jumpRope | GAST | soleus peroneals forearmFlex deltsS
!skating | gluteMed gluteLow QUAD | adductors tfl peroneals GAST
`;
const exp = s => [...new Set((s || '').trim().split(/\s+/).filter(Boolean).flatMap(t => (A[t] || t).split(' ')))];
const out = {}, dup = [];
T.split('\n').filter(l => l && l[0] !== '#').forEach(l => {
  const over = l[0] === '!'; if (over) l = l.slice(1);
  const [k, p, s] = l.split('|');
  k.trim().split(/\s+/).forEach(key => { if (!over === !!out[key]) dup.push(key); const P = exp(p); out[key] = { p: P, s: exp(s).filter(x => !P.includes(x)) }; });
});
// profundos: acompañan al músculo que los cubre
const follow = { vastLat: 'vastInt', gluteMed: 'gluteMin', oblUp: 'oblInt' };
const add = (k, m, list) => { const o = out[k]; if (o && !o.p.includes(m) && !o.s.includes(m)) o[list].push(m); };
Object.keys(out).forEach(k => Object.entries(follow).forEach(([from, to]) => { if (out[k].p.includes(from)) add(k, to, from === 'oblUp' ? 's' : 'p'); else if (out[k].s.includes(from)) add(k, to, 's'); }));
'legExt legExtSingle'.split(' ').forEach(k => add(k, 'vastInt', 'p'));
'plank plankWeighted hollowHold hollowRock deadBug abWheel pallof pallofBand'.split(' ').forEach(k => add(k, 'transverse', 'p'));
'dragonFlag birdDog shoulderTap plankLegLift sidePlank lSit suitcaseCarry turkishGetUp'.split(' ').forEach(k => add(k, 'transverse', 's'));
'dip dipWeighted dipAssisted dipRings dipTriceps dipTricepsAssisted dipTricepsWeighted benchDip dipMachine pushup pushupWeighted'.split(' ').forEach(k => add(k, 'pecMinor', 's'));
'extRotCable facePull reverseFlyDb reverseFlyMachine reverseFlyCable reverseFlyCableOne reverseFlyChest bandPullApart'.split(' ').forEach(k => add(k, 'teresMinor', 's'));
const keys = require('./keys.json');
console.log('faltan:', keys.filter(k => !out[k]).join(' ') || 'ninguna', '| sobran:', Object.keys(out).filter(k => !keys.includes(k)).join(' ') || 'ninguna', '| repetidas:', dup.join(' ') || 'ninguna');
console.log('porciones:', [...new Set(Object.values(out).flatMap(o => o.p.concat(o.s)))].sort().join(' '));
fs.writeFileSync('paint.json', '{\n' + Object.entries(out).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
