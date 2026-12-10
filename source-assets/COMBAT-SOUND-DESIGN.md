# Combat sound design — v4.4

Date: 2026-12-10. BRASSBOUND, creator credit 강서준 / Joy K.

## Result and scope

The update adds **24 distinct original mechanical combat effects**, stored as mono 22050Hz 16-bit PCM WAV files. The complete new bank is 525,402 bytes. The existing 18 Kenney material recordings remain unchanged, and the default effect loader now loads 42 real WAV files. The four user-supplied music tracks and the music module were not modified.

Combat sounds use layered recorded metal/wood impacts, filtered air, ratchet grains, damped inharmonic resonances and low pressure transients. Loaded combat events use these rendered AudioBuffers rather than short musical alert tones. Existing positive UI feedback and the material Foley fallback remain available.

## New sample bank

| [combat-wrench-light.wav](../sfx/combat-wrench-light.wav) | 0.22s | Short forward wrench whoosh with a close metal-grip rattle |
| [combat-wrench-backhand.wav](../sfx/combat-wrench-backhand.wav) | 0.28s | Lower longer return swing with a weighted handle scrape |
| [combat-ready.wav](../sfx/combat-ready.wav) | 0.13s | Quiet glove, coat and grip tension before an attack |
| [combat-kick-swish.wav](../sfx/combat-kick-swish.wav) | 0.22s | Boot and coat pushing a short low air rush |
| [combat-kick-impact.wav](../sfx/combat-kick-impact.wav) | 0.26s | Dull boot impact with a short resonating metal body response |
| [combat-armor-ricochet.wav](../sfx/combat-armor-ricochet.wav) | 0.37s | Hard angled steel deflection with a brittle skittering tail |
| [combat-walker-ratchet.wav](../sfx/combat-walker-ratchet.wav) | 0.52s | Small walker gearbox locking five teeth before its rush |
| [combat-drone-rotor.wav](../sfx/combat-drone-rotor.wav) | 0.60s | Chopped rotor air accelerates into a dry bearing click |
| [combat-turret-charge.wav](../sfx/combat-turret-charge.wav) | 0.64s | Cannon breech and spring chamber tighten before release |
| [combat-warden-hydraulic.wav](../sfx/combat-warden-hydraulic.wav) | 0.70s | Heavy service guardian piston loads with a low pressure hiss |
| [combat-observer-wing.wav](../sfx/combat-observer-wing.wav) | 0.62s | Two hinge clacks bracket the friction of sweeping cutter wings |
| [combat-enemy-bolt.wav](../sfx/combat-enemy-bolt.wav) | 0.27s | Compact pneumatic bolt discharge with breech clack |
| [combat-enemy-cog.wav](../sfx/combat-enemy-cog.wav) | 0.41s | Spinning toothed projectile tears free of a mechanical launcher |
| [combat-mechanism-rush.wav](../sfx/combat-mechanism-rush.wav) | 0.62s | Low motor load, rail friction and a tightly rattling rush |
| [combat-mechanism-turn.wav](../sfx/combat-mechanism-turn.wav) | 0.40s | Mechanical brake scrape and reversing hinge clunk |
| [combat-heavy-land.wav](../sfx/combat-heavy-land.wav) | 0.48s | Weighty floor strike with a short resonant structure tail |
| [combat-core-fracture.wav](../sfx/combat-core-fracture.wav) | 0.53s | Cracked energy housing, glass filament and dented brass |
| [combat-overload-charge.wav](../sfx/combat-overload-charge.wav) | 0.76s | Unstable pressure and accelerating relay chatter, no musical alert |
| [combat-overload-discharge.wav](../sfx/combat-overload-discharge.wav) | 0.68s | Broad pressure discharge and ceramic-metal fracture |
| [combat-metal-collapse.wav](../sfx/combat-metal-collapse.wav) | 0.90s | Staggered falling plates, bolts and heavy structure settling |
| [combat-debris-warning.wav](../sfx/combat-debris-warning.wav) | 0.48s | Ceiling bracket creaks and loose bolts rattle before falling |
| [combat-debris-impact.wav](../sfx/combat-debris-impact.wav) | 0.50s | Fallen metal hits masonry and scatters small fast fragments |
| [combat-fall-wind.wav](../sfx/combat-fall-wind.wav) | 0.72s | Falling coat and accelerating air with one distant equipment rattle |
| [combat-player-death.wav](../sfx/combat-player-death.wav) | 0.58s | Repairer equipment crumples and settles without a descending beep |

