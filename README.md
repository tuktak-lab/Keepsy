<div align="center">

<img src="frontend/src/assets/images/keepsy-logo.png" alt="Keepsy" width="360" />

### 고객의 취향 · 사진 · 메모를 잘 간직하는 뷰티샵 CRM

**기록 → 분석 → 재방문.** 흩어진 고객 기록을 한 화면에 모으고, 다시 올 때가 된 고객을 놓치지 않게 합니다.

[![CI](https://github.com/tuktak-lab/Keepsy/actions/workflows/ci.yml/badge.svg)](https://github.com/tuktak-lab/Keepsy/actions/workflows/ci.yml)
![Java](https://img.shields.io/badge/Java-21-007396?logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring_Boot-4.2.0-6DB33F?logo=springboot&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1?logo=mysql&logoColor=white)

[기획 · 설계 문서](https://github.com/tuktak-lab/docs) · [개발 가이드](https://github.com/tuktak-lab/docs/blob/main/docs/DEVELOPMENT.md) · [API 계약](https://github.com/tuktak-lab/docs/blob/main/docs/CONTRACTS.md)

</div>

> **🔑 로컬 테스트 계정 (모의 데이터, 데모 DB `keepsy_demo` 전용)**
>
> 매장 로그인 `demo@example.com` / `keepsy-demo-1234` · 원장 PIN `1111` · 스탭 PIN `2222` `3333` `4444` `5555`
>
> 계정은 데모 시드를 넣어야 생깁니다 (아래 「로컬 실행」 4번). 시드 스탭은 「잠긴 기능 사용 허용」이 꺼져 있습니다.

---

## Keepsy는

네일 · 속눈썹 · 왁싱 · 반영구 시술을 하는 **직원 2명 이상 뷰티샵**을 위한 고객관리 웹 서비스입니다. 이름은 고객의 취향 · 사진 · 메모를 "잘 간직한다(keep)"는 뜻이에요.

뷰티샵의 고객 정보는 인스타그램(포트폴리오), 카카오톡(상담), 네이버(예약)에 흩어져 있고, 직원이 많을수록 각자의 기억에만 남습니다. 그러다 보니 다시 올 때가 된 고객을 놓치게 되죠. Keepsy는 이 문제를 이렇게 풉니다.

```mermaid
flowchart LR
    A["📝 기록<br/>예약 · 결제 시 방문 자동 생성<br/>시술 사진 · 취향 · 상담 메모"] --> B["🔮 분석<br/>고객별 다음 방문 기간 예측<br/>주기 도래 · 이탈 신호 분류"]
    B --> C["💌 제안 · 검토<br/>대상 고객과 다음 액션<br/>수신 동의 · 야간 발송 필터"]
    C --> D["📨 발송<br/>개인화 문자 (가상 발송)<br/>(광고) · 수신거부 자동 삽입"]
    D --> E["📈 추적<br/>재예약 · 재방문 · 연결 매출<br/>대조군 비교"]
    E -. 결과를 다음 제안에 반영 .-> C
```

## 핵심 기능

| | 기능 | 하는 일 |
| --- | --- | --- |
| 📖 | **고객 히스토리북** | 방문 리듬 타임라인, 취향 프로필, 시술 사진, 상담 메모, 주의사항을 고객 한 명 기준으로 모아 봅니다 |
| 🔮 | **재방문 기간 예측** | 고객별 방문 간격과 시술별 유지 기간으로 "다음 방문까지 약 3~4주"처럼 기간으로 예측하고, 주기 도래 · 이탈 신호 · 장기 미방문으로 나눠 우선순위대로 보여 줍니다 |
| 📅 | **예약 · 시술 마감 카드** | 스탭별 주간 캘린더로 예약을 잡고, 마감 카드 한 번 저장으로 결제 · 방문 기록 · 예약 완료가 함께 처리됩니다 |
| 💌 | **검토 후 발송 캠페인** | 대상 선정 → 템플릿 개인화 → 검토 체크 → 발송. 수신 동의 고객만, 검토 전에는 발송할 수 없고, 대조군을 둘 수 있습니다 |
| 📈 | **성과 분석** | 발송 · 도달 · 재예약 · 재방문 전환 퍼널, 연결 매출, 대조군 비교, 예측 정확도 |
| 🔍 | **기능 검색** | 메뉴 위치를 몰라도 "고객 등록", "매출"을 입력하면 그 기능으로 바로 이동 (`/` · `Ctrl+K`) |
| 🔐 | **PIN 근무자 전환 · 기능 잠금** | 매장 PC 한 대를 함께 쓰도록 POS처럼 PIN으로 근무자를 바꾸고, 매출 · 고객 관리 같은 민감한 기능은 원장이 PIN으로 잠급니다 |
| 🌏 | **관리자 화면 한국어 · 영어** | 외국인 직원을 위한 화면 언어 전환 |

> 모든 데이터는 **모의 데이터**이고, 문자는 실제로 보내지 않고 **가상 발송기 · 가상 휴대폰**으로 확인합니다. 배포 없이 로컬에서 실행합니다.

## 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| Backend | Java 21 · Spring Boot 4.2.0 (Web, Security 세션, Data JPA, Validation) · Gradle · Flyway · Lombok · Spotless |
| Frontend | Next.js 16 정적 빌드(`output: 'export'`) · React 19 · TypeScript (strict) · driver.js |
| DB | MySQL 8.4 (Docker Compose: 개발 · 테스트 · 데모 DB 분리) |
| CI | GitHub Actions: `backend`(테스트 · 빌드 · Spotless) · `frontend`(lint · test · build) 둘 다 통과해야 머지 |

## 구성

```text
backend/        Spring Boot 4.2.0 · Java 21 · Gradle (패키지 com.tuktaklab.keepsy)
frontend/       Next.js 16 정적 빌드 · React 19 · Node 24 (데모 Keepsy-design@6ac161c에서 전환, #119). 백엔드 API와 연동
compose.yaml    로컬 MySQL 8.4: 개발 3306 · 테스트 3307(profile test) · 데모 3308(profile demo)
.env.example    환경 변수 이름. 복사해서 .env를 만들고 값을 채웁니다 (.env는 커밋 금지)
```

기획 · 결정 · 설계 문서는 [tuktak-lab/docs](https://github.com/tuktak-lab/docs)에 있고, 이 저장소에는 두지 않습니다.

## 로컬 실행

docs 저장소를 이 저장소와 같은 상위 폴더에 `docs`라는 이름으로 클론해 두면(`../docs`) 문서 경로가 그대로 맞습니다.

1. `.env.example`을 복사해 `.env`를 만들고 값을 채웁니다.
2. 실행 명령과 순서는 docs 저장소 [`docs/DEVELOPMENT.md` 6장 「실행 명령」](https://github.com/tuktak-lab/docs/blob/main/docs/DEVELOPMENT.md)을 따릅니다. "확인됨"으로 표시된 명령만 검증된 것입니다.
3. 백엔드 테스트(`./gradlew test` · `build`)는 개발 DB가 아니라 테스트 전용 DB(`127.0.0.1:3307`, 데이터는 메모리)에 붙습니다. 먼저 저장소 루트에서 `docker compose --profile test up -d --wait mysql-test`로 띄웁니다. 테스트 DB가 없거나 DB 이름이 `_test`로 끝나지 않으면 테스트가 바로 실패합니다. 백엔드 · MySQL · 프론트 개발 서버는 이 PC(`127.0.0.1`)에서만 열립니다 (결정 F64).
4. 시연 · 성능 점검용 시드(C17)는 개발 DB가 아니라 데모 전용 DB(`127.0.0.1:3308`, `keepsy_demo`)에 넣습니다. `docker compose --profile demo up -d --wait mysql-demo` 후 `backend/`에서 `./gradlew seedDemo -Pseed.scale=perf -Pseed.until=<시연일>`(규모 `small` · `demo` · `perf`, 고정 난수 `-Pseed.random=…`, 다시 만들기 `-Pseed.recreate=true`). 백엔드를 데모 DB로 띄우려면 `MYSQL_PORT=3308 MYSQL_DATABASE=keepsy_demo MYSQL_USER=keepsy_demo MYSQL_PASSWORD=keepsy-demo ./gradlew bootRun` (로컬 시연 컨테이너용 임시 값). 데모 매장 로그인은 `demo@example.com` / `keepsy-demo-1234`, 원장 PIN `1111` (모의 데이터). 발표용 데모 DB를 두고 리허설 날짜용 시드를 따로 넣는 방법은 DEVELOPMENT 6장 「리허설용 DB」.
5. 프론트 검사는 `frontend/`에서 CI와 같이 `npm run lint` · `npm test` · `npm run build`를 돌립니다. `npm run typecheck`는 `build`나 `dev`를 한 번 돌린 뒤에 실행합니다. 로컬 build가 옛 화면 경로를 찾다 실패하면 남은 `frontend/.next/`를 지웁니다 (DEVELOPMENT 6장 「로컬 산출물 문제」).

열리는 순서: 개발 DB → 백엔드(`127.0.0.1:8080`) → 프론트 개발 서버(`127.0.0.1:3000`) → 브라우저에서 `http://127.0.0.1:3000`.

## 협업

- 주요 기능은 이슈 → 브랜치(`<type>/<이슈번호>-<짧은-설명>`) → PR, 소규모 수정은 이슈 없이 브랜치(`<type>/<짧은-설명>`) → PR로 진행합니다. 규칙 전체는 [DEVELOPMENT 2장 「Git 전략」](https://github.com/tuktak-lab/docs/blob/main/docs/DEVELOPMENT.md).
- 이슈 · PR 템플릿, 라벨, 리뷰 담당(CODEOWNERS): [.github/](./.github/)
- CodeRabbit은 자동 리뷰를 꺼 두었습니다. 필요할 때 PR 댓글에 `@coderabbitai review`를 적어 부릅니다 ([.coderabbit.yaml](./.coderabbit.yaml)).
- Claude Code로 작업할 때의 원칙: [CLAUDE.md](./CLAUDE.md)

<div align="center">

<sub>Made with 🔨 by <b>뚝딱랩 (tuktak-lab)</b> · 을지대 X 원티드 포텐업 서비스 개발</sub>

</div>
