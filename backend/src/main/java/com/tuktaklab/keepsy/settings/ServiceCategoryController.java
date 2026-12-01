package com.tuktaklab.keepsy.settings;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.RequireFeature;
import com.tuktaklab.keepsy.common.security.RequireWorker;
import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.settings.ServiceCategoryService.Cycle;
import com.tuktaklab.keepsy.settings.ServiceCategoryService.Item;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 시술 카테고리와 카테고리 기본 주기 (Keepsy #536, FR-SET-02). 조회는 근무자, 바꾸기는 원장 PIN */
@RestController
@RequiredArgsConstructor
public class ServiceCategoryController {

    /**
     * 카테고리 코드 형식: 기본 5개와 매장이 더한 C{n} (#536). 다른 도메인 요청 검사의 같은 정규식과 맞춘다. ponytail: 형식만 보고 매장에 있는지는
     * 보지 않는다. 없는 C{n}은 조회 결과가 비고, 선호 태그 · 캠페인에는 그대로 저장된다
     */
    static final String CODE = "NAIL|LASH|WAXING|SEMI_PERMANENT|ETC|C[0-9]{1,9}";

    private final ServiceCategoryService categories;
    private final ShopSession shopSession;

    record CreateRequest(
            @NotBlank(message = "카테고리 이름을 입력해 주세요") @Size(max = 30, message = "카테고리 이름은 30자 이하입니다")
                    String name,
            @NotNull(message = "기본 주기 최소를 입력해 주세요") Integer cycleMinDays,
            @NotNull(message = "기본 주기 최대를 입력해 주세요") Integer cycleMaxDays) {}

    /** 보내지 않은 칸(null)은 바꾸지 않는다 */
    record PatchRequest(
            @Size(max = 30, message = "카테고리 이름은 30자 이하입니다")
                    @Pattern(regexp = "(?s).*\\S.*", message = "카테고리 이름을 입력해 주세요")
                    String name,
            Integer cycleMinDays,
            Integer cycleMaxDays) {}

    record CodeResponse(String code) {}

    record CycleItem(String category, Integer minDays, Integer maxDays) {}

    /** 지운 카테고리도 {@code deleted: true}로 준다 (과거 기록의 이름 표시용) */
    @RequireWorker
    @GetMapping("/api/service-categories")
    List<Item> list() {
        return categories.list(shopSession.shopId());
    }

    @RequireFeature(FeatureKey.OWNER_PIN)
    @PostMapping("/api/service-categories")
    @ResponseStatus(HttpStatus.CREATED)
    CodeResponse create(@Valid @RequestBody CreateRequest req) {
        return new CodeResponse(
                categories.create(
                        shopSession.shopId(), req.name(), req.cycleMinDays(), req.cycleMaxDays()));
    }

    @RequireFeature(FeatureKey.OWNER_PIN)
    @PatchMapping("/api/service-categories/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(
            @PathVariable @Pattern(regexp = CODE, message = "시술 카테고리 값이 아닙니다") String code,
            @Valid @RequestBody PatchRequest req) {
        categories.update(
                shopSession.shopId(), code, req.name(), req.cycleMinDays(), req.cycleMaxDays());
    }

    /**
     * 메뉴가 있으면 {@code moveTo}(옮길 카테고리) 또는 {@code hideMenus=true}(메뉴도 숨김) 중 하나가 필요하다. 둘 다 없으면 {@code
     * conflict}
     */
    @RequireFeature(FeatureKey.OWNER_PIN)
    @DeleteMapping("/api/service-categories/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(
            @PathVariable @Pattern(regexp = CODE, message = "시술 카테고리 값이 아닙니다") String code,
            @RequestParam(required = false) @Pattern(regexp = CODE, message = "시술 카테고리 값이 아닙니다")
                    String moveTo,
            @RequestParam(defaultValue = "false") boolean hideMenus) {
        categories.delete(shopSession.shopId(), code, moveTo, hideMenus);
    }

    /** 사용 중인 카테고리의 기본 주기 (FR-SET-02, C16). 설정 화면용이라 원장 PIN */
    @RequireFeature(FeatureKey.OWNER_PIN)
    @GetMapping("/api/category-cycles")
    List<CycleItem> cycles() {
        return categories.list(shopSession.shopId()).stream()
                .filter(c -> !c.deleted())
                .map(c -> new CycleItem(c.code(), c.cycleMinDays(), c.cycleMaxDays()))
                .toList();
    }

    /** 보낸 카테고리만 바꾼다. 바뀐 카테고리는 예측을 다시 계산한다 (FR-SET-02) */
    @RequireFeature(FeatureKey.OWNER_PIN)
    @PutMapping("/api/category-cycles")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void updateCycles(@RequestBody List<CycleItem> body) {
        List<Cycle> cycles =
                body.stream()
                        .map(c -> {
                            if (c == null || c.minDays() == null || c.maxDays() == null) {
                                throw new ApiException(ErrorCode.INVALID, "최소 · 최대 주기를 입력해 주세요");
                            }
                            return new Cycle(c.category(), c.minDays(), c.maxDays());
                        })
                        .toList();
        categories.updateCycles(shopSession.shopId(), cycles);
    }
}
