package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.account.Shop.OpeningHours;
import com.tuktaklab.keepsy.account.port.ShopCategories;
import com.tuktaklab.keepsy.account.port.StaffReservations;
import com.tuktaklab.keepsy.account.port.StaffReservations.Timed;
import com.tuktaklab.keepsy.common.audit.ChangeLogger;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.ShopScope;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 매장 정보 · 영업시간 조회 · 수정 (FR-SET-01 · 07). 매장 설정 화면과 예약 화면이 쓰고, 다른 도메인도 매장 정보가 필요하면 이 공개 메서드를 부른다
 * (DEVELOPMENT 4장 「도메인 연동」).
 */
@Service
@RequiredArgsConstructor
public class ShopInfoService {

    private final ShopRepository shopRepository;
    private final StaffReservations reservations;
    private final ShopCategories categories;
    private final Clock clock;
    private final ChangeLogger changeLogger;

    /**
     * @param retentionYears 보관 기간(년). 동의서 고지에 쓴다 (FR-SET-06, F40). 바꾸는 곳은 매장 설정값
     */
    public record ShopInfo(
            String name,
            String phone,
            String senderNumber,
            String unsubscribeNumber,
            List<OpeningHours> openingHours,
            int retentionYears,
            List<String> industries) {}

    /**
     * 매장 정보 수정 입력. 보관 기간은 매장 설정값에서 바꾸므로 없다 (F40).
     *
     * @param industries 켜 둘 업종. null이면 바꾸지 않는다 (CONTRACTS 6절 {@code PUT /api/shop})
     */
    public record ShopInfoChange(
            String name,
            String phone,
            String senderNumber,
            String unsubscribeNumber,
            List<OpeningHours> openingHours,
            List<String> industries) {

        /** 업종은 바꾸지 않는다 */
        public ShopInfoChange(
                String name,
                String phone,
                String senderNumber,
                String unsubscribeNumber,
                List<OpeningHours> openingHours) {
            this(name, phone, senderNumber, unsubscribeNumber, openingHours, null);
        }
    }

    /**
     * @throws com.tuktaklab.keepsy.common.error.ApiException 매장이 없으면 {@code not_found}
     */
    @Transactional(readOnly = true)
    public ShopInfo get(long shopId) {
        Shop shop = ShopScope.orNotFound(shopRepository.findById(shopId));
        return new ShopInfo(
                shop.getName(),
                shop.getPhone(),
                shop.getSenderNumber(),
                shop.getUnsubscribeNumber(),
                shop.openingHours(),
                shop.getRetentionYears(),
                categories.enabled(shopId));
    }

    /**
     * 매장 정보 · 영업시간을 통째로 바꾸고, 바꾼 영업시간 밖으로 밀린 확정 예약(지금 이후)을 돌려준다. 예약은 자동 취소하지 않는다 (FR-SET-01 · 07,
     * C7, F12, F39).
     *
     * @throws com.tuktaklab.keepsy.common.error.ApiException 규칙을 어기면 {@code invalid} ({@link
     *     Shop#changeInfo})
     */
    @Transactional
    public List<Timed> update(long shopId, ShopInfoChange in) {
        Shop shop = ShopScope.orNotFound(shopRepository.findForUpdateById(shopId));
        Map<String, Object> before = infoFields(shop);
        shop.changeInfo(
                in.name(),
                in.phone(),
                in.senderNumber(),
                in.unsubscribeNumber(),
                in.openingHours());
        if (in.industries() != null) {
            categories.setEnabled(shopId, in.industries());
        }
        changeLogger.update(
                FeatureKey.OWNER_PIN, ChangeLogger.SHOP, shopId, before, infoFields(shop));
        // ponytail: 예약 등록은 매장 행을 잠그지 않고 영업시간을 읽어, 이 저장과 동시에 들어온 예약은 목록에서 빠질 수 있다. 원장이 영업시간을
        // 바꾸는 일은 드물어 미루고, 문제가 되면 매장 행 잠금(F14 방식)을 양쪽에 건다
        return reservations.shopConfirmedFrom(shopId, LocalDateTime.now(clock)).stream()
                .filter(r -> !shop.withinOpeningHours(r.startAt(), r.endAt()))
                .toList();
    }

    /** 변경 이력에 남길 매장 정보 (#577). 매장 대표 번호 · 발신 번호는 고객 연락처가 아니라 그대로 남긴다 */
    private Map<String, Object> infoFields(Shop shop) {
        return ChangeLogger.fields(
                "name", shop.getName(),
                "phone", shop.getPhone(),
                "senderNumber", shop.getSenderNumber(),
                "unsubscribeNumber", shop.getUnsubscribeNumber(),
                "openingHours", shop.openingHours(),
                "industries", categories.enabled(shop.getId()));
    }
}
