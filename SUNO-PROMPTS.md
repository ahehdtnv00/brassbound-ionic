# BRASSBOUND — 추가 음악 제작용 Suno 프롬프트

**현재 게임에는 사용자가 제공한 Suno 완성 음원 네 곡이 정식으로 포함되어 있습니다.** 아래 네 프롬프트는 추가 곡을 만들 때 참고하는 제작안이며, 현재 첨부 음원에 사용된 실제 생성 지시문과는 별개입니다. 제작자는 **강서준/Joy K**입니다. 실제 파일·분량·장면 연결·보스 박자 분석은 [SOUNDTRACK.md](SOUNDTRACK.md)에 정리했습니다.

BRASSBOUND는 멈춘 도시 위의 오래된 시계탑을 작은 수리공이 깨우는 픽셀 물리 어드벤처입니다. 아래 프롬프트의 음악 방향은 **기계 소리 자체가 악기인, 어둡고 묵직한 스팀펑크**입니다. 네 가지 제작 콘셉트는 하나의 거대한 기관이 **시동 → 정상 가동 → 과부하 → 안정**으로 바뀌는 흐름을 공유합니다.

주역은 **기어 이빨의 맞물림, 래칫의 걸림, 피스톤 타격, 체인의 당김, 플라이휠 맥박, 스프링 공명, 압력밸브의 쉭 소리와 주기적인 증기 분출**입니다. 각 기계의 반복 주기가 서로 맞물리며 곡의 박자와 구조를 만듭니다. 낮은 엔진음·서브베이스·산업 드론은 기계의 무게를 받쳐 주는 보조층입니다. 멜로디는 최소화하고, 피아노·현악·관현악이 앞에 나오지 않도록 합니다. 소리를 촘촘하게 쌓더라도 실제 갈고리·발걸음·장치 효과음을 들을 수 있는 자리를 남깁니다.

## 추가 곡을 만드는 순서

1. 음색의 기준으로 **탐험곡 제작안 「Iron Below」** 한 곡부터 시도합니다. **96 BPM, 4/4박자**는 이 추가곡 프롬프트의 목표값입니다. 현재 수록곡의 측정 템포를 뜻하지 않습니다.
2. Suno의 Custom 만들기에서 **Instrumental**을 켜고, 각 곡의 아래 영어 문장을 Styles에 넣습니다. 가사 칸은 비웁니다.
3. 기어·피스톤·체인 등 서로 다른 기계의 소리가 실제로 구분되고, 그 소리들이 리듬을 이루는 버전을 고릅니다. 피아노나 현악 선율이 앞에 나오면 공통 Exclude를 적용하고 다시 비교합니다. 탐험곡의 빠르기는 그대로 두고 기계음의 타격감·주기·밀도를 한 항목씩 조정합니다.
4. 탐험곡의 기계음 질감을 기준으로 처음 화면, 긴장 구간, 엔딩을 만듭니다. 네 프롬프트는 같은 기어·래칫·피스톤 계열의 소리와 반복 패턴을 요청합니다. 별도 생성만으로 실제 음색이나 패턴의 동일성이 보장되지는 않으므로 결과를 들어 보고 고릅니다.
5. MP3 또는 WAV로 내려받습니다. 게임의 음악 메뉴에서 일반 장면에 개인 파일을 넣어 미리 비교할 수 있습니다. 이 선택은 현재 브라우저에만 보관되며 다른 방문자에게 전송되지 않습니다. BOSS 슬롯은 공격 박자와 연결된 전용 음원을 유지합니다. 추가 곡을 정식 배포에 넣으려면 파일과 장면 연결을 함께 갱신합니다.

아래 BPM과 길이는 제작 의도입니다. 생성 결과의 실제 템포·길이·루프 이음새는 들어 보고 확인합니다. 루프를 요청하더라도 결과 파일의 앞뒤 무음과 연결 부분은 따로 검수해야 합니다. 현재 수록된 네 MP3는 첨부 원본 그대로 보존하며, 재생 gain만 조정합니다.

## 1. 탐험 — Iron Below

**추가 탐험곡 제작안 · 목표 2–3분 · 96 BPM / 4/4 · 기계의 정상 가동**

