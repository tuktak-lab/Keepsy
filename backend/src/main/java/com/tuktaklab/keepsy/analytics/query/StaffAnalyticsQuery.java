package com.tuktaklab.keepsy.analytics.query;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 직원별 성과: 매출 귀속 · 시술 · 방문 · 고객 실적 (Keepsy #573, FR-ANL-05 · 06). 결제 · 방문 · 스탭을 함께 세는 화면용 횡단 조회라 조회
 * 전용 SQL로 DB에서 집계한다 (DEVELOPMENT 4장 「도메인 연동」, NFR-01). 비율은 화면이 계산한다.
 */
@Slf4j
@Repository
@RequiredArgsConstructor
public class StaffAnalyticsQuery {

    /**
     * @param revenue 매장 전체 매출 (매장 기본 지표와 같다). 정상이면 {@code attributedRevenue + jointRevenue}와 같다. 담당
     *     직원을 못 찾은 결제(시술마다 담당이 필수라 정상 흐름에서는 생기지 않는 데이터 오류)는 여기에만 들어가고 따로 내보내지 않는다. 생기면 경고 로그를 남긴다
     */
    public record StaffAnalytics(
            long revenue,
            long attributedRevenue,
            long jointRevenue,
            LocalDate previousFrom,
            LocalDate previousTo,
            List<StaffRow> staff) {}

    /**
     * @param revenue 이 스탭 혼자 담당한 결제의 합 (공동 시술 매출은 나누지 않는다)
     * @param jointRevenue 이 스탭이 참여한 공동 시술 결제의 합 (나누지 않은 전액. 참여 스탭마다 같은 결제가 들어가므로 스탭끼리 더하지 않는다)
     * @param jointPaymentCount 이 스탭이 참여한 공동 시술 결제 수
     * @param customerCount 고객 없는 방문은 빠진다 (E3)
     * @param previousRevisit 직전 기간의 60일 재방문
     */
    public record StaffRow(
            long id,
            String name,
            boolean owner,
            String status,
            long revenue,
            long jointRevenue,
            long jointPaymentCount,
            long serviceCount,
            long visitCount,
            long customerCount,
            Revisit revisit,
            Revisit previousRevisit) {}

    /** 60일 재방문 (Keepsy #576). 비율 · 증감은 화면이 계산한다. 평가 대상이 0이면 「집계 전」 */
    public record Revisit(long evaluatedCount, long shopRevisitCount, long sameStaffRevisitCount) {
        static final Revisit NONE = new Revisit(0, 0, 0);
    }

    /** 60일 재방문의 관찰 기간: 기준 방문 다음 날부터 이 날수째까지 */
    public static final int OBSERVATION_DAYS = 60;

    /**
     * 60일 재방문 (Keepsy #576). 평가 집단 = 스탭 · 고객 조합마다, 관찰 종료일(기준 방문일 + 60)이 평가 기간 안인 기준 방문 중 가장 이른 1건.
     * 기준 방문은 그 스탭의 시술이 있는 고객 있는 NORMAL 방문. 매장 재방문 = 관찰 기간에 그 고객의 NORMAL 방문, 같은 스탭 재방문 = 그중 같은 스탭의
     * 시술이 있는 방문. 같은 날 방문은 재방문이 아니다 (C6으로 같은 날 방문은 하나뿐이기도 하다). 예측 스냅샷의 「주기 내 재방문」(F58)과는 별개 지표다.
     */
    private static final String REVISIT_SQL =
            "WITH basis AS (SELECT vs.staff_id, v.customer_id, MIN(v.visit_date) AS basis_date"
                    + "   FROM visit v JOIN visit_service vs ON vs.visit_id = v.id"
                    + "   WHERE v.shop_id = :shopId AND v.source = 'NORMAL'"
                    + "   AND v.customer_id IS NOT NULL AND vs.staff_id IS NOT NULL"
                    + "   AND v.visit_date BETWEEN :basisFrom AND :basisTo"
                    + "   GROUP BY vs.staff_id, v.customer_id)"
                    + " SELECT b.staff_id, COUNT(*) AS evaluated,"
                    + " SUM(EXISTS (SELECT 1 FROM visit r WHERE r.shop_id = :shopId"
                    + "   AND r.customer_id = b.customer_id AND r.source = 'NORMAL'"
                    + "   AND r.visit_date BETWEEN DATE_ADD(b.basis_date, INTERVAL 1 DAY)"
                    + "   AND DATE_ADD(b.basis_date, INTERVAL :days DAY))) AS shop_revisit,"
                    + " SUM(EXISTS (SELECT 1 FROM visit r JOIN visit_service rs ON rs.visit_id = r.id"
                    + "   WHERE r.shop_id = :shopId AND r.customer_id = b.customer_id"
                    + "   AND r.source = 'NORMAL' AND rs.staff_id = b.staff_id"
                    + "   AND r.visit_date BETWEEN DATE_ADD(b.basis_date, INTERVAL 1 DAY)"
                    + "   AND DATE_ADD(b.basis_date, INTERVAL :days DAY))) AS same_staff_revisit"
                    + " FROM basis b GROUP BY b.staff_id";

    /**
     * 결제마다 담당 스탭 수(n)와, 한 명이면 그 스탭. 담당 = 그 결제의 방문 · 예약에 붙은 시술의 스탭. 없으면(같은 날 방문 합침 C6 · 방문 수정 F25로
     * 시술의 예약이 바뀐 경우) 그 방문 전체 시술의 스탭으로 다시 찾는다. 결제 단위로 먼저 센 뒤 더해 한 결제를 두 번 더하지 않는다. 매출 조건은 매장 기본 지표와
     * 같다 (F24, {@link ShopSummaryQuery}).
     */
    private static final String OWNERS_CTE =
            "WITH p AS (SELECT id, visit_id, reservation_id, amount FROM payment"
                    + "   WHERE shop_id = :shopId AND canceled = FALSE"
                    + "   AND paid_at >= :fromAt AND paid_at < :toExclusiveAt),"
                    + " matched AS (SELECT DISTINCT p.id AS payment_id, vs.staff_id FROM p"
                    + "   JOIN visit_service vs ON vs.visit_id = p.visit_id"
                    + "   AND vs.reservation_id = p.reservation_id WHERE vs.staff_id IS NOT NULL),"
                    + " owners AS (SELECT payment_id, staff_id FROM matched"
                    + "   UNION ALL SELECT DISTINCT p.id, vs.staff_id FROM p"
                    + "   JOIN visit_service vs ON vs.visit_id = p.visit_id"
                    + "   WHERE vs.staff_id IS NOT NULL"
                    + "   AND p.id NOT IN (SELECT payment_id FROM matched))";

    private static final String REVENUE_SQL =
            OWNERS_CTE
                    + ", per_payment AS (SELECT p.amount, LEAST(COUNT(o.staff_id), 2) AS kind,"
                    + "   CASE WHEN COUNT(o.staff_id) = 1 THEN MIN(o.staff_id) END AS solo_staff_id"
                    + "   FROM p LEFT JOIN owners o ON o.payment_id = p.id GROUP BY p.id, p.amount)"
                    + " SELECT kind, solo_staff_id AS staff_id, SUM(amount) AS amount,"
                    + " COUNT(*) AS payment_count"
                    + " FROM per_payment GROUP BY kind, solo_staff_id";

    /**
     * 공동 시술 결제(담당 2명 이상)를 참여 스탭마다 센다 (Keepsy #574). 금액은 나누지 않은 전액이라 스탭끼리 더하면 공동 시술 매출보다 커진다. 담당을 찾는
     * 규칙은 {@link #REVENUE_SQL}과 같다.
     */
    private static final String JOINT_SQL =
            OWNERS_CTE
                    + ", joint AS (SELECT payment_id FROM owners GROUP BY payment_id"
                    + "   HAVING COUNT(*) >= 2)"
                    + " SELECT o.staff_id, SUM(p.amount) AS amount, COUNT(*) AS payment_count"
                    + " FROM joint j JOIN owners o ON o.payment_id = j.payment_id"
                    + " JOIN p ON p.id = j.payment_id GROUP BY o.staff_id";

    /**
     * 한 스탭이 참여한 공동 시술 결제와 그 결제의 담당 스탭 전부 (Keepsy #611). 판정은 {@link #JOINT_SQL}과 같아 건수 · 합계가 그 스탭의
     * {@code jointPaymentCount} · {@code jointRevenue}와 같다. 결제 × 담당 스탭 한 행씩, 결제일시 최신순
     */
    private static final String JOINT_PAYMENTS_SQL =
            OWNERS_CTE
                    + ", joint AS (SELECT payment_id FROM owners GROUP BY payment_id"
                    + "   HAVING COUNT(*) >= 2),"
                    + " mine AS (SELECT j.payment_id FROM joint j"
                    + "   JOIN owners o ON o.payment_id = j.payment_id WHERE o.staff_id = :staffId)"
                    + " SELECT pay.id, pay.paid_at, pay.amount, pay.reservation_id, pay.customer_id,"
                    + " cu.status = 'DELETED' AS customer_deleted,"
                    + " CASE WHEN cu.status = 'DELETED' THEN NULL ELSE cu.name END AS customer_name,"
                    + " s.id AS staff_id, s.name AS staff_name"
                    + " FROM mine m JOIN payment pay ON pay.id = m.payment_id"
                    + " JOIN owners o ON o.payment_id = m.payment_id"
                    + " JOIN staff s ON s.id = o.staff_id"
                    + " LEFT JOIN customer cu ON cu.id = pay.customer_id"
                    + " ORDER BY pay.paid_at DESC, pay.id DESC, s.owner DESC, s.id";

    /** 방문일 기준, CSV로 가져온 방문 제외 (FR-CUS-13). 공동 시술은 참여 스탭마다 센다 */
    private static final String WORK_SQL =
            "SELECT vs.staff_id, COUNT(*) AS service_count, COUNT(DISTINCT v.id) AS visit_count,"
                    + " COUNT(DISTINCT v.customer_id) AS customer_count"
                    + " FROM visit v JOIN visit_service vs ON vs.visit_id = v.id"
                    + " WHERE v.shop_id = :shopId AND v.source = 'NORMAL'"
                    + " AND v.visit_date BETWEEN :from AND :to AND vs.staff_id IS NOT NULL"
                    + " GROUP BY vs.staff_id";

    private final NamedParameterJdbcTemplate jdbc;

    /**
     * 스탭은 매장 전체를 준다. 삭제한 스탭(INACTIVE)은 기간에 실적이 있을 때만 이름 그대로 넣는다 (F83). 원장이 먼저다.
     *
     * <p>60일 재방문은 관찰이 끝난(관찰 종료일이 오늘보다 이전) 기준 방문만 평가한다. 직전 기간은 평가할 수 있는 길이(진행 중인 기간이면 어제까지)만큼 바로
     * 앞이다. 평가할 날이 하루도 없으면(오늘 · 이번 주 첫날) 기간 전체 길이를 쓴다.
     *
     * @param to 포함
     * @param today Asia/Seoul 오늘
     */
    @Transactional(readOnly = true)
    public StaffAnalytics find(long shopId, LocalDate from, LocalDate to, LocalDate today) {
        LocalDate yesterday = today.minusDays(1);
        LocalDate evaluableTo = to.isBefore(yesterday) ? to : yesterday;
        long days =
                ChronoUnit.DAYS.between(from, evaluableTo.isBefore(from) ? to : evaluableTo) + 1;
        LocalDate previousFrom = from.minusDays(days);
        LocalDate previousTo = from.minusDays(1);
        Map<Long, Revisit> revisits = revisits(shopId, from, to, yesterday);
        Map<Long, Revisit> previousRevisits = revisits(shopId, previousFrom, previousTo, yesterday);

        Map<String, Object> p =
                Map.of(
                        "shopId", shopId,
                        "from", from,
                        "to", to,
                        "fromAt", from.atStartOfDay(),
                        "toExclusiveAt", to.plusDays(1).atStartOfDay());

        long[] byKind = new long[3]; // 0 담당을 못 찾음(데이터 오류), 1 혼자 담당, 2 공동 시술
        long[] unmatchedCount = new long[1];
        Map<Long, Long> revenueByStaff = new HashMap<>();
        jdbc.query(
                REVENUE_SQL,
                p,
                rs -> {
                    int kind = rs.getInt("kind");
                    long amount = rs.getLong("amount");
                    byKind[kind] += amount;
                    if (kind == 0) {
                        unmatchedCount[0] += rs.getLong("payment_count");
                    }
                    if (kind == 1) {
                        revenueByStaff.put(rs.getLong("staff_id"), amount);
                    }
                });

        Map<Long, long[]> jointByStaff = new HashMap<>();
        jdbc.query(
                JOINT_SQL,
                p,
                rs -> {
                    jointByStaff.put(
                            rs.getLong("staff_id"),
                            new long[] {rs.getLong("amount"), rs.getLong("payment_count")});
                });

        Map<Long, long[]> workByStaff = new HashMap<>();
        jdbc.query(
                WORK_SQL,
                p,
                rs -> {
                    workByStaff.put(
                            rs.getLong("staff_id"),
                            new long[] {
                                rs.getLong("service_count"),
                                rs.getLong("visit_count"),
                                rs.getLong("customer_count")
                            });
                });

        List<StaffRow> staff = new ArrayList<>();
        jdbc.query(
                "SELECT id, name, owner, status FROM staff WHERE shop_id = :shopId"
                        + " ORDER BY owner DESC, id",
                p,
                rs -> {
                    long id = rs.getLong("id");
                    String status = rs.getString("status");
                    Long revenue = revenueByStaff.get(id);
                    long[] joint = jointByStaff.get(id);
                    long[] work = workByStaff.get(id);
                    Revisit revisit = revisits.getOrDefault(id, Revisit.NONE);
                    if (!"ACTIVE".equals(status)
                            && revenue == null
                            && joint == null
                            && work == null
                            && revisit == Revisit.NONE) {
                        return;
                    }
                    staff.add(
                            new StaffRow(
                                    id,
                                    rs.getString("name"),
                                    rs.getBoolean("owner"),
                                    status,
                                    revenue == null ? 0 : revenue,
                                    joint == null ? 0 : joint[0],
                                    joint == null ? 0 : joint[1],
                                    work == null ? 0 : work[0],
                                    work == null ? 0 : work[1],
                                    work == null ? 0 : work[2],
                                    revisit,
                                    previousRevisits.getOrDefault(id, Revisit.NONE)));
                });

        if (unmatchedCount[0] > 0) {
            log.warn(
                    "담당 직원을 찾지 못한 결제 shopId={} from={} to={} count={}",
                    shopId,
                    from,
                    to,
                    unmatchedCount[0]);
        }

        return new StaffAnalytics(
                byKind[0] + byKind[1] + byKind[2],
                byKind[1],
                byKind[2],
                previousFrom,
                previousTo,
                staff);
    }

    /**
     * @param customerId 고객 없이 마감한 결제면 {@code null} (E3)
     * @param customerName 고객 없음 · 삭제된 고객이면 {@code null}
     * @param customerDeleted 삭제된 고객 (C12)
     * @param staff 이 결제의 담당 스탭 전부 (조회한 스탭 포함, 원장 먼저). 삭제한 스탭도 이름 그대로 (F83)
     */
    public record JointPayment(
            long id,
            LocalDateTime paidAt,
            long amount,
            long reservationId,
            Long customerId,
            String customerName,
            boolean customerDeleted,
            List<StaffRef> staff) {}

    public record StaffRef(long id, String name) {}

    /**
     * 한 스탭의 기간 안 공동 시술 결제 (Keepsy #611). 결제일 기준, 취소 제외 (F24).
     *
     * @param to 포함
     * @throws ApiException 매장에 없는 스탭이면 {@code not_found} (NFR-03)
     */
    @Transactional(readOnly = true)
    public List<JointPayment> jointPayments(
            long shopId, long staffId, LocalDate from, LocalDate to) {
        Map<String, Object> p =
                Map.of(
                        "shopId",
                        shopId,
                        "staffId",
                        staffId,
                        "fromAt",
                        from.atStartOfDay(),
                        "toExclusiveAt",
                        to.plusDays(1).atStartOfDay());
        Integer found =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM staff WHERE id = :staffId AND shop_id = :shopId",
                        p,
                        Integer.class);
        if (found == null || found == 0) {
            throw new ApiException(ErrorCode.NOT_FOUND, "스탭을 찾을 수 없습니다");
        }

        Map<Long, JointPayment> payments = new LinkedHashMap<>();
        jdbc.query(
                JOINT_PAYMENTS_SQL,
                p,
                rs -> {
                    long id = rs.getLong("id");
                    JointPayment payment = payments.get(id);
                    if (payment == null) {
                        payment =
                                new JointPayment(
                                        id,
                                        rs.getObject("paid_at", LocalDateTime.class),
                                        rs.getLong("amount"),
                                        rs.getLong("reservation_id"),
                                        rs.getObject("customer_id", Long.class),
                                        rs.getString("customer_name"),
                                        rs.getBoolean("customer_deleted"),
                                        new ArrayList<>());
                        payments.put(id, payment);
                    }
                    payment.staff()
                            .add(new StaffRef(rs.getLong("staff_id"), rs.getString("staff_name")));
                });
        return List.copyOf(payments.values());
    }

    /** 관찰 종료일이 {@code endFrom} ~ {@code endTo}(최대 {@code lastEnd})인 기준 방문을 스탭별로 평가한다 */
    private Map<Long, Revisit> revisits(
            long shopId, LocalDate endFrom, LocalDate endTo, LocalDate lastEnd) {
        LocalDate end = endTo.isBefore(lastEnd) ? endTo : lastEnd;
        Map<Long, Revisit> result = new HashMap<>();
        if (end.isBefore(endFrom)) {
            return result;
        }
        jdbc.query(
                REVISIT_SQL,
                Map.of(
                        "shopId",
                        shopId,
                        "basisFrom",
                        endFrom.minusDays(OBSERVATION_DAYS),
                        "basisTo",
                        end.minusDays(OBSERVATION_DAYS),
                        "days",
                        OBSERVATION_DAYS),
                rs -> {
                    result.put(
                            rs.getLong("staff_id"),
                            new Revisit(
                                    rs.getLong("evaluated"),
                                    rs.getLong("shop_revisit"),
                                    rs.getLong("same_staff_revisit")));
                });
        return result;
    }
}
