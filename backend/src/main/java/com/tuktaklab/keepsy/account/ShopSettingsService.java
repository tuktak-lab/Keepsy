package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.common.audit.ChangeLogger;
import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.ShopScope;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 매장 설정값 (FR-SET-04, F21: shop 테이블은 account가 맡는다). 다른 도메인은 이 공개 메서드로 읽는다 (DEVELOPMENT 4장 「도메인 연동」).
 * 설정 화면의 조회 · 수정(#33)도 여기에 더한다.
 */
@Service
@RequiredArgsConstructor
public class ShopSettingsService {

    private final ShopRepository shopRepository;
    private final ChangeLogger changeLogger;

    /**
     * @param virtualFailurePercent 가상 발송 무작위 실패 비율 % (FR-CMP-10)
     * @param virtualUnitPrice 가상 단가(원) (FR-CMP-05)
     */
    public record SendSettings(int virtualFailurePercent, int virtualUnitPrice) {}

    /**
     * @throws com.tuktaklab.keepsy.common.error.ApiException 매장이 없으면 {@code not_found}
     */
    @Transactional(readOnly = true)
    public SendSettings sendSettings(long shopId) {
        Shop shop = ShopScope.orNotFound(shopRepository.findById(shopId));
        return new SendSettings(shop.getVirtualFailurePercent(), shop.getVirtualUnitPrice());
    }

    /**
     * 일 발송 한도를 읽으면서 매장 행을 잠근다 (FR-CMP-12, F54). 부르는 쪽 트랜잭션이 끝날 때까지 같은 매장의 다른 발송이 기다려, 한도 검사와 발송 기록
     * 생성 사이에 다른 발송이 끼어 한도를 넘지 못한다.
     *
     * @throws com.tuktaklab.keepsy.common.error.ApiException 매장이 없으면 {@code not_found}
     */
    @Transactional
    public int lockDailySendLimit(long shopId) {
        return ShopScope.orNotFound(shopRepository.findForUpdateById(shopId)).getDailySendLimit();
    }

    /** 매장 설정값 6개 (FR-SET-03 · 04 · 06) */
    @Transactional(readOnly = true)
    public Shop.Settings settings(long shopId) {
        return ShopScope.orNotFound(shopRepository.findById(shopId)).settings();
    }

    /** 통째로 바꾼다. 쓰는 계산은 다음 요청부터 이 값을 읽는다 (FR-SET-03 · 04 · 06, F40) */
    @Transactional
    public void updateSettings(long shopId, Shop.Settings settings) {
        Shop shop = ShopScope.orNotFound(shopRepository.findForUpdateById(shopId));
        Map<String, Object> before = settingsFields(shop.settings());
        shop.changeSettings(settings);
        changeLogger.update(
                FeatureKey.OWNER_PIN,
                ChangeLogger.SHOP_SETTINGS,
                shopId,
                before,
                settingsFields(shop.settings()));
    }

    private static Map<String, Object> settingsFields(Shop.Settings s) {
        return ChangeLogger.fields(
                "churnSignalCapDays", s.churnSignalCapDays(),
                "attributionDays", s.attributionDays(),
                "dailySendLimit", s.dailySendLimit(),
                "resendBlockDays", s.resendBlockDays(),
                "virtualFailurePercent", s.virtualFailurePercent(),
                "retentionYears", s.retentionYears());
    }

    /** 귀속 기간(일) (FR-SET-04, FR-ANL-03). 예약 · 방문의 캠페인 귀속이 읽는다 */
    @Transactional(readOnly = true)
    public int attributionDays(long shopId) {
        return ShopScope.orNotFound(shopRepository.findById(shopId)).getAttributionDays();
    }

    /**
     * 기능별 공용/PIN을 보낸 키만 바꾼다 (FR-ACC-05, F38). 권한 검사가 요청마다 이 칸을 읽으므로 커밋 직후 요청부터 반영된다.
     *
     * @throws ApiException 규칙을 어기면 {@code invalid} ({@link Shop#changeFeatureLocks})
     */
    @Transactional
    public void updateFeatureLocks(long shopId, Map<String, String> changes) {
        Shop shop = ShopScope.orNotFound(shopRepository.findForUpdateById(shopId));
        Map<String, Object> before = ChangeLogger.fields("locked", lockedNames(shop));
        shop.changeFeatureLocks(changes);
        changeLogger.update(
                FeatureKey.OWNER_PIN,
                ChangeLogger.FEATURE_LOCK,
                shopId,
                before,
                ChangeLogger.fields("locked", lockedNames(shop)));
    }

    /** 잠긴 기능 키 이름 (기능 키 순서) */
    private static List<String> lockedNames(Shop shop) {
        return shop.lockedFeatures().stream().map(Enum::name).toList();
    }
}