```text
Mechanical steampunk instrumental. THE MACHINES ARE THE INSTRUMENTS. BRASSBOUND — Iron Below. 96 BPM, strict 4/4. A heavy iron engine runs steadily inside a dark clocktower. Meshing gear teeth drive the subdivision; clicking ratchets, piston thumps, chains and flywheel pulses form repeating interlocking cycles. Short spring resonance and pressure-valve hiss answer rhythmic steam releases. Make these tactile mechanical sounds the main musical voices: dry metal, oily friction, aged iron and oxidized brass. Low engine rumble, restrained sub-bass and industrial drone provide support only. Minimal melody, dark resonance, deliberate forward motion. Begin with the mechanism working, vary one moving part at a time, and return to the same operating cycle for a loop-friendly ending. Controlled bass, softened treble and gaps for gameplay sounds. No piano, strings, orchestra, vocals, bright bells, cheerful tune or heroic trailer build.
```

**좋은 결과의 기준:** 시작부터 기어가 맞물리고 피스톤이 왕복하는 소리가 곡의 중심이어야 합니다. 반복해서 듣는 동안 기계가 일정하게 돌아가는 느낌이 유지되고, 작은 부품의 변화가 리듬의 변화를 만들어야 합니다. 소음의 종류와 박자가 분명하면서 실제 갈고리의 짧은 금속 소리도 들리는 버전을 고릅니다.

## 2. 처음 화면 — The Silent Engine

**추가 제목 화면 곡 제작안 · 목표 90초–2분 · 64 BPM / 4/4 · 엔진 시동**

```text
Mechanical steampunk instrumental. THE MACHINES ARE THE INSTRUMENTS. BRASSBOUND: The Silent Engine. 64 BPM, slow 4/4. A monumental iron engine starts inside a dark tower. A deep piston stroke triggers a ratchet catch; chains tighten, gear teeth engage and a heavy flywheel begins to turn. Arrange these startup sounds into sparse, interlocking cycles with space between impacts. Short spring resonance and pressure-valve hiss reveal smaller parts coming alive. Weight and scale come from the material, slow motion and the machine hall's dark resonance. Low engine rumble, restrained sub-bass and industrial drone stay underneath. Minimal melody. Establish the mechanism within ten seconds, settle into a slow working pulse and reconnect to the opening cycle for looping. Keep sharp metal and bass controlled. No piano, strings, orchestra, vocals, sparkling bells or heroic crescendo.
```

**좋은 결과의 기준:** 첫 피스톤과 래칫 소리만으로 거대한 기관의 무게가 느껴져야 합니다. 부품이 하나씩 걸리고 플라이휠이 돌기 시작하는 과정이 제목 화면의 장엄함을 만듭니다. 긴 무음이나 갑작스러운 과대 음량으로 시작하지 않는 버전을 고릅니다.

## 3. 긴장 구간 — The Brassworks

**추가 긴장 구간 곡 제작안 · 목표 2–3분 · 112 BPM / 4/4 · 과부하 기계**

```text
Mechanical steampunk instrumental. THE MACHINES ARE THE INSTRUMENTS. BRASSBOUND: The Brassworks. 112 BPM, firm 4/4. The iron engine is under heavy load. Dense gear-tooth patterns interlock with double piston strokes, rapid ratchet catches, straining chains and uneven flywheel pulses. Springs ring under tension; pressure-valve hiss and rhythmic steam releases answer the impacts. Every rhythmic voice is a distinct mechanical part. Build urgency through cycle density, friction and small slips that catch back into time. Low engine rumble, restrained sub-bass and a rough industrial drone support the machinery. Minimal melody, dark resonance, heavy dry impacts. Keep loudness close to the exploration track and leave gaps for gameplay signals. Develop repeated operating cycles, then return to the opening overloaded pattern for looping. No piano, strings, orchestra, vocals or heroic trailer drums.
```

**좋은 결과의 기준:** 탐험곡에서 듣던 기계가 더 큰 부하를 받아 빠듯하게 돌아가는 느낌입니다. 피스톤·래칫·체인의 반복 주기가 촘촘하게 맞물리고 밸브가 압력을 내보내야 합니다. 긴장감은 기계의 밀도·마찰·불규칙한 걸림에서 생기며, 플레이에 필요한 신호를 덮을 정도로 시끄러워지지 않아야 합니다.

## 4. 엔딩 — When the City Wakes

**추가 엔딩곡 제작안 · 목표 60–90초 · 68 BPM / 4/4 · 안정되는 기계**

