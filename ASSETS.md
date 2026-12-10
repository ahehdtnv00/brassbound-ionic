# BRASSBOUND · 시각 재료와 라이선스

이 게임은 **강서준/Joy K · Ionic Studio**의 시계탑 세계를 위해 별도로 제작한 픽셀 아트를 사용합니다. 아래 아홉 이미지는 내장 이미지 생성기로 제작한 결과물입니다. 실물 촬영 사진이나 다른 게임에서 추출한 리소스가 아닙니다.

## 배포 이미지

| 파일 | 크기·형식 | 게임에서의 용도 |
| --- | --- | --- |
| `assets/cover.png` | 1672×941, RGB PNG | 타이틀 화면과 Open Graph 공유 표지 |
| `assets/tower-interior.png` | 1672×941, RGB PNG | 시계탑 내부의 기계·석조 공간 배경 |
| `assets/tower-roof.png` | 1672×941, RGB PNG | 높은 시계탑과 도시가 보이는 외부 배경 |
| `assets/repairer-atlas.png` | 1774×887, RGBA PNG | 같은 수리공의 여덟 동작, 4열×2행 |
| `assets/objects-atlas.png` | 1448×1086, RGBA PNG | 열두 가지 장치·아이템, 4열×3행 |
| `assets/mechanisms-atlas.png` | 1774×887, RGBA PNG | 새 기계 여덟 종류, 4열×2행 |
| `assets/boss-atlas.png` | 1774×887, RGBA PNG | 봉인기관 외피의 여덟 부품, 4열×2행 |
| `assets/heart-atlas.png` | 1774×887, RGBA PNG | 초침의 네 자세·날개·진자·잔해·분리 판금, 4열×2행 |
| `assets/enemies-atlas.png` | 1254×1254, RGBA PNG | 지상 경비·드론·포탑의 네 상태와 두 중간 보스의 자세, 4열×4행 |

캐릭터와 사물 시트에는 실제 알파 채널이 있습니다. 프레임마다 잘라낼 영역과 불투명한 내용의 범위는 `assets/repairer-atlas.json` , `assets/objects-atlas.json`, `assets/mechanisms-atlas.json`, `assets/boss-atlas.json`, `assets/heart-atlas.json`, `assets/enemies-atlas.json`에 기록했습니다. 이 자료는 각각의 프레임을 정렬하고 배경을 함께 잘라 그리지 않도록 사용합니다.

### 캐릭터 아틀라스

위쪽 행부터 왼쪽에서 오른쪽 순서입니다.

1. 서 있기
2. 달리기 — 한쪽 다리 접촉
3. 달리기 — 통과 자세
4. 달리기 — 반대쪽 다리 접촉
5. 달리기 — 반대 통과 자세
6. 점프
7. 낙하
8. 자석 건틀릿을 뻗어 갈고리 잡기

캐릭터는 낡은 붉은 작업 코트, 짧은 목도리, 황동 단안 헬멧, 어두운 바지와 작업화를 공유합니다. 여덟 명의 서로 다른 캐릭터가 아니라 한 수리공의 동작 시트입니다.

### 사물 아틀라스

| 행 | 왼쪽부터 네 개의 프레임 |
| --- | --- |
| 첫째 행 | 금속 상자, 목재 상자, 황동 자석 고리, 에너지 코어 |
| 둘째 행 | 압력판, 관문 프레임, 톱날, 긴 철제 보 |
| 셋째 행 | 체크포인트 랜턴, 큰 황동 기어, 갈고리, 수리공 작업대 |

시트에 포함된 모든 물체가 반드시 모든 구역에 등장하는 것은 아닙니다. 일부는 세계의 장식이나 이후 구역 구성에 사용할 수 있는 제작용 재료입니다. 지형의 충돌 형태, 줄·사슬, 장치의 상태 변화는 게임 코드가 별도로 처리합니다.

### 확장판 기계 아틀라스

| 행 | 왼쪽부터 네 개의 프레임 |
| --- | --- |
| 첫째 행 | 컨베이어, 승강기, 레버, 증기 노즐 |
| 둘째 행 | 균열 발판, 압력계, 체크포인트 표지, 다리 지지대 |

