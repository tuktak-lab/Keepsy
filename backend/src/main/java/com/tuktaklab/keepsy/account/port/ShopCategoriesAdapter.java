package com.tuktaklab.keepsy.account.port;

import com.tuktaklab.keepsy.settings.ServiceCategoryService;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** settings 도메인이 공개한 {@link ServiceCategoryService}를 부른다 */
@Component
@RequiredArgsConstructor
class ShopCategoriesAdapter implements ShopCategories {

    private final ServiceCategoryService categories;

    @Override
    public void create(long shopId, List<String> enabled) {
        categories.createDefaults(shopId, enabled);
    }

    @Override
    public List<String> enabled(long shopId) {
        return categories.enabledCodes(shopId);
    }

    @Override
    public void setEnabled(long shopId, List<String> codes) {
        categories.setEnabled(shopId, codes);
    }
}