현재 엔딩은 정식 수록곡 `tower.mp3`를 사용합니다. 이 프롬프트는 별도의 엔딩곡을 새로 만들고 싶을 때 참고하며, 게임에 `ending.mp3`가 포함되어 있거나 필요한 상태를 뜻하지 않습니다.

```text
Mechanical steampunk instrumental. THE MACHINES ARE THE INSTRUMENTS. BRASSBOUND: When the City Wakes. 68 BPM, measured 4/4. The repaired iron heart settles into stable operation as dim city lamps return. Gear teeth mesh evenly, the flywheel turns smoothly and piston strokes find a dependable interval. Chains ease, ratchets catch cleanly, and a pressure valve releases a long controlled breath of steam. Simplify the interlocking cycles while preserving dark iron-and-brass textures. Low engine rumble, restrained sub-bass and industrial drone support the mechanical heartbeat. Very little melody; relief comes from the machine running steadily. Shape a complete 60–90-second arc, ending with an even piston cycle, a low resonant tail and natural steam decay. No piano, strings, orchestra, bright pop melody, sparkling bells, cheerful celebration, vocals or heroic swell.
```

**좋은 결과의 기준:** 불빛이 돌아와도 철과 황동의 소리가 중심에 남아 있어야 합니다. 체인의 긴장과 밸브의 압력이 풀리고 피스톤이 안정적으로 반복되는 변화가 안도감을 만듭니다. 달콤한 선율이나 밝은 팝 후렴으로 바뀌지 않는 버전을 고르며, 마지막 엔진 공명과 증기의 잔향을 자연스럽게 남깁니다.

## 공통 Exclude

Advanced Options에 Exclude가 보이면 아래 내용을 넣습니다. 프롬프트의 원치 않는 요소 목록과 같은 역할입니다.

```text
vocals, lyrics, spoken words, choir, piano lead, strings, orchestral melody, cinematic string ostinato, celesta, music box, sparkling bells, glockenspiel, whimsical, cheerful, playful fairy-tale music, bright pop, sweet pop melody, uplifting major-key chorus, heroic trailer music, triumphant brass fanfare, bombastic trailer drums, oversized orchestral climax, EDM drops, trap hi-hats, distorted electric guitar, harsh high frequencies
```

## 현재 정식 음원과 장면 연결

아래는 위 프롬프트의 가상 출력 파일명이 아니라, 현재 배포에 들어 있는 실제 사용자 첨부 음원입니다.

| 배포 파일 | 장면 키 | 게임에서 들리는 곳 |
| --- | --- | --- |
| `music/tower.mp3` | `title` | 처음 화면 · 시계탑 입구 · 저울의 방 · 보스 격파 후와 엔딩 |
| `music/works.mp3` | `explore` | 진자의 회랑 · 운송로 · 주조소 |
| `music/pressure.mp3` | `tension` | 증기기관실 · 관측실 · 마지막 태엽 |
| `music/boss.mp3` | `boss` | 실제 보스전 「시계탑의 심장」 |

음악 마스터 크기는 기본 **32%**이며 효과음과 별도로 조절합니다. 네 곡은 측정 음량에 맞춘 고정 gain으로 재생하며 원본 MP3는 변경하지 않습니다. 일시정지하거나 탭을 숨기면 음악도 멈춥니다. 음소거 상태에서는 소리를 끄고 보스의 음악 시계는 계속 진행합니다.

`game-music.js`의 `BUNDLED_TRACKS`에 위 네 경로가 설정되어 있습니다. 개인적으로 넣은 일반 장면 음악은 해당 브라우저의 IndexedDB에 보관되며, 개인 선택을 해제하면 정식 수록곡으로 돌아옵니다. 사이트 데이터를 지우면 개인 선택도 지워집니다. 새로운 보스곡을 정식 배포에 사용하려면 음원 교체와 함께 공격에 사용할 박자표도 다시 만들어야 합니다.

## 설정 근거

- [Suno 공식 Instrumental 안내](https://suno.com/tools/instrumental-generator): Instrumental 켜기, Styles의 장르·분위기·악기 설명.
- [Suno 공식 Exclude 안내](https://help.suno.com/en/articles/3161921): Custom의 Advanced Options에서 원치 않는 요소 지정.

음악 콘셉트와 프롬프트는 BRASSBOUND를 위해 작성했습니다. 특정 작곡가나 기존 게임 음악을 재현하도록 요청하지 않습니다.
