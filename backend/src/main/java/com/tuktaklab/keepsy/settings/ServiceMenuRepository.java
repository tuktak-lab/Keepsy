package com.tuktaklab.keepsy.settings;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

interface ServiceMenuRepository extends JpaRepository<ServiceMenu, Long> {

    List<ServiceMenu> findByShopIdOrderById(long shopId);

    List<ServiceMenu> findByShopIdAndCategory(long shopId, String category);

    Optional<ServiceMenu> findByIdAndShopId(Long id, Long shopId);
}
