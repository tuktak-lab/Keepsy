package com.tuktaklab.keepsy.settings;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.error.GlobalExceptionHandler.FieldViolation;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import java.time.LocalDateTime;
import java.util.List;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * 매장의 시술 카테고리 (V14, Keepsy #536, FR-SET-02). 다른 테이블은 {@link #code}를 문자열로 들고 있다. 지우기는 숨김만 한다 (과거 기록의
 * 이름이 계속 보이도록).
 */
@Entity
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class ServiceCategory {

    /** 가입 때 만드는 기본 카테고리 5개와 기본 주기 (C16), CONTRACTS 3장 순서 */
    public record Default(String code, String name, int minDays, int maxDays) {}

    public static final List<Default> DEFAULTS =
            List.of(
                    new Default("NAIL", "네일", 21, 28),
                    new Default("LASH", "속눈썹", 30, 60),
                    new Default("WAXING", "왁싱", 28, 42),
                    new Default("SEMI_PERMANENT", "반영구", 365, 730),
                    new Default("ETC", "기타", 28, 56));

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long shopId;

    private String code;

    /** 비었으면 기본 카테고리 이름 (화면은 코드로 번역) */
    private String name;

    private int cycleMinDays;

    private int cycleMaxDays;

    /** 지웠거나 업종을 끈 시각 (F72) */
    private LocalDateTime deletedAt;

    static ServiceCategory create(long shopId, String code, String name, int minDays, int maxDays) {
        requireCycle(minDays, maxDays);
        ServiceCategory c = new ServiceCategory();
        c.shopId = shopId;
        c.code = code;
        c.name = name == null ? null : name.strip();
        c.cycleMinDays = minDays;
        c.cycleMaxDays = maxDays;
        return c;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    /** 사람이 읽는 이름. 이름을 바꾸지 않은 기본 카테고리는 한국어 기본 이름 (CSV · 메시지 변수 {최근시술}) */
    public String displayName() {
        if (name != null) {
            return name;
        }
        return DEFAULTS.stream()
                .filter(d -> d.code().equals(code))
                .map(Default::name)
                .findFirst()
                .orElse(code);
    }

    void rename(String name) {
        this.name = name.strip();
    }

    /**
     * @return 값이 바뀌었으면 true (예측 재계산 대상, FR-SET-02)
     */
    boolean changeCycle(int minDays, int maxDays) {
        requireCycle(minDays, maxDays);
        boolean changed = minDays != cycleMinDays || maxDays != cycleMaxDays;
        cycleMinDays = minDays;
        cycleMaxDays = maxDays;
        return changed;
    }

    void delete(LocalDateTime now) {
        if (deletedAt == null) {
            deletedAt = now;
        }
    }

    void restore() {
        deletedAt = null;
    }

    private static void requireCycle(int minDays, int maxDays) {
        if (minDays < 1 || minDays > maxDays) {
            String reason = "기본 주기는 1일 이상이고 최소가 최대보다 클 수 없습니다";
            throw new ApiException(
                    ErrorCode.INVALID, reason, List.of(new FieldViolation("cycleMinDays", reason)));
        }
    }
}
