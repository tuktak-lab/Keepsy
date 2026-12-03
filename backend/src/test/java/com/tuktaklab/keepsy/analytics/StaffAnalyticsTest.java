package com.tuktaklab.keepsy.analytics;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.common.time.TimeConfig;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * 직원별 성과 (Keepsy #573). 답을 아는 모의 데이터로 2026년 10월을 직접 지정해 매출 귀속 · 시술 · 방문 · 고객 실적을 확인한다 (DEVELOPMENT
 * 7장 「지표 계산 검증」).
 */
@SpringBootTest
@AutoConfigureMockMvc
class StaffAnalyticsTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;

    private TestShopData data;
    private long shop;
    private long owner;
    private long a;
    private long b;
    private long c;
    private long idle;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        owner = data.staff(shop, "ACTIVE", true);
        a = data.staff(shop, "ACTIVE", false);
        b = data.staff(shop, "ACTIVE", false);
        c = data.staff(shop, "ACTIVE", false);
        long gone = data.staff(shop, "INACTIVE", false); // 기간에 실적이 없는 삭제 스탭 → 목록에서 뺀다
        idle = data.staff(shop, "ACTIVE", false); // 실적 없는 스탭도 0으로 준다
        long c1 = data.customer(shop, false, null);
        long c2 = data.customer(shop, false, null);
        long c3 = data.customer(shop, false, null);

        // 혼자 담당: A가 시술 2개, 결제 2건 → A 40,000. 취소 · 기간 밖 결제는 뺀다
        long r1 = reservation(c1, a);
        long v1 = visit(c1, "2026-10-05", "NORMAL");
        service(v1, r1, a);
        service(v1, r1, a);
        payment(r1, v1, 30_000, "2026-10-05T12:00", false);
        payment(r1, v1, 10_000, "2026-10-31T23:59:59", false);
        payment(r1, v1, 99_000, "2026-10-05T12:30", true);
        payment(r1, v1, 77_000, "2026-11-01T00:00", false);

        // 공동 시술: A · B → 공동 매출 50,000. 나누지 않는다
        long r2 = reservation(c2, a);
        long v2 = visit(c2, "2026-10-10", "NORMAL");
        service(v2, r2, a);
        service(v2, r2, b);
        payment(r2, v2, 50_000, "2026-10-10T12:00", false);

        // 같은 날 방문 합침(C6) 뒤 방문 수정(F25)으로 원장 예약(r4)의 시술이 가장 이른 예약 r3에 붙음.
        // r4 결제는 예약으로 못 찾아 같은 방문의 담당(B)으로 다시 찾는다 → B 7,000 + 20,000
        long r3 = reservation(c3, b);
        long r4 = reservation(c3, owner);
        long v3 = visit(c3, "2026-10-12", "NORMAL");
        service(v3, r3, b);
        payment(r3, v3, 7_000, "2026-10-12T12:00", false);
        payment(r4, v3, 20_000, "2026-10-12T13:00", false);

        // 담당을 못 찾은 결제(데이터 오류) 5,000 → 매장 매출에만 들어간다
        payment(r1, null, 5_000, "2026-10-13T12:00", false);

        // 고객 없는 방문: 원장 매출 · 시술 · 방문에는 넣고 고객 수에서는 뺀다 (E3)
        long r5 = reservation(null, owner);
        long v5 = visit(null, "2026-10-15", "NORMAL");
        service(v5, r5, owner);
        payment(r5, v5, 15_000, "2026-10-15T12:00", false);

        // 삭제한 스탭 C의 과거 실적은 그대로 (F83)
        long r6 = reservation(c1, c);
        long v6 = visit(c1, "2026-10-20", "NORMAL");
        service(v6, r6, c);
        payment(r6, v6, 8_000, "2026-10-20T12:00", false);
        jdbc.update("UPDATE staff SET status = 'INACTIVE' WHERE id IN (?, ?)", c, gone);

        // CSV로 가져온 방문은 시술 · 방문 · 고객 실적에서 뺀다 · 기간 밖 방문도 뺀다
        service(visit(c2, "2026-10-08", "IMPORT"), null, a);
        service(visit(c3, "2026-11-01", "NORMAL"), r1, a);

        // 다른 매장은 섞이지 않는다 (NFR-03)
        long other = data.shop();
        long otherStaff = data.staff(other, "ACTIVE", false);
        long otherCustomer = data.customer(other, false, null);
        long or =
                insert(
                        "INSERT INTO reservation (shop_id, customer_id, staff_id, start_at, end_at,"
                                + " status, channel, created_at) VALUES (?, ?, ?, ?, ?, 'COMPLETED',"
                                + " 'PHONE', ?)",
                        other,
                        otherCustomer,
                        otherStaff,
                        START,
                        START.plusHours(1),
                        START);
        long ov =
                insert(
                        "INSERT INTO visit (shop_id, customer_id, visit_date, source)"
                                + " VALUES (?, ?, '2026-10-05', 'NORMAL')",
                        other,
                        otherCustomer);
        jdbc.update(
                "INSERT INTO visit_service (shop_id, visit_id, reservation_id, category, staff_id)"
                        + " VALUES (?, ?, ?, 'NAIL', ?)",
                other,
                ov,
                or,
                otherStaff);
        jdbc.update(
                "INSERT INTO payment (shop_id, reservation_id, visit_id, amount, method, paid_at)"
                        + " VALUES (?, ?, ?, 1000000, 'CARD', '2026-10-05 12:00:00')",
                other,
                or,
                ov);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    private static final LocalDateTime START = LocalDateTime.of(2026, 10, 1, 11, 0);

    private long reservation(Long customer, long staffId) {
        return insert(
                "INSERT INTO reservation (shop_id, customer_id, staff_id, start_at, end_at, status,"
                        + " channel, created_at) VALUES (?, ?, ?, ?, ?, 'COMPLETED', 'PHONE', ?)",
                shop,
                customer,
                staffId,
                START,
                START.plusHours(1),
                START);
    }

    private long visit(Long customer, String date, String source) {
        return insert(
                "INSERT INTO visit (shop_id, customer_id, visit_date, source) VALUES (?, ?, ?, ?)",
                shop,
                customer,
                LocalDate.parse(date),
                source);
    }

    private void service(long visit, Long reservation, long staffId) {
        jdbc.update(
                "INSERT INTO visit_service (shop_id, visit_id, reservation_id, category, staff_id)"
                        + " VALUES (?, ?, ?, 'NAIL', ?)",
                shop,
                visit,
                reservation,
                staffId);
    }

    private void payment(long reservation, Long visit, int amount, String at, boolean canceled) {
        payment(reservation, visit, null, amount, at, canceled);
    }

    private void payment(
            long reservation, Long visit, Long customer, int amount, String at, boolean canceled) {
        jdbc.update(
                "INSERT INTO payment (shop_id, customer_id, reservation_id, visit_id, amount,"
                        + " method, paid_at, canceled) VALUES (?, ?, ?, ?, ?, 'CARD', ?, ?)",
                shop,
                customer,
                reservation,
                visit,
                amount,
                LocalDateTime.parse(at),
                canceled);
    }

    private long insert(String sql, Object... args) {
        KeyHolder key = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    var ps = con.prepareStatement(sql, new String[] {"id"});
                    for (int i = 0; i < args.length; i++) {
                        ps.setObject(i + 1, args[i]);
                    }
                    return ps;
                },
                key);
        return key.getKey().longValue();
    }

    private MockHttpSession session(boolean pin) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, owner);
        if (pin) {
            shopSession.setPin(session, owner, LocalDateTime.now().plusMinutes(5));
        }
        return session;
    }

    private ResultActions october(String path, boolean pin) throws Exception {
        return mvc.perform(
                get(path)
                        .param("period", "CUSTOM")
                        .param("from", "2026-10-01")
                        .param("to", "2026-10-31")
                        .session(session(pin)));
    }

    @Test
    void 결제는_담당_수로_나눠_한_번만_더하고_합계가_매장_매출과_같다() throws Exception {
        // 담당을 못 찾은 결제 5,000원(데이터 오류)은 매장 매출에만 들어가고 따로 내보내지 않는다
        october("/api/analytics/staff", true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.from").value("2026-10-01"))
                .andExpect(jsonPath("$.to").value("2026-10-31"))
                .andExpect(jsonPath("$.revenue").value(145_000))
                .andExpect(jsonPath("$.attributedRevenue").value(90_000))
                .andExpect(jsonPath("$.jointRevenue").value(50_000))
                .andExpect(jsonPath("$.unattributedRevenue").doesNotExist());
        october("/api/analytics/summary", true).andExpect(jsonPath("$.revenue").value(145_000));
    }

    @Test
    void 공동_시술_결제는_참여_스탭마다_나누지_않은_전액과_건수로_준다() throws Exception {
        october("/api/analytics/staff", true)
                .andExpect(status().isOk())
                // A · B 공동 시술 50,000 한 건: 두 사람 모두 50,000 · 1건. 혼자 담당 매출(revenue)에는 넣지 않는다
                .andExpect(jsonPath("$.staff[1].id").value(a))
                .andExpect(jsonPath("$.staff[1].jointRevenue").value(50_000))
                .andExpect(jsonPath("$.staff[1].jointPaymentCount").value(1))
                .andExpect(jsonPath("$.staff[1].revenue").value(40_000))
                .andExpect(jsonPath("$.staff[2].id").value(b))
                .andExpect(jsonPath("$.staff[2].jointRevenue").value(50_000))
                .andExpect(jsonPath("$.staff[2].jointPaymentCount").value(1))
                // 공동 시술에 참여하지 않은 스탭은 0
                .andExpect(jsonPath("$.staff[0].jointRevenue").value(0))
                .andExpect(jsonPath("$.staff[0].jointPaymentCount").value(0))
                .andExpect(jsonPath("$.staff[4].jointRevenue").value(0));
    }

    /** 공동 시술 결제 목록 (#611). 건수 · 합계가 직원별 성과의 공동 시술 값과 같아야 한다 */
    @Test
    void 공동_시술_결제_목록은_참여_스탭_전부와_고객_구분을_최신순으로_준다() throws Exception {
        // 시드의 A · B 공동 시술 50,000에 고객을 붙인다
        jdbc.update(
                "UPDATE payment pay JOIN visit v ON v.id = pay.visit_id"
                        + " SET pay.customer_id = v.customer_id"
                        + " WHERE pay.shop_id = ? AND pay.amount = 50000",
                shop);
        // A · B, 삭제된 고객 (C12)
        long gone = data.customer(shop, false, null);
        long r7 = reservation(gone, a);
        long v7 = visit(gone, "2026-10-25", "NORMAL");
        service(v7, r7, a);
        service(v7, r7, b);
        payment(r7, v7, gone, 30_000, "2026-10-25T12:00", false);
        payment(r7, v7, gone, 20_000, "2026-10-25T12:30", true); // 취소 → 뺀다
        payment(r7, v7, gone, 40_000, "2026-11-01T00:00", false); // 기간 밖 → 뺀다
        jdbc.update(
                "UPDATE customer SET status = 'DELETED', name = NULL, phone = NULL WHERE id = ?",
                gone);
        // 원장 · A, 고객 없음 (E3)
        long r8 = reservation(null, owner);
        long v8 = visit(null, "2026-10-26", "NORMAL");
        service(v8, r8, owner);
        service(v8, r8, a);
        payment(r8, v8, null, 12_000, "2026-10-26T12:00", false);

        october("/api/analytics/staff", true)
                .andExpect(jsonPath("$.staff[1].id").value(a))
                .andExpect(jsonPath("$.staff[1].jointRevenue").value(92_000))
                .andExpect(jsonPath("$.staff[1].jointPaymentCount").value(3));

        october("/api/analytics/staff/" + a + "/joint-payments", true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].paidAt").value("2026-10-26T12:00:00"))
                .andExpect(jsonPath("$[0].amount").value(12_000))
                .andExpect(jsonPath("$[0].reservationId").value(r8))
                .andExpect(jsonPath("$[0].customerId").isEmpty())
                .andExpect(jsonPath("$[0].customerName").isEmpty())
                .andExpect(jsonPath("$[0].customerDeleted").value(false))
                .andExpect(jsonPath("$[0].staff.length()").value(2))
                .andExpect(jsonPath("$[0].staff[0].id").value(owner))
                .andExpect(jsonPath("$[0].staff[0].name").value("스탭"))
                .andExpect(jsonPath("$[0].staff[1].id").value(a))
                .andExpect(jsonPath("$[1].amount").value(30_000))
                .andExpect(jsonPath("$[1].customerId").value(gone))
                .andExpect(jsonPath("$[1].customerName").isEmpty())
                .andExpect(jsonPath("$[1].customerDeleted").value(true))
                .andExpect(jsonPath("$[1].staff[0].id").value(a))
                .andExpect(jsonPath("$[1].staff[1].id").value(b))
                .andExpect(jsonPath("$[2].amount").value(50_000))
                .andExpect(jsonPath("$[2].customerName").value("모의 고객"))
                .andExpect(jsonPath("$[2].customerDeleted").value(false))
                .andExpect(jsonPath("$[2].phone").doesNotExist());

        // 혼자 담당한 결제만 있는 스탭 · 실적 없는 스탭은 빈 배열
        october("/api/analytics/staff/" + c + "/joint-payments", true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        october("/api/analytics/staff/" + idle + "/joint-payments", true)
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void 공동_시술_결제_목록은_다른_매장_없는_스탭이면_not_found_권한_없으면_거부() throws Exception {
        long otherStaff = data.staff(data.shop(), "ACTIVE", false);
        october("/api/analytics/staff/" + otherStaff + "/joint-payments", true)
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("not_found"));
        october("/api/analytics/staff/" + Long.MAX_VALUE + "/joint-payments", true)
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("not_found"));
        october("/api/analytics/staff/" + a + "/joint-payments", false)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("owner_pin_required"));
    }

    @Test
    void 직원별_매출_시술_방문_고객_실적() throws Exception {
        october("/api/analytics/staff", true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.staff.length()").value(5))
                // 원장: 고객 없는 방문 1건. r4 결제는 시술이 B에게 붙어 원장 매출이 아니다
                .andExpect(jsonPath("$.staff[0].id").value(owner))
                .andExpect(jsonPath("$.staff[0].owner").value(true))
                .andExpect(jsonPath("$.staff[0].revenue").value(15_000))
                .andExpect(jsonPath("$.staff[0].serviceCount").value(1))
                .andExpect(jsonPath("$.staff[0].visitCount").value(1))
                .andExpect(jsonPath("$.staff[0].customerCount").value(0))
                // A: 시술 3(v1 2 + 공동 1), 방문 2, 고객 2. 가져온 방문 · 기간 밖 방문은 뺀다
                .andExpect(jsonPath("$.staff[1].id").value(a))
                .andExpect(jsonPath("$.staff[1].revenue").value(40_000))
                .andExpect(jsonPath("$.staff[1].serviceCount").value(3))
                .andExpect(jsonPath("$.staff[1].visitCount").value(2))
                .andExpect(jsonPath("$.staff[1].customerCount").value(2))
                // B: 공동 시술도 방문 · 고객에 들어간다
                .andExpect(jsonPath("$.staff[2].id").value(b))
                .andExpect(jsonPath("$.staff[2].revenue").value(27_000))
                .andExpect(jsonPath("$.staff[2].serviceCount").value(2))
                .andExpect(jsonPath("$.staff[2].visitCount").value(2))
                .andExpect(jsonPath("$.staff[2].customerCount").value(2))
                // 삭제한 스탭의 과거 실적
                .andExpect(jsonPath("$.staff[3].id").value(c))
                .andExpect(jsonPath("$.staff[3].status").value("INACTIVE"))
                .andExpect(jsonPath("$.staff[3].revenue").value(8_000))
                .andExpect(jsonPath("$.staff[3].customerCount").value(1))
                .andExpect(jsonPath("$.staff[4].id").value(idle))
                .andExpect(jsonPath("$.staff[4].revenue").value(0))
                .andExpect(jsonPath("$.staff[4].serviceCount").value(0));
    }

    @Test
    void 원장_PIN_인증이_없으면_허용_직원_PIN이어도_owner_pin_required() throws Exception {
        october("/api/analytics/staff", false)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("owner_pin_required"));

        MockHttpSession staffPin = session(false);
        shopSession.setPin(staffPin, a, LocalDateTime.now().plusMinutes(5));
        mvc.perform(get("/api/analytics/staff").param("period", "THIS_MONTH").session(staffPin))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("owner_pin_required"));
    }

    /** 방문 하나와 담당 스탭별 시술 하나씩 (예약 없이) */
    private void served(Long customer, LocalDate date, String source, long... staffIds) {
        long v = visit(customer, date.toString(), source);
        for (long s : staffIds) {
            service(v, null, s);
        }
    }

    private static LocalDate d(String date) {
        return LocalDate.parse(date);
    }

    /**
     * 60일 재방문 (#576). 6월(30일)을 지정하면 관찰 종료일이 6월인 기준 방문(4/2 ~ 5/1)을 평가하고, 직전 기간은 5/2 ~ 5/31(기준 방문 3/3
     * ~ 4/1)이다.
     */
    @Test
    void 육십일_재방문은_스탭_고객마다_가장_이른_기준_방문으로_센다() throws Exception {
        long k1 = data.customer(shop, false, null);
        served(k1, d("2026-04-10"), "NORMAL", a); // 기준
        served(k1, d("2026-04-20"), "NORMAL", a); // 같은 조합의 두 번째 기준 방문 → 한 번만 평가
        served(k1, d("2026-05-20"), "NORMAL", a); // 40일째 같은 스탭 → 매장 · 같은 스탭 재방문
        long k2 = data.customer(shop, false, null);
        served(k2, d("2026-04-10"), "NORMAL", a);
        served(k2, d("2026-06-09"), "NORMAL", b); // 60일째 다른 스탭 → 매장 재방문만
        long k3 = data.customer(shop, false, null);
        served(k3, d("2026-04-10"), "NORMAL", a);
        served(k3, d("2026-06-10"), "NORMAL", a); // 61일째 → 재방문 아님
        long k4 = data.customer(shop, false, null);
        served(k4, d("2026-04-15"), "NORMAL", a, b); // 공동 시술: A · B 각각 기준 방문
        served(k4, d("2026-05-01"), "NORMAL", b); // A에게는 매장 재방문, B에게는 같은 스탭 재방문
        long k5 = data.customer(shop, false, null);
        served(k5, d("2026-04-10"), "NORMAL", a);
        served(k5, d("2026-05-01"), "IMPORT", a); // 가져온 방문은 재방문이 아니다
        served(data.customer(shop, false, null), d("2026-04-10"), "IMPORT", a); // 기준도 아니다
        served(null, d("2026-04-10"), "NORMAL", a); // 고객 없는 방문은 평가하지 않는다
        long k6 = data.customer(shop, false, null);
        served(k6, d("2026-03-15"), "NORMAL", a); // 직전 기간 기준
        served(k6, d("2026-04-01"), "NORMAL", a); // 직전 기간 재방문. 4/1은 이번 기준 범위 밖

        mvc.perform(
                        get("/api/analytics/staff")
                                .param("period", "CUSTOM")
                                .param("from", "2026-06-01")
                                .param("to", "2026-06-30")
                                .session(session(true)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.observationDays").value(60))
                .andExpect(jsonPath("$.previousFrom").value("2026-05-02"))
                .andExpect(jsonPath("$.previousTo").value("2026-05-31"))
                .andExpect(jsonPath("$.staff.length()").value(4)) // 실적 없는 삭제 스탭은 빠진다
                .andExpect(jsonPath("$.staff[0].revisit.evaluatedCount").value(0))
                .andExpect(jsonPath("$.staff[1].id").value(a))
                .andExpect(jsonPath("$.staff[1].revisit.evaluatedCount").value(5))
                .andExpect(jsonPath("$.staff[1].revisit.shopRevisitCount").value(3))
                .andExpect(jsonPath("$.staff[1].revisit.sameStaffRevisitCount").value(1))
                .andExpect(jsonPath("$.staff[1].previousRevisit.evaluatedCount").value(1))
                .andExpect(jsonPath("$.staff[1].previousRevisit.shopRevisitCount").value(1))
                .andExpect(jsonPath("$.staff[1].previousRevisit.sameStaffRevisitCount").value(1))
                .andExpect(jsonPath("$.staff[2].id").value(b))
                .andExpect(jsonPath("$.staff[2].revisit.evaluatedCount").value(1))
                .andExpect(jsonPath("$.staff[2].revisit.shopRevisitCount").value(1))
                .andExpect(jsonPath("$.staff[2].revisit.sameStaffRevisitCount").value(1))
                .andExpect(jsonPath("$.staff[2].previousRevisit.evaluatedCount").value(0));
    }

    /** 관찰이 끝나지 않은 기준 방문은 빼고, 진행 중인 기간은 어제까지의 길이로 직전 기간을 잡는다. 날짜가 오늘 기준이라 다른 시드와 섞이지 않게 새 매장을 쓴다 */
    @Test
    void 진행_중인_기간은_어제까지만_평가하고_같은_길이로_비교한다() throws Exception {
        shop = data.shop();
        owner = data.staff(shop, "ACTIVE", true);
        LocalDate today = LocalDate.now(TimeConfig.ZONE);
        served(data.customer(shop, false, null), today.minusDays(61), "NORMAL", owner); // 관찰 종료 어제
        served(
                data.customer(shop, false, null),
                today.minusDays(60),
                "NORMAL",
                owner); // 관찰 종료 오늘 → 빼기

        mvc.perform(
                        get("/api/analytics/staff")
                                .param("period", "CUSTOM")
                                .param("from", today.minusDays(9).toString())
                                .param("to", today.plusDays(5).toString())
                                .session(session(true)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.previousFrom").value(today.minusDays(18).toString()))
                .andExpect(jsonPath("$.previousTo").value(today.minusDays(10).toString()))
                .andExpect(jsonPath("$.staff[0].revisit.evaluatedCount").value(1))
                .andExpect(jsonPath("$.staff[0].revisit.shopRevisitCount").value(0));

        // 평가할 날이 없는 오늘: 직전 기간은 어제 하루, 평가 대상 0
        mvc.perform(get("/api/analytics/staff").param("period", "TODAY").session(session(true)))
                .andExpect(jsonPath("$.previousFrom").value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.previousTo").value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.staff[0].revisit.evaluatedCount").value(0));
    }
}