새 기계의 프롬프트와 생성 원본은 [source-assets/MECHANISMS-PROMPTS.md](source-assets/MECHANISMS-PROMPTS.md)에 기록했습니다. 벨트 트레드와 승강기 케이블, 레버의 상태, 균열 진행과 증기 압력은 실제 물리 스냅샷을 따라 그립니다.

### 태엽기관 보스 아틀라스

본체, 닫힌 코어, 열린 코어, 피스톤 헤드, 샤프트, 장갑 셔터, 회전 기어, 파편을 따로 그렸습니다. 셔터는 개방 상태를 따라 이동하고, 피스톤의 타격 면은 실제 강체와 일치합니다. 프롬프트는 [source-assets/BOSS-PROMPTS.md](source-assets/BOSS-PROMPTS.md)에 보관했습니다.

### v3 통제핵과 경비 기계

초침은 외피와 구별되는 길쭉한 진자 실루엣, 접고 펴는 시계 눈금 날개, 노출 코어를 가집니다. 닫힘·전개·급강하·코어 노출 자세와 별도 날개·진자·잔해·외피 판금을 사용합니다. 하단의 분리 부품은 탈피와 격파 표현에 연결합니다.

적 시트는 첫 세 행에 지상 경비, 드론, 포탑의 대기·공격·노출·정지 모습을 담았습니다. 마지막 행은 운송감독관의 두 자세와 관측관의 두 자세입니다. 각 프레임은 실제 상태에 따라 선택하고, 조준선·공격 범위·반사탄 궤적은 물리 상태를 그대로 읽어 코드로 그립니다.

이 두 원본의 생성 지시와 저장 기록은 [source-assets/V3-COMBAT-PROMPTS.md](source-assets/V3-COMBAT-PROMPTS.md)에 있습니다. 원본 알파 채널을 보존했고, 메타데이터의 크롭 범위로 게임 안에 배치합니다.

## 보존한 생성 원본

원본은 아래 경로에 보관합니다.

- `source-assets/cover-original.png`
- `source-assets/tower-interior-original.png`
- `source-assets/tower-roof-original.png`
- `source-assets/repairer-atlas-original.png`
- `source-assets/objects-atlas-original.png`
- `source-assets/mechanisms-atlas-original.png`
- `source-assets/boss-atlas-original.png`
- `source-assets/heart-atlas-original.png`
- `source-assets/enemies-atlas-original.png`

캐릭터·사물의 최종 생성 프롬프트와 제작 조건은 [source-assets/ART-PROMPTS.md](source-assets/ART-PROMPTS.md), 타이틀 아트의 최종 프롬프트는 [source-assets/COVER-PROMPT.md](source-assets/COVER-PROMPT.md)에 기록했습니다. 전체 미술 방향은 [ART_DIRECTION.md](ART_DIRECTION.md)를 참고하세요.

두 시계탑 배경의 최종 생성 프롬프트는 [source-assets/ENVIRONMENT-PROMPTS.md](source-assets/ENVIRONMENT-PROMPTS.md)에 기록했습니다.

이 이미지의 화풍은 오래된 황동, 짙은 건메탈, 빛바랜 붉은 코트, 제한적인 청록 신호색을 중심으로 통일했습니다. 생성 이미지를 직접 촬영한 사진이나 사람이 픽셀 하나하나를 수작업으로 찍은 원본이라고 소개하지 않습니다.

## 실행 중 생성하는 표현

자석 줄과 사슬의 위치, 강체의 회전, 압력판과 문의 움직임, 불꽃과 먼지, 카메라 이동은 코드로 처리합니다. `game-audio.js`에서 접촉·갈고리·렌치·반사·대시·외피 파열·관문·승리 효과음을 합성합니다. 소리는 사용자 조작으로 오디오가 활성화된 뒤 재생됩니다.