Each rendered file has a zero-valued first and last sample, a high-pass at 28Hz, short edge fades, and peak amplitude below 0.8. The measured peak range is approximately 0.713–0.780; durations are 0.13–0.90 seconds. The files contain mono source material so the game's emitter panner can place them without conflicting baked-in stereo positions.

## Runtime integration

The final public method names are implemented in `game-audio.js`. Event coordinates update the emitter when provided. Root owns controller event mapping.

| Game event / purpose | Method | Useful event fields |
| --- | --- | --- |
| Player attack begins its anticipation | `attackReady(event)` | combo, style, x, y |
| Actual attack becomes active | `attack(event)` | combo, style:'kick'/'backhand'/'overhead', power, x, y |
| Attack contacts armor without normal damage | `armorHit(event)` | style, x, y |
| Actual metal/body contact | `metalHit(event)` | combo, strength, hitKind, style:'kick' |
| Enemy starts an attack warning | `enemyWarning(event)` | enemyKind, kind:'shot'/'charge'/'dive', id, x, y |
| Enemy actually fires/rushes/dives | `enemyAttack(event)` | enemyKind, kind or action, id, x, y |
| Boss articulation/movement | `bossMotion(event)` | action:'rush'/'turn'/'return'/'land', x, y |
| Falling arena debris | `bossDebris(event)` | action:'warning'/'drop'/'impact', x, y |
| Overload sequence | `bossOverload(event)` | action:'charged'/'pulse'/'ready'/'discharge'/'collapse', x, y |
| Multi-projectile boss release | `bossVolley(event)` | count, phase, x, y |
| Death, including pit fall | `death(event)` | source:'pit'/'fall'/'void' or another cause |

Pass `enemyKind` as walker, drone, turret, warden or observer to select the five machine identities. `kind` remains the action type. For older calls without this field the module uses a recognized type/id or the existing shot/charge/dive fallback.

The existing `shot()`, `enemyWarning()`, `enemyBreak(boolean)`, `guardianIntro(string)`, `bossWarning()`, `bossImpact()`, `bossHit()`, `parry()`, `shieldBreak()`, landing, pipe, reward and material methods remain callable. Guardian intros and major boss contacts now select the new mechanical samples when loaded.

A boss volley uses at most two recorded release layers regardless of projectile count. Its short second breech is scheduled 35ms later; it is still tracked and cancelled immediately on pause/mute. Attack windup and the actual swing are separate calls so a miss produces only the tool/cloth rush, while hit events produce the impact.

## Loading, spatial mix and lifecycle

- `FOLEY_SAMPLES` still names the 18 original material files. `COMBAT_SAMPLES` names the 24 new files. `SFX_SAMPLES` is the default combined bank.
- `unlock()` begins the same WAV fetch/decode path for both banks. The public `sampleReady` promise and `sampleBuffers` map retain their previous meanings. While a recording is not yet available, actions use short filtered mechanical fallbacks.
- Distance attenuation and stereo placement remain emitter based. The attenuation is 1 / (1 + (max(0,distance−100)/420)^2), with vertical separation weighted by 0.55. Effects beyond 1800px are silent. Nominal panning is clamped to ±0.9; the volley layer can add a small local spread.
- The hard limit remains **24 tracked transient voices plus six existing ambience loops**. Short per-action cooldowns prevent repeated animation callbacks from stacking the same cue.
- Signal path: source envelopes/panners → user-controlled SFX master → compressor (threshold −13dB, knee12, ratio4, 3ms attack, 180ms release) → optional 2× oversampled safety curve → output. The safety curve is linear through ±0.66 and smoothly approaches about ±0.857 over its input interval. It bounds the SFX bus without altering the music files.
- Muting, explicit pause and document hiding stop pending/active transients, zero the ambience gains and suspend the context. Unmuting/resuming does not replay sounds skipped while silent.
- Natural completion disconnects each source, envelope, optional filter and panner. Destroy also disconnects the master, compressor, safety node and six ambience graphs, clears buffers and aborts pending sample requests.
- Footsteps and the existing rope/lift/conveyor/steam/crate ambience remain driven by actual motion and world snapshots, including boss arena lifts. The nominal existing running contact interval remains 58px of grounded travel.

