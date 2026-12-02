package com.tuktaklab.keepsy.common.audit;

import com.tuktaklab.keepsy.common.security.FeatureGuard;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.FeatureKey.Access;
import com.tuktaklab.keepsy.common.security.ShopSession;
import jakarta.servlet.http.HttpSession;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.json.JsonMapper;

/**
 * 변경 이력 (Keepsy #577). 데이터를 바꾼 서비스 메서드 안에서, 변경과 <b>같은 트랜잭션</b>으로 한 줄 부른다. 변경이 롤백되면 이력도 남지 않는다.
 *
 * <pre>{@code
 * Map<String, Object> before = ChangeLogger.fields("name", c.getName(), "phone", ChangeLogger.masked(c.getPhone()));
 * c.change(...);
 * changeLogger.update(FeatureKey.CUSTOMER_EDIT, ChangeLogger.CUSTOMER, c.getId(), before, fields(...));
 * }</pre>
 *
 * <ul>
 *   <li>작업자는 그 API의 기능 키로 정한다: 잠긴 기능은 PIN 인증 스탭, 공용은 현재 근무자 ({@link FeatureGuard#actorStaffId}).
 *       프론트가 보낸 스탭 값은 쓰지 않는다
 *   <li>수정은 바뀐 필드만 before/after에 넣고, 바뀐 필드가 없으면 남기지 않는다
 *   <li>PIN · 비밀번호 · 토큰은 넘기지 않는다. 연락처는 {@link #masked}, 메모 같은 자유 텍스트 · PIN 변경은 {@link #redacted}로
 *       넘긴다
 *   <li>요청 밖(스케줄러 등)에서 불리면 남기지 않는다. 작업자 없는 기록({@code actor_type = SYSTEM})은 나중 확장용
 * </ul>
 */
@Component
@RequiredArgsConstructor
public class ChangeLogger {

    // 대상 유형
    public static final String CUSTOMER = "CUSTOMER";
    public static final String RESERVATION = "RESERVATION";
    public static final String VISIT = "VISIT";
    public static final String PAYMENT = "PAYMENT";
    public static final String STAFF = "STAFF";
    public static final String SHOP_SETTINGS = "SHOP_SETTINGS";
    public static final String SHOP = "SHOP";
    public static final String FEATURE_LOCK = "FEATURE_LOCK";
    public static final String DAY_OFF = "DAY_OFF";
    public static final String SERVICE_CATEGORY = "SERVICE_CATEGORY";
    public static final String SERVICE_MENU = "SERVICE_MENU";
    public static final String CATEGORY_CYCLE = "CATEGORY_CYCLE";

    /** 자유 텍스트 · PIN처럼 값을 남기지 않는 필드에 들어가는 표시. 화면이 「변경됨」으로 바꿔 보여 준다 */
    public static final String CHANGED = "__CHANGED__";

    /** 보관 기간 (access_log와 같게, #577 「적용한 결정」) */
    static final int RETENTION_YEARS = 2;

    public enum Action {
        CREATE,
        UPDATE,
        DELETE,
        CANCEL,
        NO_SHOW,
        COMPLETE,
        IMPORT
    }

    private final JdbcTemplate jdbc;
    private final ShopSession shopSession;
    private final FeatureGuard featureGuard;
    private final JsonMapper json;
    private final Clock clock;

    /** 등록: 변경 전 없음. after는 등록한 값 */
    public void create(FeatureKey feature, String targetType, Long targetId, Map<String, ?> after) {
        record(feature, targetType, targetId, Action.CREATE, null, after);
    }

    /** 수정: 바뀐 필드만 남긴다. 바뀐 필드가 없으면 남기지 않는다 */
    public void update(
            FeatureKey feature,
            String targetType,
            Long targetId,
            Map<String, ?> before,
            Map<String, ?> after) {
        record(feature, targetType, targetId, Action.UPDATE, before, after);
    }

    /** 삭제 · 파기: 변경 후 없음. before는 지운 값의 요약 */
    public void delete(
            FeatureKey feature, String targetType, Long targetId, Map<String, ?> before) {
        record(feature, targetType, targetId, Action.DELETE, before, null);
    }

