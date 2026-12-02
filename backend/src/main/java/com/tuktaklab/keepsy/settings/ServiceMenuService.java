package com.tuktaklab.keepsy.settings;

import com.tuktaklab.keepsy.common.audit.ChangeLogger;
import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.ShopScope;
import com.tuktaklab.keepsy.settings.port.PredictionRecalculation;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 시술 메뉴 (FR-SET-02). 매장이 직접 등록하는 작은 목록이라 페이징하지 않는다 (F22) */
@Service
@RequiredArgsConstructor
public class ServiceMenuService {

    private final ServiceMenuRepository menuRepository;
    private final ServiceCategoryRepository categoryRepository;
    private final ServiceCategoryService categories;
    private final PredictionRecalculation predictions;
    private final ChangeLogger changeLogger;

    public record NewMenu(
            String category,
            String name,
            int price,
            int durationMinutes,
            int cycleMinDays,
            int cycleMaxDays,
            String predictionAttribute) {}

    /** null인 칸은 바꾸지 않는다 (F31) */
    public record MenuChanges(
            String name,
            Integer price,
            Integer durationMinutes,
            Integer cycleMinDays,
            Integer cycleMaxDays,
            String predictionAttribute) {}

    /** 매장 메뉴 전부. 카테고리 순서(화면 순서), 그 안에서 등록 순 (CONTRACTS 6장 GET /api/service-menus) */
    @Transactional(readOnly = true)
    public List<ServiceMenu> menus(long shopId) {
        List<String> order =
                categoryRepository.findByShopIdOrderById(shopId).stream()
                        .map(ServiceCategory::getCode)
                        .toList();
        return menuRepository.findByShopIdOrderById(shopId).stream()
                .sorted(Comparator.comparingInt(m -> order.indexOf(m.getCategory())))
                .toList();
    }

    /**
     * 새 메뉴는 받은 고객이 없어 예측을 다시 계산하지 않는다.
     *
     * @return 만든 메뉴 ID
     * @throws ApiException 30분 단위가 아니거나 최소 주기가 최대보다 크면 {@code invalid}
     */
    @Transactional
    public long create(long shopId, NewMenu in) {
        categories.requireExists(shopId, in.category());
        ServiceMenu menu =
                ServiceMenu.create(
                        shopId,
                        in.category(),
                        in.name(),
                        in.price(),
                        in.durationMinutes(),
                        in.cycleMinDays(),
                        in.cycleMaxDays(),
                        in.predictionAttribute());
        long id = menuRepository.save(menu).getId();
        changeLogger.create(FeatureKey.OWNER_PIN, ChangeLogger.SERVICE_MENU, id, fields(menu));
        return id;
    }

    /**
     * 보낸 칸만 바꾸고, 기본 주기나 예측 속성이 바뀌면 그 메뉴를 받은 고객 전체의 예측을 같은 트랜잭션에서 다시 계산한다 (FR-SET-02, FR-VIS-05).
     *
     * @throws ApiException 다른 매장 · 없는 메뉴면 {@code not_found}, 규칙을 어기면 {@code invalid}
     */
    @Transactional
    public void update(long shopId, long menuId, MenuChanges c) {
        ServiceMenu menu = ShopScope.orNotFound(menuRepository.findByIdAndShopId(menuId, shopId));
        Map<String, Object> before = fields(menu);
        boolean predictionChanged =
                menu.change(
                        c.name(),
                        c.price(),
                        c.durationMinutes(),
                        c.cycleMinDays(),
                        c.cycleMaxDays(),
                        c.predictionAttribute());
        changeLogger.update(
                FeatureKey.OWNER_PIN, ChangeLogger.SERVICE_MENU, menuId, before, fields(menu));
        if (predictionChanged) {
            // 예측 재계산은 메뉴 주기 · 속성을 SQL로 읽으므로 먼저 반영한다
            menuRepository.flush();
            predictions.menuChanged(shopId, menuId);
        }
    }

    /** 변경 이력에 남길 메뉴 값 (#577) */
    private static Map<String, Object> fields(ServiceMenu m) {
        return ChangeLogger.fields(
                "category", m.getCategory(),
                "name", m.getName(),
                "price", m.getPrice(),
                "durationMinutes", m.getDurationMinutes(),
                "cycleMinDays", m.getCycleMinDays(),
                "cycleMaxDays", m.getCycleMaxDays(),
                "predictionAttribute", m.getPredictionAttribute());
    }
}
