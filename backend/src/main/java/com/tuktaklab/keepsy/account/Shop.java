package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.error.GlobalExceptionHandler.FieldViolation;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.FeatureKey.Access;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * 매장 (명세서 5장 shop). 로그인 · PIN 잠금, 매장 정보 · 영업시간, 설정값이 모두 이 테이블이라 account 패키지가 맡는다 (2026-11-24 팀 결정,
 * ARCHITECTURE 4장). 설정값 컬럼은 그 기능을 구현할 때 매핑한다. 매핑하지 않은 컬럼은 가입 때 V1의 DB 기본값으로 채워진다 (명세서 2장 공용/PIN
 * 기본값, FR-SET-02 · 03 · 04 · 06).
 */
@Entity
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Shop {

    /** 로그인 연속 실패 허용 횟수 (FR-ACC-02, C1) */
    public static final int LOGIN_MAX_FAILURES = 5;

    /** 로그인 잠금 시간 (FR-ACC-02, C1) */
    public static final Duration LOGIN_LOCK = Duration.ofMinutes(15);

    /**
     * PIN 누적 실패 허용 횟수 (성공해도 되돌리지 않음, F60). 매장 단위, 근무자 PIN과 잠긴 기능 PIN을 같이 센다 (FR-ACC-08 · 10, C22)
     */
    public static final int PIN_MAX_FAILURES = 5;

    /** PIN 입력 차단 시간 (FR-ACC-08, C22) */
    public static final Duration PIN_LOCK = Duration.ofMinutes(5);

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** 로그인 이메일, 전역 고유 */
    private String email;

    /** BCrypt (NFR-02) */
    private String passwordHash;

    private String name;

    /** 매장 연락처 (광고 표기, FR-CMP-04) */
    private String phone;

    /** 발신번호 (FR-SET-01) */
    private String senderNumber;

    /** 수신 거부 번호 (FR-SET-01) */
    private String unsubscribeNumber;

    // 요일별 영업시간 (FR-SET-01). 시작 · 종료가 모두 null이면 그 요일은 정기 휴무
    private LocalTime monOpenTime;
    private LocalTime monCloseTime;
    private LocalTime tueOpenTime;
    private LocalTime tueCloseTime;
    private LocalTime wedOpenTime;
    private LocalTime wedCloseTime;
    private LocalTime thuOpenTime;
    private LocalTime thuCloseTime;
    private LocalTime friOpenTime;
    private LocalTime friCloseTime;
    private LocalTime satOpenTime;
    private LocalTime satCloseTime;
    private LocalTime sunOpenTime;
    private LocalTime sunCloseTime;

    /** 잠금 전 연속 실패 횟수 (F14) */
    private int loginFailCount;

    /** 이 시각 전까지 로그인 · 비밀번호 재확인을 막는다 (F14) */
    private LocalDateTime loginLockedUntil;

    /** 차단 전 PIN 누적 실패 횟수. 성공해도 되돌리지 않는다 (F14 · F60) */
    private int pinFailCount;

    /** 이 시각 전까지 PIN 입력을 막는다 (F14) */
    private LocalDateTime pinLockedUntil;

    /** 이탈 신호 기간 상한(일) (FR-SET-03, C15, 기본 120) */
    private int churnSignalCapDays;

    /** 귀속 기간(일) (FR-SET-04, 기본 14) */
    private int attributionDays;

    /** 일 발송 한도(건) (FR-SET-04, B1, 기본 500) */
    private int dailySendLimit;

    /** 재발송 제한 기간(일). 0이면 제한 없음 (FR-SET-04, B2, 기본 7) */
    private int resendBlockDays;

    /** 보관 기간(년) 1~5 (FR-SET-06, D3, 기본 3) */
    private int retentionYears;

    /** 가상 발송 무작위 실패 비율 % (FR-CMP-10, FR-SET-04, 기본 0 F17) */
    private int virtualFailurePercent;

    /** 가상 단가(원). 화면에서 바꾸지 않는다 (FR-CMP-05, 기본 0) */
    private int virtualUnitPrice;

    /** PIN으로 잠근 기능 키, 쉼표로 이음 (명세서 5장 shop, FR-ACC-05). 권한 검사는 FeatureSettingsReader가 요청마다 읽는다 */
    private String pinLockedFeatures;

    /** 명세서 2장 기본값: PIN 6개 (V1 DB 기본값과 같음) */
    static final Set<FeatureKey> DEFAULT_PIN_LOCKED =
            EnumSet.of(
                    FeatureKey.CONTACT_FULL,
                    FeatureKey.CUSTOMER_EDIT,
                    FeatureKey.SALES_ANALYTICS,
                    FeatureKey.PAYMENT_EDIT,
                    FeatureKey.CAMPAIGN_VIEW,
                    FeatureKey.CAMPAIGN_SEND);

    // 카테고리 기본 주기(일). 메뉴 없는 가져온 방문의 예측에 쓴다 (FR-SET-02, E5, 기본값 C16)
    private int nailCycleMinDays;
    private int nailCycleMaxDays;
    private int lashCycleMinDays;
    private int lashCycleMaxDays;
    private int waxingCycleMinDays;
    private int waxingCycleMaxDays;
    private int semiPermanentCycleMinDays;
    private int semiPermanentCycleMaxDays;
    private int etcCycleMinDays;
    private int etcCycleMaxDays;

    /** 시술 카테고리, CONTRACTS 3장 순서 */
    public static final List<String> CATEGORIES =
            List.of("NAIL", "LASH", "WAXING", "SEMI_PERMANENT", "ETC");

    /** 켜 둔 매장 업종, 쉼표로 이음 (FR-SET-01, CONTRACTS 3절 「매장 업종」). 값은 {@link #CATEGORIES}와 같다 */
    private String industries;

    /** 켜 둔 매장 업종, {@link #CATEGORIES} 순서 */
    public List<String> industries() {
        List<String> on = Arrays.asList(industries.split(","));
        return CATEGORIES.stream().filter(on::contains).toList();
    }

    /**
     * 켜 둘 업종을 통째로 바꾼다. 끈 업종의 메뉴 · 방문 · 예측 · 캠페인은 건드리지 않는다 (화면에서만 숨김).
     *
     * @throws ApiException 비었거나, 같은 값이 두 번이거나, 시술 카테고리 5개 밖의 값이면 {@code invalid}
     */
    void changeIndustries(List<String> values) {
        if (values == null || values.isEmpty()) {
            throw fieldInvalid("industries", "업종을 하나 이상 켜 주세요");
        }
        if (values.stream().anyMatch(v -> v == null || !CATEGORIES.contains(v))
                || values.stream().distinct().count() != values.size()) {
            throw fieldInvalid("industries", "선택할 수 없는 업종입니다");
        }
        this.industries = String.join(",", CATEGORIES.stream().filter(values::contains).toList());
    }

    public record CategoryCycle(String category, int minDays, int maxDays) {}

    /** 카테고리 기본 주기 5개, {@link #CATEGORIES} 순서 */
    public List<CategoryCycle> categoryCycles() {
        return List.of(
                new CategoryCycle("NAIL", nailCycleMinDays, nailCycleMaxDays),
                new CategoryCycle("LASH", lashCycleMinDays, lashCycleMaxDays),
                new CategoryCycle("WAXING", waxingCycleMinDays, waxingCycleMaxDays),
                new CategoryCycle(
                        "SEMI_PERMANENT", semiPermanentCycleMinDays, semiPermanentCycleMaxDays),
                new CategoryCycle("ETC", etcCycleMinDays, etcCycleMaxDays));
    }

    /**
     * @return 값이 바뀌었으면 true (예측 재계산 대상, FR-SET-02)
     * @throws ApiException 모르는 카테고리이거나 {@code 1 ≤ minDays ≤ maxDays}가 아니면 {@code invalid}
     */
    boolean changeCategoryCycle(String category, int minDays, int maxDays) {
        if (minDays < 1 || minDays > maxDays) {
            throw new ApiException(ErrorCode.INVALID, "기본 주기는 1일 이상이고 최소가 최대보다 클 수 없습니다");
        }
        boolean changed =
                categoryCycles().stream()
                        .noneMatch(c ->
                                c.category().equals(category)
                                        && c.minDays() == minDays
                                        && c.maxDays() == maxDays);
        switch (category) {
            case "NAIL" -> {
                nailCycleMinDays = minDays;
                nailCycleMaxDays = maxDays;
            }
            case "LASH" -> {
                lashCycleMinDays = minDays;
                lashCycleMaxDays = maxDays;
            }
            case "WAXING" -> {
                waxingCycleMinDays = minDays;
                waxingCycleMaxDays = maxDays;
            }
            case "SEMI_PERMANENT" -> {
                semiPermanentCycleMinDays = minDays;
                semiPermanentCycleMaxDays = maxDays;
            }
            case "ETC" -> {
                etcCycleMinDays = minDays;
                etcCycleMaxDays = maxDays;
            }
            default -> throw new ApiException(ErrorCode.INVALID, "모르는 시술 카테고리입니다");
        }
        return changed;
    }

    /** 한 요일의 영업시간. 정기 휴무면 open · close가 null, 24시간 영업이면 00:00 · 00:00 (#537) */
    public record OpeningHours(DayOfWeek dayOfWeek, LocalTime open, LocalTime close) {
        public boolean allDay() {
            return LocalTime.MIDNIGHT.equals(open) && LocalTime.MIDNIGHT.equals(close);
        }
    }

    /** 월요일부터 일요일까지 7개 (CONTRACTS 6장 GET /api/shop, F20). 시작 · 종료 중 하나만 있으면 휴무로 본다 */
    public List<OpeningHours> openingHours() {
        LocalTime[][] times = {
            {monOpenTime, monCloseTime},
            {tueOpenTime, tueCloseTime},
            {wedOpenTime, wedCloseTime},
            {thuOpenTime, thuCloseTime},
            {friOpenTime, friCloseTime},
            {satOpenTime, satCloseTime},
            {sunOpenTime, sunCloseTime}
        };
        return Arrays.stream(DayOfWeek.values())
                .map(day -> {
                    LocalTime[] t = times[day.ordinal()];
                    return t[0] == null || t[1] == null
                            ? new OpeningHours(day, null, null)
                            : new OpeningHours(day, t[0], t[1]);
                })
                .toList();
    }

    /** 영업시간 시각 단위(분). 예약 시간 선택지와 같다 (F39) */
    static final int HOURS_UNIT_MINUTES = 30;

    /**
     * 매장 정보와 요일별 영업시간을 통째로 바꾼다 (FR-SET-01 · 07, F39). 하나라도 틀리면 아무것도 바꾸지 않는다. 번호 형식은 요청에서 검사한다.
     *
     * @param phone 비었으면 null로 저장 (senderNumber · unsubscribeNumber도 같음)
     * @param hours 요일 7개를 한 번씩. open · close 둘 다 null이면 정기 휴무
     * @throws ApiException 요일이 빠지거나 겹침, 하나만 null, 30분 단위가 아님, open ≥ close(24시간 영업 00:00 · 00:00은
     *     제외)이면 {@code invalid}
     */
    void changeInfo(
            String name,
            String phone,
            String senderNumber,
            String unsubscribeNumber,
            List<OpeningHours> hours) {
        if (hours.size() != DayOfWeek.values().length
                || hours.stream().map(OpeningHours::dayOfWeek).distinct().count()
                        != DayOfWeek.values().length
                || hours.stream().anyMatch(h -> h.dayOfWeek() == null)) {
            throw fieldInvalid("openingHours", "요일 7개를 한 번씩 보내 주세요");
        }
        for (OpeningHours h : hours) {
            String field = "openingHours." + h.dayOfWeek();
            if ((h.open() == null) != (h.close() == null)) {
                throw fieldInvalid(field, "시작 · 종료를 모두 넣거나 모두 비워 주세요 (정기 휴무)");
            }
            if (h.open() == null) {
                continue;
            }
            if (!onUnit(h.open()) || !onUnit(h.close())) {
                throw fieldInvalid(field, "영업시간은 30분 단위입니다");
            }
            if (!h.allDay() && !h.open().isBefore(h.close())) {
                throw fieldInvalid(field, "영업 시작은 종료보다 빨라야 합니다");
            }
        }
        this.name = name.strip();
        this.phone = blankToNull(phone);
        this.senderNumber = blankToNull(senderNumber);
        this.unsubscribeNumber = blankToNull(unsubscribeNumber);
        for (OpeningHours h : hours) {
            setHours(h.dayOfWeek(), h.open(), h.close());
        }
    }

    /**
     * 예약이 지금 영업시간 안에 시작부터 종료까지 드는지. 예약 가능 시간 계산과 같은 기준이다 (FR-RSV-04, F39)
     *
     * @return 정기 휴무 요일이거나, 날을 넘기거나, 영업시간 밖으로 나가면 false. 24시간 영업이면 자정(다음 날 00:00)까지 든다
     */
    boolean withinOpeningHours(LocalDateTime start, LocalDateTime end) {
        OpeningHours h = openingHours().get(start.getDayOfWeek().ordinal());
        if (h.open() == null) {
            return false;
        }
        LocalDate day = start.toLocalDate();
        LocalDateTime close = h.allDay() ? day.plusDays(1).atStartOfDay() : day.atTime(h.close());
        return !start.isBefore(day.atTime(h.open())) && !end.isAfter(close);
    }

    private void setHours(DayOfWeek day, LocalTime open, LocalTime close) {
        switch (day) {
            case MONDAY -> {
                monOpenTime = open;
                monCloseTime = close;
            }
            case TUESDAY -> {
                tueOpenTime = open;
                tueCloseTime = close;
            }
            case WEDNESDAY -> {
                wedOpenTime = open;
                wedCloseTime = close;
            }
            case THURSDAY -> {
                thuOpenTime = open;
                thuCloseTime = close;
            }
            case FRIDAY -> {
                friOpenTime = open;
                friCloseTime = close;
            }
            case SATURDAY -> {
                satOpenTime = open;
                satCloseTime = close;
            }
            case SUNDAY -> {
                sunOpenTime = open;
                sunCloseTime = close;
            }
        }
    }

    private static boolean onUnit(LocalTime t) {
        return t.getSecond() == 0 && t.getNano() == 0 && t.getMinute() % HOURS_UNIT_MINUTES == 0;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    /** 연락처 없이, 업종은 5개 모두 켠다 (기존 매장과 같은 시작값. 테스트 · 시드용) */
    static Shop create(String email, String passwordHash, String name) {
        return create(email, passwordHash, name, null, CATEGORIES);
    }

    /**
     * @param phone 매장 연락처 (F73). 형식은 가입 API가 검사한다. 비었으면 null로 저장
     * @throws ApiException 업종이 규칙을 어기면 {@code invalid} ({@link #changeIndustries})
     */
    static Shop create(
            String email, String passwordHash, String name, String phone, List<String> industries) {
        Shop shop = new Shop();
        shop.email = email;
        shop.passwordHash = passwordHash;
        shop.name = name;
        shop.phone = blankToNull(phone);
        shop.changeIndustries(industries);
        // 매핑한 칸은 INSERT에 모두 들어가 V1의 DB 기본값이 쓰이지 않으므로 같은 값을 넣는다 (FR-SET-02 · C16)
        shop.changeCategoryCycle("NAIL", 21, 28);
        shop.changeCategoryCycle("LASH", 30, 60);
        shop.changeCategoryCycle("WAXING", 28, 42);
        shop.changeCategoryCycle("SEMI_PERMANENT", 365, 730);
        shop.changeCategoryCycle("ETC", 28, 56);
        shop.pinLockedFeatures = join(DEFAULT_PIN_LOCKED);
        // 설정값 기본 (FR-SET-03 · 04 · 06, F17). V1 DB 기본값과 같다
        shop.changeSettings(new Settings(120, 14, 500, 7, 0, 3));
        return shop;
    }

    /** 매장 설정값 (FR-SET-03 · 04 · 06). 범위는 요청에서 검사한다 (F40) */
    public record Settings(
            int churnSignalCapDays,
            int attributionDays,
            int dailySendLimit,
            int resendBlockDays,
            int virtualFailurePercent,
            int retentionYears) {}

    public Settings settings() {
        return new Settings(
                churnSignalCapDays,
                attributionDays,
                dailySendLimit,
                resendBlockDays,
                virtualFailurePercent,
                retentionYears);
    }

    /** 통째로 바꾼다. 가상 단가는 화면에서 바꾸지 않아 여기 없다 (명세서 5장 shop) */
    void changeSettings(Settings s) {
        this.churnSignalCapDays = s.churnSignalCapDays();
        this.attributionDays = s.attributionDays();
        this.dailySendLimit = s.dailySendLimit();
        this.resendBlockDays = s.resendBlockDays();
        this.virtualFailurePercent = s.virtualFailurePercent();
        this.retentionYears = s.retentionYears();
    }

    /** PIN으로 잠근 기능 키 */
    Set<FeatureKey> lockedFeatures() {
        Set<FeatureKey> locked = EnumSet.noneOf(FeatureKey.class);
        Arrays.stream(pinLockedFeatures.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .forEach(s -> locked.add(FeatureKey.valueOf(s)));
        return locked;
    }

    /**
     * 보낸 키만 공용/PIN을 바꾼다 (FR-ACC-05, F38). 하나라도 틀리면 아무것도 바꾸지 않는다.
     *
     * @param changes 기능 키 이름 → {@code PUBLIC} | {@code PIN}
     * @throws ApiException 빈 값, 모르는 키 · 값, 고정 키를 다른 값으로, 토글 키에 {@code OWNER_PIN}이면 {@code invalid}
     */
    void changeFeatureLocks(Map<String, String> changes) {
        if (changes.isEmpty()) {
            throw fieldInvalid("features", "바꿀 기능을 보내 주세요");
        }
        Set<FeatureKey> locked = lockedFeatures();
        for (Map.Entry<String, String> e : changes.entrySet()) {
            String field = "features." + e.getKey();
            FeatureKey key =
                    parse(FeatureKey.class, e.getKey())
                            .orElseThrow(() -> fieldInvalid(field, "모르는 기능 키입니다"));
            Access value =
                    parse(Access.class, e.getValue())
                            .orElseThrow(() -> fieldInvalid(field, "PUBLIC 또는 PIN이어야 합니다"));
            if (key.fixed() != null) {
                if (value != key.fixed()) {
                    throw fieldInvalid(field, "고정 항목은 바꿀 수 없습니다");
                }
                continue;
            }
            switch (value) {
                case PUBLIC -> locked.remove(key);
                case PIN -> locked.add(key);
                default -> throw fieldInvalid(field, "PUBLIC 또는 PIN이어야 합니다");
            }
        }
        pinLockedFeatures = join(locked);
    }

    private static String join(Set<FeatureKey> keys) {
        return keys.stream().map(Enum::name).collect(Collectors.joining(","));
    }

    private static <E extends Enum<E>> Optional<E> parse(Class<E> type, String name) {
        return Arrays.stream(type.getEnumConstants())
                .filter(c -> c.name().equals(name))
                .findFirst();
    }

    private static ApiException fieldInvalid(String field, String reason) {
        return new ApiException(
                ErrorCode.INVALID, reason, List.of(new FieldViolation(field, reason)));
    }

    boolean isLoginLocked(LocalDateTime now) {
        return loginLockedUntil != null && now.isBefore(loginLockedUntil);
    }

    /** 비밀번호가 틀렸을 때. 5회째면 15분 잠그고 횟수를 처음부터 다시 센다 */
    void loginFailed(LocalDateTime now) {
        loginFailCount++;
        if (loginFailCount >= LOGIN_MAX_FAILURES) {
            loginLockedUntil = now.plus(LOGIN_LOCK);
            loginFailCount = 0;
        }
    }

    void loginSucceeded() {
        loginFailCount = 0;
        loginLockedUntil = null;
    }

    /** 비밀번호 재설정 (FR-ACC-06, F49). 잊어서 여러 번 틀려 잠긴 경우도 풀어 준다 */
    void resetPassword(String passwordHash) {
        this.passwordHash = passwordHash;
        loginSucceeded();
    }

    boolean isPinLocked(LocalDateTime now) {
        return pinLockedUntil != null && now.isBefore(pinLockedUntil);
    }

    /**
     * PIN이 틀렸을 때. 5회째면 5분 막고 횟수를 처음부터 다시 센다. 성공해도 횟수를 되돌리지 않는다: 자기 PIN 성공으로 원장 PIN 추측 횟수를 비우지 못하게
     * (F60, Keepsy #333)
     */
    void pinFailed(LocalDateTime now) {
        pinFailCount++;
        if (pinFailCount >= PIN_MAX_FAILURES) {
            pinLockedUntil = now.plus(PIN_LOCK);
            pinFailCount = 0;
        }
    }
}