## Source attribution

The new effects combine original deterministic sound design with component samples from **Kenney Impact Sounds 1.0**, distributed as **CC0 1.0**. The original license is kept in `sfx/KENNEY-LICENSE.txt`; original recording metadata stays in `sfx/attribution.json`. Source: https://kenney.nl/assets/impact-sounds

[combat-attribution.json](../sfx/combat-attribution.json) records each new file's duration, PCM format, peak/RMS/DC measurements, SHA-256 and the exact existing WAV components used. This update does not apply a new public-domain dedication to the user's original sound design.

## Validation

`node --test tests/audio.test.mjs` passes **14 tests**:

- The prior ten checks for gesture gating, material motion, spatial behavior, pipe travel, pause/mute, source limits and lifecycle still pass.
- Default loading fetches and decodes all 42 actual WAV files into the buffer bank.
- Public action methods exercise all 24 new designs; loaded combat methods emit the corresponding buffer sources rather than fallback oscillators.
- Dense recorded combat stays inside the 24-transient budget, distant effects remain silent, delayed shots are cancelled on pause, and every graph disconnects.
- The new PCM files are unique, valid short mono WAVs, below the peak limit, with low DC and zero-valued endpoints.

The Web Audio graph checks use a test context and validate scheduling/lifecycle; they are not a claim of a completed native-browser listening session. Final gameplay audition and controller mapping are root-owned integration checks.

## Exact reproducible synthesis source

Dependencies used: Python, NumPy, SciPy and standard-library wave/json/hashlib. Seed: `44420261210`. The code below is the exact source used to render the 24 files. It reads the existing attributed material WAVs and writes the new bank and provenance manifest.

