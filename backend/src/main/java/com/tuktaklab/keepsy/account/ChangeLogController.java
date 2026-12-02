package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.common.audit.ChangeLogger;
import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.security.FeatureKey;
import com.tuktaklab.keepsy.common.security.RequireFeature;
import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.common.web.PageResponse;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.Arrays;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 변경 이력 조회 (Keepsy #577). 원장 PIN으로만, 세션 매장의 이력만 최신순 페이지로 준다. 수정 · 삭제 API는 두지 않는다. 계약 문서 반영은 #571에서
 * 한다.
 */
@RestController
@RequiredArgsConstructor
class ChangeLogController {

    private final ChangeLogQuery query;
    private final ShopSession shopSession;

    @RequireFeature(FeatureKey.OWNER_PIN)
    @GetMapping("/api/change-logs")
    PageResponse<ChangeLogQuery.Item> list(
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(required = false) Long staffId,
            @RequestParam(required = false) @Size(max = 30) String targetType,
            @RequestParam(required = false) String action,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        if (from != null && to != null && from.isAfter(to)) {
            throw new ApiException(ErrorCode.INVALID);
        }
        if (action != null
                && Arrays.stream(ChangeLogger.Action.values())
                        .noneMatch(a -> a.name().equals(action))) {
            throw new ApiException(ErrorCode.INVALID);
        }
        return query.find(
                shopSession.shopId(),
                new ChangeLogQuery.Filter(from, to, staffId, blankToNull(targetType), action),
                page,
                size);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
