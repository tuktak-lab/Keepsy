package com.tuktaklab.keepsy.visit;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface PaymentRepository extends JpaRepository<Payment, Long> {

    /** 결제 수정 · 취소 때 행 잠금. 동시에 온 수정 · 취소 · 방문 삭제가 서로의 변경을 덮어쓰지 않는다 */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Payment> findForUpdateByIdAndShopId(long id, long shopId);

    /** 마감 멱등 키로 앞선 결제 찾기 (#689). 잠금 읽기라 트랜잭션 스냅샷과 상관없이 바로 앞 마감이 커밋한 결제도 보인다 */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Payment> findForUpdateByShopIdAndRequestKey(long shopId, String requestKey);

    List<Payment> findByShopIdAndVisitId(long shopId, long visitId);

    /** 방문 삭제 때 그 방문의 결제 행 잠금. 고객 → 방문 다음에 잡는다 (VisitAppService#deleteVisit) */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    List<Payment> findForUpdateByShopIdAndVisitId(long shopId, long visitId);

    /** 고객 결제 금액 이력: 결제 시각 최신순, 취소된 결제 포함 (FR-ANL-04) */
    Page<Payment> findByShopIdAndCustomerIdOrderByPaidAtDescIdDesc(
            long shopId, long customerId, Pageable pageable);
}
