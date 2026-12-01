package com.tuktaklab.keepsy.settings;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

interface ServiceCategoryRepository extends JpaRepository<ServiceCategory, Long> {

    /** 지운 것 포함, 화면 순서(= 만든 순서. 기본 5개는 CONTRACTS 3장 순서) */
    List<ServiceCategory> findByShopIdOrderById(long shopId);

    Optional<ServiceCategory> findByShopIdAndCode(long shopId, String code);

    long countByShopId(long shopId);
}
