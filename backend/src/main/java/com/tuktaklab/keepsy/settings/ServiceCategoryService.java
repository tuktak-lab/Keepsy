package com.tuktaklab.keepsy.settings;

import com.tuktaklab.keepsy.common.audit.ChangeLogger;
import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.error.GlobalExceptionHandler.FieldViolation;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.ShopScope;
import com.tuktaklab.keepsy.settings.port.PredictionRecalculation;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 시술 카테고리 추가 · 수정 · 삭제 (Keepsy #536, FR-SET-02). 다른 도메인(가입 · 매장 업종 · CSV)도 이 공개 메서드를 부른다
 * (DEVELOPMENT 4장 「도메인 연동」).
 */
@Service
@RequiredArgsConstructor
public class ServiceCategoryService {

    private final ServiceCategoryRepository categoryRepository;
    private final ServiceMenuRepository menuRepository;
    private final PredictionRecalculation predictions;
    private final Clock clock;
    private final ChangeLogger changeLogger;

    /**
     * @param name 이름을 바꾸지 않은 기본 카테고리면 null (화면이 코드로 번역)
     * @param menuCount 그 카테고리의 메뉴 수
     * @param deleted 지웠거나 업종을 끔. 과거 기록의 이름을 보이려고 같이 준다
     */
    public record Item(
            String code,
            String name,
            int cycleMinDays,
            int cycleMaxDays,
            long menuCount,
            boolean deleted) {}

    public record Cycle(String code, int minDays, int maxDays) {}

    /** 지운 것 포함, 화면 순서 */
    @Transactional(readOnly = true)
    public List<Item> list(long shopId) {
        Map<String, Long> menuCounts =
                menuRepository.findByShopIdOrderById(shopId).stream()
                        .collect(
                                Collectors.groupingBy(
                                        ServiceMenu::getCategory, Collectors.counting()));
        return categoryRepository.findByShopIdOrderById(shopId).stream()
                .map(c ->
                        new Item(
                                c.getCode(),
                                c.getName(),
                                c.getCycleMinDays(),
                                c.getCycleMaxDays(),
                                menuCounts.getOrDefault(c.getCode(), 0L),
                                c.isDeleted()))
                .toList();
    }

    /** 사용 중인 카테고리 코드, 화면 순서. 매장 업종(F72)과 같다 */
    @Transactional(readOnly = true)
    public List<String> enabledCodes(long shopId) {
        return categoryRepository.findByShopIdOrderById(shopId).stream()
                .filter(c -> !c.isDeleted())
                .map(ServiceCategory::getCode)
                .toList();
    }

    /** CSV 「시술카테고리」 칸 값(사용 중인 카테고리 이름) → 코드 (FR-CUS-13, F50) */
    @Transactional(readOnly = true)
    public Map<String, String> enabledCodesByName(long shopId) {
        return categoryRepository.findByShopIdOrderById(shopId).stream()
                .filter(c -> !c.isDeleted())
                .collect(
                        Collectors.toMap(
                                ServiceCategory::displayName,
                                ServiceCategory::getCode,
                                (a, b) -> a,
                                LinkedHashMap::new));
    }

    /** 가입 때 기본 5개를 만든다. {@code enabled}에 없는 것은 꺼 둔(지운) 상태로 만든다 (F72) */
    @Transactional
    public void createDefaults(long shopId, List<String> enabled) {
        LocalDateTime now = LocalDateTime.now(clock);
        for (ServiceCategory.Default d : ServiceCategory.DEFAULTS) {
            ServiceCategory c =
                    ServiceCategory.create(shopId, d.code(), null, d.minDays(), d.maxDays());
            if (!enabled.contains(d.code())) {
                c.delete(now);
            }
            categoryRepository.save(c);
        }
    }

    /**
     * 매장 업종 켜고 끄기 (F72). 보낸 코드는 사용 중으로 되돌리고, 나머지는 숨긴다. 메뉴 · 방문 · 예측은 그대로 둔다.
     *
     * @throws ApiException 비었거나, 같은 값이 두 번이거나, 매장에 없는 코드면 {@code invalid}
     */
    @Transactional
    public void setEnabled(long shopId, List<String> codes) {
        List<ServiceCategory> all = categoryRepository.findByShopIdOrderById(shopId);
        if (codes.isEmpty()) {
            throw fieldInvalid("industries", "업종을 하나 이상 켜 주세요");
        }
        if (codes.stream().anyMatch(v -> all.stream().noneMatch(c -> c.getCode().equals(v)))
                || new HashSet<>(codes).size() != codes.size()) {
            throw fieldInvalid("industries", "선택할 수 없는 업종입니다");
        }
        LocalDateTime now = LocalDateTime.now(clock);
        for (ServiceCategory c : all) {
            if (codes.contains(c.getCode())) {
                c.restore();
            } else {
                c.delete(now);
            }
        }
    }

    /**
     * @return 만든 카테고리 코드
     * @throws ApiException 사용 중인 카테고리와 이름이 같으면 {@code duplicate}, 주기가 틀리면 {@code invalid}
     */
    @Transactional
    public String create(long shopId, String name, int cycleMinDays, int cycleMaxDays) {
        requireUniqueName(shopId, name, null);
        // ponytail: 동시에 둘을 만들면 같은 코드가 나와 고유 제약(uk_service_category_shop_code)에 걸린다. 원장 한 명이 설정
        // 화면에서만
        // 만들어 드물다. 문제가 되면 매장 행을 잠근다
        String code = "C" + (categoryRepository.countByShopId(shopId) + 1);
        ServiceCategory saved =
                categoryRepository.save(
                        ServiceCategory.create(shopId, code, name, cycleMinDays, cycleMaxDays));
        changeLogger.create(
                FeatureKey.OWNER_PIN,
                ChangeLogger.SERVICE_CATEGORY,
                saved.getId(),
                categoryFields(saved));
        return code;
    }

    /**
     * 보낸 칸만 바꾼다. 기본 주기가 바뀌면 그 카테고리에 메뉴 없는 방문이 있는 고객의 예측을 같은 트랜잭션에서 다시 계산한다 (FR-SET-02, FR-PRD-01).
     *
     * @throws ApiException 다른 매장 · 없는 · 지운 카테고리면 {@code not_found}, 이름이 겹치면 {@code duplicate}
     */
    @Transactional
    public void update(
            long shopId, String code, String name, Integer cycleMinDays, Integer cycleMaxDays) {
        ServiceCategory c = enabled(shopId, code);
        Map<String, Object> before = categoryFields(c);
        if (name != null) {
            requireUniqueName(shopId, name, code);
            c.rename(name);
        }
        boolean cycleChanged =
                c.changeCycle(
                        Objects.requireNonNullElse(cycleMinDays, c.getCycleMinDays()),
                        Objects.requireNonNullElse(cycleMaxDays, c.getCycleMaxDays()));
        changeLogger.update(
                FeatureKey.OWNER_PIN,
                ChangeLogger.SERVICE_CATEGORY,
                c.getId(),
                before,
                categoryFields(c));
        if (cycleChanged) {
            // 예측 재계산은 기본 주기를 SQL로 읽으므로 먼저 반영한다
            categoryRepository.flush();
            predictions.categoryDefaultChanged(shopId, code);
        }
    }

    /**
     * 사용 중인 카테고리의 기본 주기를 한꺼번에 바꾼다 (기존 {@code PUT /api/category-cycles}). 보내지 않은 카테고리는 그대로 둔다.
     *
     * @throws ApiException 같은 카테고리가 두 번이거나 사용 중인 카테고리가 아니면 {@code invalid}
     */
    @Transactional
    public void updateCycles(long shopId, List<Cycle> cycles) {
        Map<String, ServiceCategory> byCode =
                categoryRepository.findByShopIdOrderById(shopId).stream()
                        .filter(c -> !c.isDeleted())
                        .collect(Collectors.toMap(ServiceCategory::getCode, Function.identity()));
        if (cycles.stream().map(Cycle::code).distinct().count() != cycles.size()
                || cycles.stream().anyMatch(c -> !byCode.containsKey(c.code()))) {
            throw new ApiException(ErrorCode.INVALID, "사용 중인 카테고리를 한 번씩 보내 주세요");
        }
        Map<String, Object> before = cycleFields(byCode);
        List<String> changed =
                cycles.stream()
                        .filter(c -> byCode.get(c.code()).changeCycle(c.minDays(), c.maxDays()))
                        .map(Cycle::code)
                        .toList();
        changeLogger.update(
                FeatureKey.OWNER_PIN,
                ChangeLogger.CATEGORY_CYCLE,
                null,
                before,
                cycleFields(byCode));
        categoryRepository.flush();
        changed.forEach(code -> predictions.categoryDefaultChanged(shopId, code));
    }

    /** 변경 이력에 남길 카테고리 값 (#577) */
    private static Map<String, Object> categoryFields(ServiceCategory c) {
        return ChangeLogger.fields(
                "code", c.getCode(),
                "name", c.getName(),
                "cycleMinDays", c.getCycleMinDays(),
                "cycleMaxDays", c.getCycleMaxDays());
    }

    /** 카테고리 코드 → 「최소~최대」일 (#577). 바뀐 카테고리만 이력에 남는다 */
    private static Map<String, Object> cycleFields(Map<String, ServiceCategory> byCode) {
        Map<String, Object> fields = new LinkedHashMap<>();
        byCode.values().stream()
                .sorted(Comparator.comparing(ServiceCategory::getId))
                .forEach(c ->
                        fields.put(c.getCode(), c.getCycleMinDays() + "~" + c.getCycleMaxDays()));
        return fields;
    }

    /**
     * 카테고리를 숨긴다. 과거 방문 · 예측 · 캠페인의 카테고리는 그대로 남는다. 메뉴가 있으면 {@code moveTo} 카테고리로 옮기거나, {@code
     * hideMenus}로 메뉴도 함께 숨긴다 (메뉴는 지운 카테고리에 남아 새로 고르는 선택지에서 빠진다).
     *
     * @throws ApiException 다른 매장 · 없는 · 지운 카테고리면 {@code not_found}, 마지막 카테고리 · 옮길 곳이 틀리면 {@code
     *     invalid}, 메뉴가 있는데 둘 다 없으면 {@code conflict}
     */
    @Transactional
    public void delete(long shopId, String code, String moveTo, boolean hideMenus) {
        ServiceCategory c = enabled(shopId, code);
        if (enabledCodes(shopId).size() == 1) {
            throw new ApiException(ErrorCode.INVALID, "마지막 카테고리는 지울 수 없습니다");
        }
        List<ServiceMenu> menus = menuRepository.findByShopIdAndCategory(shopId, code);
        if (!menus.isEmpty() && moveTo != null) {
            if (moveTo.equals(code)
                    || categoryRepository
                            .findByShopIdAndCode(shopId, moveTo)
                            .filter(t -> !t.isDeleted())
                            .isEmpty()) {
                throw fieldInvalid("moveTo", "옮길 카테고리를 다시 골라 주세요");
            }
            menus.forEach(m -> m.moveTo(moveTo));
        } else if (!menus.isEmpty() && !hideMenus) {
            throw new ApiException(
                    ErrorCode.CONFLICT, "메뉴가 있는 카테고리입니다. 메뉴를 옮길 카테고리를 고르거나 메뉴도 함께 숨겨 주세요");
        }
        Map<String, Object> before = categoryFields(c);
        c.delete(LocalDateTime.now(clock));
        changeLogger.delete(FeatureKey.OWNER_PIN, ChangeLogger.SERVICE_CATEGORY, c.getId(), before);
    }

    /** 메뉴 추가 검사. 지운(업종을 끈) 카테고리도 받는다 (F72: 서버는 업종으로 막지 않음) */
    void requireExists(long shopId, String code) {
        if (categoryRepository.findByShopIdAndCode(shopId, code).isEmpty()) {
            throw fieldInvalid("category", "모르는 시술 카테고리입니다");
        }
    }

    private ServiceCategory enabled(long shopId, String code) {
        return ShopScope.orNotFound(
                categoryRepository.findByShopIdAndCode(shopId, code).filter(c -> !c.isDeleted()));
    }

    private void requireUniqueName(long shopId, String name, String exceptCode) {
        String wanted = name.strip();
        boolean taken =
                categoryRepository.findByShopIdOrderById(shopId).stream()
                        .anyMatch(c ->
                                !c.isDeleted()
                                        && !c.getCode().equals(exceptCode)
                                        && c.displayName().equals(wanted));
        if (taken) {
            throw new ApiException(
                    ErrorCode.DUPLICATE,
                    "같은 이름의 카테고리가 있습니다",
                    List.of(new FieldViolation("name", "같은 이름의 카테고리가 있습니다")));
        }
    }

    private static ApiException fieldInvalid(String field, String reason) {
        return new ApiException(
                ErrorCode.INVALID, reason, List.of(new FieldViolation(field, reason)));
    }
}
