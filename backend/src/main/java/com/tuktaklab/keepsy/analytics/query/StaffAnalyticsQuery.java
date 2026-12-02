package com.tuktaklab.keepsy.analytics.query;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 직원별 성과: 매출 귀속 · 시술 · 방문 · 고객 실적 (Keepsy #573, FR-ANL-05 · 06). 결제 · 방문 · 스탭을 함께 세는 화면용 횡단 조회라 조회
 * 전용 SQL로 DB에서 집계한다 (DEVELOPMENT 4장 「도메인 연동」, NFR-01). 비율은 화면이 계산한다.
 */
@Repository
@RequiredArgsConstructor
public class StaffAnalyticsQuery {

    /**
     * @param revenue 매장 전체 매출. {@code attributedRevenue + jointRevenue + unattributedRevenue}와 같다
     */
    public record StaffAnalytics(
            long revenue,
            long attributedRevenue,
            long jointRevenue,
            long unattributedRevenue,
            List<StaffRow> staff) {}

    /**
     * @param revenue 이 스탭 혼자 담당한 결제의 합 (공동 시술 매출은 나누지 않는다)
     * @param customerCount 고객 없는 방문은 빠진다 (E3)
     */
    public record StaffRow(
            long id,
            String name,
            boolean owner,
            String status,
            long revenue,
            long serviceCount,
            long visitCount,
            long customerCount) {}

    /**
     * 결제마다 담당 스탭 수(n)와, 한 명이면 그 스탭. 담당 = 그 결제의 방문 · 예약에 붙은 시술의 스탭. 없으면(같은 날 방문 합침 C6 · 방문 수정 F25로
     * 시술의 예약이 바뀐 경우) 그 방문 전체 시술의 스탭으로 다시 찾는다. 결제 단위로 먼저 센 뒤 더해 한 결제를 두 번 더하지 않는다. 매출 조건은 매장 기본 지표와
     * 같다 (F24, {@link ShopSummaryQuery}).
     */
    private static final String REVENUE_SQL =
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
                    + "   AND p.id NOT IN (SELECT payment_id FROM matched)),"
                    + " per_payment AS (SELECT p.amount, LEAST(COUNT(o.staff_id), 2) AS kind,"
                    + "   CASE WHEN COUNT(o.staff_id) = 1 THEN MIN(o.staff_id) END AS solo_staff_id"
                    + "   FROM p LEFT JOIN owners o ON o.payment_id = p.id GROUP BY p.id, p.amount)"
                    + " SELECT kind, solo_staff_id AS staff_id, SUM(amount) AS amount"
                    + " FROM per_payment GROUP BY kind, solo_staff_id";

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
     * @param to 포함
     */
    @Transactional(readOnly = true)
    public StaffAnalytics find(long shopId, LocalDate from, LocalDate to) {
        Map<String, Object> p =
                Map.of(
                        "shopId", shopId,
                        "from", from,
                        "to", to,
                        "fromAt", from.atStartOfDay(),
                        "toExclusiveAt", to.plusDays(1).atStartOfDay());

        long[] byKind = new long[3]; // 0 미귀속, 1 혼자 담당, 2 공동 시술
        Map<Long, Long> revenueByStaff = new HashMap<>();
        jdbc.query(
                REVENUE_SQL,
                p,
                rs -> {
                    int kind = rs.getInt("kind");
                    long amount = rs.getLong("amount");
                    byKind[kind] += amount;
                    if (kind == 1) {
                        revenueByStaff.put(rs.getLong("staff_id"), amount);
                    }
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
                    long[] work = workByStaff.get(id);
                    if (!"ACTIVE".equals(status) && revenue == null && work == null) {
                        return;
                    }
                    staff.add(
                            new StaffRow(
                                    id,
                                    rs.getString("name"),
                                    rs.getBoolean("owner"),
                                    status,
                                    revenue == null ? 0 : revenue,
                                    work == null ? 0 : work[0],
                                    work == null ? 0 : work[1],
                                    work == null ? 0 : work[2]));
                });

        return new StaffAnalytics(
                byKind[0] + byKind[1] + byKind[2], byKind[1], byKind[2], byKind[0], staff);
    }
}
