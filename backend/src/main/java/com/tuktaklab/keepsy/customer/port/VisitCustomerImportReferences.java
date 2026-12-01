package com.tuktaklab.keepsy.customer.port;

import com.tuktaklab.keepsy.settings.ServiceCategoryService;
import com.tuktaklab.keepsy.visit.VisitAppService;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 방문은 visit 도메인이 공개한 {@link VisitAppService}로 만들고, 카테고리는 settings의 {@link ServiceCategoryService}로
 * 읽는다
 */
@Component
@RequiredArgsConstructor
class VisitCustomerImportReferences implements CustomerImportReferences {

    private final VisitAppService visits;
    private final ServiceCategoryService categories;

    @Override
    public List<Boolean> importVisits(long shopId, List<ImportedVisit> items) {
        return visits.importVisits(
                shopId,
                items.stream()
                        .map(i ->
                                new VisitAppService.ImportedVisit(
                                        i.customerId(), i.visitDate(), i.category()))
                        .toList());
    }

    @Override
    public Map<String, String> categoryCodesByName(long shopId) {
        return categories.enabledCodesByName(shopId);
    }
}