정식 배경음악 네 곡은 강서준/Joy K님이 Suno로 제작해 제공했습니다. 사용자 원본 MP3를 `music/`에 그대로 포함했으며, 파일 대응과 신호 분석은 [SOUNDTRACK.md](SOUNDTRACK.md)에 기록했습니다. 장면 전환·개인 음악·음악 시계는 `game-music.js`가 처리합니다. [SUNO-PROMPTS.md](SUNO-PROMPTS.md)는 추가 곡 제작을 위한 참고 지시서입니다.

## 외부 코드와 글꼴

### Matter.js

- 버전: **0.20.0**
- 제작: Liam Brummitt 및 기여자
- 저장소: <https://github.com/liabru/matter-js>
- 라이선스: MIT
- 실행 파일: `vendor/matter.min.js`
- 배포 라이선스: [vendor/MATTER-LICENSE.txt](vendor/MATTER-LICENSE.txt)

브라우저 실행 파일과 Node.js 테스트 의존성이 같은 버전을 사용합니다. 저작권 고지와 라이선스 전문을 배포물에 포함했습니다.

### 로컬 서체

게임에는 `studio-serif.woff`를 포함합니다. 서체의 내부 가족 이름은 **StudioSerif**, 스타일은 **Regular**입니다. 관련 Noto CJK 저작권·라이선스 고지는 [FONT-LICENSE.txt](FONT-LICENSE.txt)에 함께 보관했습니다.

## 공유 표지

대표 이미지는 `assets/cover.png`입니다. 공개 배포 시 `og:image`와 Twitter large-image 카드가 이 이미지의 **공개 절대 URL**을 가리켜야 합니다. 작품 소개 등록에는 게임의 플레이 URL을 작품 링크 칸에 넣습니다. 생성 원본의 작업 경로나 비공개 미리보기 주소를 공유 카드 주소로 사용하지 않습니다.

## v4 소재 효과음

[Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds), Kenney, CC0 1.0. 공식 ZIP에 동봉된 라이선스를 `sfx/KENNEY-LICENSE.txt`에 포함했습니다. 선택한 18개 원본 OGG를 mono 22050Hz, 16-bit PCM WAV로 디코딩해 `sfx/`에서 제공합니다. 소리별 원본 경로·길이·변환 기록은 `sfx/attribution.json`에 있습니다. 직접 만든 합성 기계음과 함께 사용합니다.

v4의 배관·보상 보관함·회로·파열·접지판은 기존 아틀라스와 코드 도형을 실제 상태에 맞추어 조합합니다. 새로운 외부 이미지 팩은 추가하지 않았습니다.

## v4.2 열린 토관

`assets/service-pipe.png`는 이 게임을 위해 내장 이미지 생성기로 새로 만든 투명 픽셀 그림입니다. 청록 강철 몸체, 닳은 황동 테두리와 어두운 내부를 표현합니다. 원본 RGBA는 그대로 보존하고, `assets/service-pipe.json`의 영역·입구 위치를 사용해 실제 충돌 크기에 맞춰 그립니다. 캐릭터를 관 속으로 가리는 순서와 입출구 동작은 게임 코드가 처리합니다. 최종 프롬프트와 파일 기록은 [source-assets/SERVICE-PIPE-PROMPT.md](source-assets/SERVICE-PIPE-PROMPT.md)에 있습니다.

## v4.3 운송감독관

`assets/warden-rig.png`는 이 게임을 위해 새로 생성한 투명 부품 원화입니다. 같은 캐릭터의 닫힌 몸통·열린 몸통·유압 팔·윗다리·아랫다리와 발·정지한 잔해를 포함합니다. 원본 이미지를 그대로 보존하고, `assets/warden-rig.json`의 부착점을 사용해 실제 상판·발바닥·포구 위치에 맞추어 조립합니다. 걷기와 사격 반동은 실제 이동 및 발사 이벤트를 따르며 장갑 노출은 실제 취약 상태를 따릅니다. 생성 프롬프트와 제작 기록은 [source-assets/WARDEN-ART-PROMPT.md](source-assets/WARDEN-ART-PROMPT.md)에 있습니다.