```python
from pathlib import Path
import json, wave, hashlib
import numpy as np
from scipy import signal

ROOT = Path('/workspace/sites/brassbound-ionic')
OUT = ROOT / 'dist' / 'sfx'
RATE = 22050
rng = np.random.default_rng(44420261210)
used = set()
catalog = []

def blank(duration):
    return np.zeros(round(duration * RATE), dtype=np.float64)

def fade(x, attack=.003, tail=.015):
    x = np.array(x, dtype=float, copy=True)
    a = min(len(x), max(1, int(attack * RATE)))
    b = min(len(x), max(1, int(tail * RATE)))
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x

def noise(duration, lo=80, hi=6000, shape='decay', decay=8, peak=.35):
    n = max(1, round(duration * RATE))
    x = rng.normal(0, 1, n)
    hi = min(hi, RATE * .45)
    if lo:
        sos = signal.butter(3, [lo, hi], fs=RATE, btype='bandpass', output='sos')
    else:
        sos = signal.butter(3, hi, fs=RATE, btype='lowpass', output='sos')
    x = signal.sosfilt(sos, x)
    x /= max(.01, np.std(x))
    t = np.arange(n) / RATE
    if shape == 'swell':
        env = np.exp(-((t / duration - peak) / .27) ** 2) * np.minimum(1, t / .018)
    elif shape == 'rise':
        env = (np.minimum(1, t / max(.01, duration * .7)) ** 1.5) * np.exp(-np.maximum(0,t-duration*.72)*14)
    else:
        env = np.exp(-decay*t) * np.minimum(1,t/.002)
    return fade(x * env)

def metal(duration, base=280, decay=10):
    t = np.arange(round(duration * RATE)) / RATE
    x = np.zeros_like(t)
    for k,ratio in enumerate([1,1.477,2.193,2.871,4.113]):
        x += np.sin(2*np.pi*base*ratio*t + rng.uniform(-.4,.4)) * np.exp(-(decay+3*k)*t) / (1+k*.8)
    return fade(x,.001,.02)

def thud(duration, base=86):
    t = np.arange(round(duration * RATE)) / RATE
    phase = 2*np.pi*(base*t - (base*.38)*t*t/max(duration,.01))
    return fade((np.sin(phase)*.7 + np.sin(phase*1.59)*.19)*np.exp(-14*t),.001,.018)

def record(name, rate=1.0, duration=None):
    used.add(name+'.wav')
    with wave.open(str(OUT/(name+'.wav')), 'rb') as f:
        data=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(float)/32768
        native=f.getframerate()
        if f.getnchannels()>1:data=data.reshape(-1,f.getnchannels()).mean(axis=1)
    positions=np.arange(0,len(data),native/RATE*rate)
    out=np.interp(positions,np.arange(len(data)),data)
    if duration is not None:out=out[:round(duration*RATE)]
    return fade(out,.001,.01)

def add(target, layer, at=0, gain=1):
    start=round(at*RATE)
    if start>=len(target):return
    length=min(len(layer),len(target)-start)
    if length>0:target[start:start+length]+=layer[:length]*gain

def ratchet(duration, count, low=780, fast=False):
    x=blank(duration)
    times=np.linspace(.012,duration*.76,count)
    if fast:times=(times/max(times))**.65*duration*.78
    for i,at in enumerate(times):
        add(x,record('tin-latch',1.05+i*.025,.04),at,.6/(1+i*.05))
        add(x,metal(.055,low+i*41,35),at,.10)
    return x

def emit(name, x, description):
    x=signal.sosfilt(signal.butter(2,28,fs=RATE,btype='highpass',output='sos'),x)
    x=np.tanh(x*1.1)
    peak=float(np.max(np.abs(x)))
    x*=.78/max(peak,1e-8)
    x=fade(x,.0015,.018)
    pcm=np.rint(np.clip(x,-.8,.8)*32767).astype('<i2')
    path=OUT/(name+'.wav')
    with wave.open(str(path),'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(RATE);f.writeframes(pcm.tobytes())
    y=pcm.astype(float)/32768
    row={'file':path.name,'description':description,'duration':round(len(y)/RATE,4),'sampleRate':RATE,'channels':1,'bits':16,'peak':round(float(np.max(np.abs(y))),5),'rms':round(float(np.sqrt(np.mean(y*y))),5),'dc':round(float(np.mean(y)),7),'components':sorted(used),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
    catalog.append(row);used.clear()
    print(path.name,row['duration'],row['peak'],row['rms'])

# Wrench swing: dense filtered air plus a small recorded handle rattle.
x=blank(.22);add(x,noise(.19,550,6200,'swell',peak=.42),0,.46);add(x,noise(.16,95,800,'swell',peak=.42),.02,.24);add(x,record('metal-step-1',1.25,.065),.025,.30);emit('combat-wrench-light',x,'Short forward wrench whoosh with a close metal-grip rattle')
x=blank(.28);add(x,noise(.24,220,4200,'swell',peak=.55),0,.48);add(x,noise(.17,1200,6800,'swell',peak=.45),.06,.22);add(x,record('metal-step-2',.88,.10),.04,.35);emit('combat-wrench-backhand',x,'Lower longer return swing with a weighted handle scrape')
x=blank(.13);add(x,record('wood-step-1',1.3,.08),0,.75);add(x,record('tin-latch',1.4,.055),.034,.35);add(x,noise(.10,400,2400,decay=30),0,.09);emit('combat-ready',x,'Quiet glove, coat and grip tension before an attack')
x=blank(.22);add(x,noise(.18,100,2300,'swell',peak=.40),0,.52);add(x,noise(.11,1400,4900,'swell',peak=.4),.045,.18);add(x,record('wood-step-2',1.35,.06),.045,.28);emit('combat-kick-swish',x,'Boot and coat pushing a short low air rush')
x=blank(.26);add(x,record('wood-hit',.82,.23),0,1.1);add(x,record('metal-heavy-2',1.12,.16),.012,.5);add(x,thud(.22,78),0,.65);add(x,noise(.075,240,1900,decay=45),0,.15);emit('combat-kick-impact',x,'Dull boot impact with a short resonating metal body response')
x=blank(.37);add(x,record('plate-hit',1.3,.32),0,.95);add(x,record('metal-hit-2',1.22,.17),.012,.38);add(x,metal(.32,1780,21),0,.19);add(x,noise(.06,2200,7800,decay=55),0,.15);emit('combat-armor-ricochet',x,'Hard angled steel deflection with a brittle skittering tail')

x=blank(.52);add(x,ratchet(.43,5,460),0,.9);add(x,noise(.42,90,650,'rise'),0,.13);add(x,record('metal-step-2',.82,.10),.36,.5);emit('combat-walker-ratchet',x,'Small walker gearbox locking five teeth before its rush')
x=blank(.60);add(x,noise(.55,300,3600,'rise'),0,.35);t=np.arange(len(x))/RATE;chop=.35+.65*(np.sin(2*np.pi*(24*t+32*t*t))**2);x*=chop;add(x,record('metal-step-1',1.4,.06),.44,.55);emit('combat-drone-rotor',x,'Chopped rotor air accelerates into a dry bearing click')
x=blank(.64);add(x,ratchet(.34,3,710),0,.65);add(x,noise(.48,240,2200,'rise'),.10,.2);add(x,record('plate-hit',.82,.18),.42,.60);emit('combat-turret-charge',x,'Cannon breech and spring chamber tighten before release')
x=blank(.70);add(x,record('plate-heavy',.66,.40),0,.8);add(x,noise(.57,100,1400,'rise'),.03,.28);add(x,ratchet(.23,3,340),.42,.42);emit('combat-warden-hydraulic',x,'Heavy service guardian piston loads with a low pressure hiss')
x=blank(.62);add(x,record('metal-hit-1',.86,.19),0,.55);add(x,noise(.43,650,3400,'swell',peak=.55),.05,.24);add(x,record('plate-hit',1.05,.20),.32,.70);add(x,metal(.27,680,20),.23,.13);emit('combat-observer-wing',x,'Two hinge clacks bracket the friction of sweeping cutter wings')
x=blank(.27);add(x,record('tin-latch',.93,.12),0,.95);add(x,record('metal-heavy-1',1.22,.13),.005,.5);add(x,noise(.15,500,6500,decay=24),0,.26);add(x,thud(.12,154),0,.25);emit('combat-enemy-bolt',x,'Compact pneumatic bolt discharge with breech clack')
x=blank(.41);add(x,record('plate-heavy',.9,.28),0,.7);add(x,noise(.32,420,3500,'swell',peak=.2),0,.23);add(x,ratchet(.22,4,980),.06,.31);add(x,thud(.18,108),0,.3);emit('combat-enemy-cog',x,'Spinning toothed projectile tears free of a mechanical launcher')

x=blank(.62);add(x,noise(.56,70,1100,'swell',peak=.45),0,.31);add(x,noise(.42,1000,5000,'swell',peak=.45),.08,.19);add(x,ratchet(.48,7,380),0,.48);add(x,record('metal-heavy-2',.74,.21),.015,.65);emit('combat-mechanism-rush',x,'Low motor load, rail friction and a tightly rattling rush')
x=blank(.40);add(x,record('metal-hit-2',.72,.24),0,.75);add(x,noise(.28,700,4300,'swell',peak=.25),.01,.24);add(x,record('tin-latch',.8,.12),.18,.4);emit('combat-mechanism-turn',x,'Mechanical brake scrape and reversing hinge clunk')
x=blank(.48);add(x,record('plate-heavy',.66,.44),0,1.0);add(x,record('stone-step-3',.72,.15),.005,.6);add(x,thud(.31,61),0,.65);add(x,noise(.12,350,3000,decay=35),.01,.16);emit('combat-heavy-land',x,'Weighty floor strike with a short resonant structure tail')
x=blank(.53);add(x,record('glass-ping',.75,.30),.015,.6);add(x,record('metal-hit-1',.7,.30),0,.9);add(x,metal(.45,380,13),0,.18);add(x,noise(.15,1500,7800,decay=30),0,.2);add(x,thud(.22,92),0,.26);emit('combat-core-fracture',x,'Cracked energy housing, glass filament and dented brass')
x=blank(.76);add(x,noise(.69,85,1700,'rise'),0,.33);t=np.arange(len(x))/RATE;x*=.45+.55*np.sin(2*np.pi*(9*t+15*t*t))**2;add(x,ratchet(.49,7,520,True),.04,.40);add(x,record('plate-hit',.72,.22),.49,.45);emit('combat-overload-charge',x,'Unstable pressure and accelerating relay chatter, no musical alert')
x=blank(.68);add(x,record('plate-heavy',.72,.5),0,.85);add(x,noise(.48,160,6800,decay=10),0,.36);add(x,metal(.52,470,12),0,.13);add(x,thud(.31,57),0,.55);add(x,record('glass-ping',1.2,.16),.1,.40);emit('combat-overload-discharge',x,'Broad pressure discharge and ceramic-metal fracture')
x=blank(.90);add(x,record('plate-heavy',.63,.64),0,.85);add(x,thud(.35,48),0,.50)
for name,at,rate,gain in [('metal-heavy-2',.12,.77,.65),('metal-hit-1',.31,1.05,.55),('metal-step-2',.48,.85,.45),('tin-latch',.66,1.25,.30)]:add(x,record(name,rate,.25),at,gain)
add(x,noise(.64,250,2600,decay=8),.04,.14);emit('combat-metal-collapse',x,'Staggered falling plates, bolts and heavy structure settling')
x=blank(.48);add(x,ratchet(.38,4,840),0,.46);add(x,record('plate-hit',.68,.32),.02,.8);add(x,noise(.31,480,2800,'rise'),.04,.10);emit('combat-debris-warning',x,'Ceiling bracket creaks and loose bolts rattle before falling')
x=blank(.50);add(x,record('metal-heavy-1',.72,.24),0,.9);add(x,record('stone-step-2',.7,.14),.005,.6);add(x,record('plate-hit',1.25,.27),.04,.5);add(x,thud(.26,76),0,.43);add(x,noise(.13,900,6200,decay=30),.01,.14);emit('combat-debris-impact',x,'Fallen metal hits masonry and scatters small fast fragments')
x=blank(.72);add(x,noise(.66,150,4000,'swell',peak=.65),0,.4);add(x,noise(.56,45,460,'rise'),.08,.22);add(x,record('metal-step-2',1.4,.08),.03,.18);emit('combat-fall-wind',x,'Falling coat and accelerating air with one distant equipment rattle')
x=blank(.58);add(x,record('metal-heavy-2',.64,.46),0,.72);add(x,record('wood-hit',.73,.31),.025,.5);add(x,thud(.32,63),0,.46);add(x,noise(.38,150,1500,decay=8),.08,.15);emit('combat-player-death',x,'Repairer equipment crumples and settles without a descending beep')

manifest={
 'collection':'BRASSBOUND Combat Foley v4.4',
 'creator':'BRASSBOUND — 강서준 / Joy K',
 'license':'Original BRASSBOUND sound design; included component recordings are CC0 1.0',
 'componentCollection':'Kenney Impact Sounds 1.0',
 'componentSource':'https://kenney.nl/assets/impact-sounds',
 'componentLicense':'CC0 1.0',
 'componentLicenseFile':'KENNEY-LICENSE.txt',
 'generation':'Deterministic original filtered-noise, inharmonic-resonance and pressure/granular layers mixed with the existing CC0 material recordings. Mono 22050Hz 16-bit PCM; high-pass28Hz; edge fades; normalized below 0.8 peak.',
 'seed':44420261210,
 'files':catalog
}
(OUT/'combat-attribution.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
print('TOTAL',len(catalog),'samples',sum((OUT/r['file']).stat().st_size for r in catalog),'bytes')

```