    /**
     * 한 줄 남긴다. before와 after가 둘 다 있으면 바뀐 필드만 남기고, 바뀐 필드가 없으면 아무것도 남기지 않는다.
     *
     * @param feature 그 API의 기능 키 ({@code @RequireFeature}와 같은 값). 작업자 · 접근 수준을 정한다
     */
    public void record(
            FeatureKey feature,
            String targetType,
            Long targetId,
            Action action,
            Map<String, ?> before,
            Map<String, ?> after) {
        HttpSession session = currentSession();
        Long shopId = shopSession.shopId();
        if (session == null || shopId == null) {
            return;
        }
        Map<String, Object> b = before == null ? null : new LinkedHashMap<>(before);
        Map<String, Object> a = after == null ? null : new LinkedHashMap<>(after);
        if (b != null && a != null) {
            keepChanged(b, a);
            if (b.isEmpty() && a.isEmpty()) {
                return;
            }
        }
        Long staffId = featureGuard.actorStaffId(session, feature);
        Access access = featureGuard.accessByFeature(shopId).get(feature);
        jdbc.update(
                "INSERT INTO change_log (shop_id, staff_id, staff_name, actor_type, access,"
                        + " target_type, target_id, action, before_json, after_json, changed_at)"
                        + " VALUES (?, ?, ?, 'STAFF', ?, ?, ?, ?, ?, ?, ?)",
                shopId,
                staffId,
                staffName(shopId, staffId),
                access == null ? null : access.name(),
                targetType,
                targetId,
                action.name(),
                toJson(b),
                toJson(a),
                LocalDateTime.now(clock));
    }

    /** 2년 지난 행을 매일 새벽에 지운다 (access_log와 같은 방식) */
    @Scheduled(cron = "0 35 3 * * *", zone = "Asia/Seoul")
    public void purgeExpired() {
        jdbc.update(
                "DELETE FROM change_log WHERE changed_at < ?",
                LocalDateTime.now(clock).minusYears(RETENTION_YEARS));
    }

    /** 이름 · 값을 번갈아 받아 순서를 지킨 맵을 만든다. null 값도 넣는다 (Map.of는 null을 못 받음) */
    public static Map<String, Object> fields(Object... nameValues) {
        if (nameValues.length % 2 != 0) {
            throw new IllegalArgumentException("이름과 값이 짝이 맞지 않습니다");
        }
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < nameValues.length; i += 2) {
            map.put((String) nameValues[i], nameValues[i + 1]);
        }
        return map;
    }

    /** 연락처: 원래 값으로 비교하고 {@code 010-****-1234}로 남긴다 */
    public static Sensitive masked(String phone) {
        return new Sensitive(phone, maskPhone(phone));
    }

    /** 자유 텍스트 · PIN: 원래 값으로 비교하고 「변경됨」({@link #CHANGED})만 남긴다. 값이 없으면 null */
    public static Sensitive redacted(Object value) {
        return new Sensitive(value, value == null ? null : CHANGED);
    }

    /** 비교는 원래 값, 저장은 표시 값으로 하는 필드 값 */
    public record Sensitive(Object raw, Object display) {

        @Override
        public boolean equals(Object o) {
            return o instanceof Sensitive s && Objects.equals(raw, s.raw);
        }

        @Override
        public int hashCode() {
            return Objects.hashCode(raw);
        }

        @Override
        public String toString() {
            return String.valueOf(display);
        }
    }

    static String maskPhone(String phone) {
        if (phone == null) {
            return null;
        }
        String digits = phone.replace("-", "");
        if (digits.length() < 8) {
            return "****";
        }
        return digits.substring(0, 3) + "-****-" + digits.substring(digits.length() - 4);
    }

    /** 두 맵에서 값이 같은 필드를 뺀다. 한쪽에만 있는 필드는 남긴다 */
    private static void keepChanged(Map<String, Object> before, Map<String, Object> after) {
        for (String key : List.copyOf(before.keySet())) {
            if (after.containsKey(key) && Objects.equals(before.get(key), after.get(key))) {
                before.remove(key);
                after.remove(key);
            }
        }
    }

    private String toJson(Map<String, Object> map) {
        if (map == null) {
            return null;
        }
        Map<String, Object> plain = new LinkedHashMap<>();
        map.forEach((k, v) -> plain.put(k, v instanceof Sensitive s ? s.display() : v));
        return json.writeValueAsString(plain);
    }

    private String staffName(long shopId, Long staffId) {
        if (staffId == null) {
            return null;
        }
        List<String> names =
                jdbc.queryForList(
                        "SELECT name FROM staff WHERE id = ? AND shop_id = ?",
                        String.class,
                        staffId,
                        shopId);
        return names.isEmpty() ? null : names.get(0);
    }

    private static HttpSession currentSession() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        return attrs instanceof ServletRequestAttributes s
                ? s.getRequest().getSession(false)
                : null;
    }
}
