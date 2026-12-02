package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.common.security.FeatureGuard;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.FeatureKey.Access;
import com.tuktaklab.keepsy.common.security.ShopScope;
import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.common.time.TimeConfig;
import jakarta.servlet.http.HttpSession;
import java.time.Clock;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 세션 조회 (FR-ACC-08 · 10, CONTRACTS 6장). 세션 값을 읽기만 하고 PIN 만료를 연장하지 않는다 (연장은 [연장] API로만, F82). */
@Service
@RequiredArgsConstructor
public class SessionQueryService {

    private final ShopSession shopSession;
    private final ShopRepository shopRepository;
    private final StaffRepository staffRepository;
    private final FeatureGuard featureGuard;
    private final Clock clock;

    public record StaffRef(long id, String name) {}

    /** PIN 인증 스탭. {@code owner}로 화면이 원장 PIN 잠금 영역을 열지 정한다 (Keepsy #572) */
    public record PinStaffRef(long id, String name, boolean owner) {}

    public record SessionView(
            long shopId,
            String shopName,
            StaffRef currentStaff,
            PinStaffRef pinStaff,
            OffsetDateTime pinExpiresAt,
            Map<FeatureKey, Access> features) {}

    @Transactional(readOnly = true)
    public SessionView current(HttpSession session) {
        long shopId = shopSession.shopId();
        Shop shop = ShopScope.orNotFound(shopRepository.findById(shopId));

        LocalDateTime pinExpiresAt = shopSession.pinExpiresAt(session);
        boolean pinValid = pinExpiresAt != null && pinExpiresAt.isAfter(LocalDateTime.now(clock));
        PinStaffRef pinStaff = pinValid ? pinStaff(shopId, shopSession.pinStaffId(session)) : null;

        return new SessionView(
                shopId,
                shop.getName(),
                staff(shopId, shopSession.currentStaffId(session)),
                pinStaff,
                pinStaff == null ? null : TimeConfig.offset(pinExpiresAt),
                featureGuard.accessByFeature(shopId));
    }

    private PinStaffRef pinStaff(long shopId, Long staffId) {
        if (staffId == null) {
            return null;
        }
        return staffRepository
                .findByIdAndShopId(staffId, shopId)
                .map(s -> new PinStaffRef(s.getId(), s.getName(), s.isOwner()))
                .orElse(null);
    }

    /** 세션에 남은 스탭 ID를 이름과 함께 준다. 없거나 다른 매장 스탭이면 null. PIN [연장] 응답도 이것을 쓴다 */
    @Transactional(readOnly = true)
    public StaffRef staff(long shopId, Long staffId) {
        if (staffId == null) {
            return null;
        }
        return staffRepository
                .findByIdAndShopId(staffId, shopId)
                .map(s -> new StaffRef(s.getId(), s.getName()))
                .orElse(null);
    }
}
