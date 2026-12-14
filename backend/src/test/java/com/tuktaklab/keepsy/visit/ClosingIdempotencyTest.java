package com.tuktaklab.keepsy.visit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.jayway.jsonpath.JsonPath;
import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.reservation.NewReservation;
import com.tuktaklab.keepsy.reservation.ReservationAppService;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 시술 마감 카드 저장의 멱등 키 (Keepsy #689). 같은 {@code Idempotency-Key}로 다시 오면(재시도 · 더블클릭) 결제를 더 만들지 않는다. 실제
 * 커밋이 필요해 테스트에 트랜잭션을 걸지 않고 {@link TestShopData}로 정리한다. 실제 MySQL에서 돈다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class ClosingIdempotencyTest {

    private static final LocalDate DAY = LocalDate.of(2026, 11, 3);
    private static final String BODY = "{\"amount\": 50000, \"method\": \"CARD\"}";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;
    @Autowired ReservationAppService reservations;

    @Autowired VisitAppService visits;

    private TestShopData data;
    private long shop;
    private long staff;
    private long gel;
    private long customer;
    private long reservation;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        staff = data.staff(shop, "ACTIVE", false);
        gel = data.menu(shop, 60);
        customer = data.customer(shop, false, null);
        reservation = reserve(DAY.atTime(11, 0));
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    @Test
    void 같은_키로_순차로_두_번_마감하면_결제는_1건이고_같은_visitId() throws Exception {
        MockHttpServletResponse first = close("key-1", BODY);
        MockHttpServletResponse second = close("key-1", BODY);

        assertThat(first.getStatus()).isEqualTo(200);
        assertThat(second.getStatus()).isEqualTo(200);
        assertThat(visitId(second)).isEqualTo(visitId(first));
        assertThat(payments()).isEqualTo(1);
    }

    @Test
    void 같은_키로_확정_예약_첫_마감이_동시에_두_번_와도_결제는_1건() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start = new CountDownLatch(1);
            Future<MockHttpServletResponse> a =
                    pool.submit(() -> {
                        start.await();
                        return close("key-1", BODY);
                    });
            Future<MockHttpServletResponse> b =
                    pool.submit(() -> {
                        start.await();
                        return close("key-1", BODY);
                    });
            start.countDown();
            MockHttpServletResponse ra = a.get(10, TimeUnit.SECONDS);
            MockHttpServletResponse rb = b.get(10, TimeUnit.SECONDS);

            assertThat(ra.getStatus()).isEqualTo(200);
            assertThat(rb.getStatus()).isEqualTo(200);
            assertThat(visitId(rb)).isEqualTo(visitId(ra));
        } finally {
            pool.shutdownNow();
        }
        System.out.printf("[ClosingIdempotencyTest] 같은 키 동시 마감 2번 → 결제 %d건%n", payments());
        assertThat(payments()).isEqualTo(1);
    }

    @Test
    void 헤더가_없거나_키가_다르면_지금처럼_추가_결제가_된다() throws Exception {
        assertThat(close(null, BODY).getStatus()).isEqualTo(200);
        assertThat(close(null, BODY).getStatus()).isEqualTo(200);
        assertThat(close("key-1", BODY).getStatus()).isEqualTo(200);
        assertThat(close("key-2", BODY).getStatus()).isEqualTo(200);

        assertThat(payments()).isEqualTo(4);
    }

    @Test
    void 같은_키인데_금액이나_결제_수단이_다르면_conflict() throws Exception {
        close("key-1", BODY);

        assertError(close("key-1", "{\"amount\": 45000, \"method\": \"CARD\"}"), 409, "conflict");
        assertError(close("key-1", "{\"amount\": 50000, \"method\": \"CASH\"}"), 409, "conflict");
        assertThat(payments()).isEqualTo(1);
    }

    @Test
    void 같은_키를_다른_예약_마감에_쓰면_conflict() throws Exception {
        long other = reserve(DAY.atTime(13, 0));
        close("key-1", BODY);

        assertError(close(other, "key-1", BODY), 409, "conflict");
        assertThat(
                        jdbc.queryForObject(
                                "SELECT status FROM reservation WHERE id = ?", String.class, other))
                .isEqualTo("CONFIRMED");
    }

    @Test
    void 방문_삭제로_되돌린_마감의_키로_다시_오면_conflict() throws Exception {
        long visitId = visitId(close("key-1", BODY));
        visits.deleteVisit(shop, visitId); // 예약은 확정으로 돌아가고 결제는 취소 · 방문 연결 해제 (F8)

        assertError(close("key-1", BODY), 409, "conflict");
        assertThat(payments()).isEqualTo(1);
    }

    @Test
    void 결제만_취소된_마감의_키로_다시_오면_그_방문을_돌려주고_결제를_더_만들지_않는다() throws Exception {
        long visitId = visitId(close("key-1", BODY));
        visits.cancelPayment(
                shop,
                jdbc.queryForObject("SELECT id FROM payment WHERE shop_id = ?", Long.class, shop));

        MockHttpServletResponse again = close("key-1", BODY);

        assertThat(again.getStatus()).isEqualTo(200);
        assertThat(visitId(again)).isEqualTo(visitId);
        assertThat(payments()).isEqualTo(1);
    }

    @Test
    void 키_형식이_틀리면_invalid() throws Exception {
        for (String key : List.of("", "키", "a b", "a.b", "a".repeat(65))) {
            assertError(close(key, BODY), 400, "invalid");
        }
        assertThat(close("A-z_0".repeat(12) + "abcd", BODY).getStatus()).isEqualTo(200); // 64자
        assertThat(payments()).isEqualTo(1);
    }

    private long reserve(LocalDateTime startAt) {
        return reservations.create(
                shop,
                new NewReservation(customer, staff, startAt, null, null, false, null, List.of(gel)),
                false);
    }

    private MockHttpServletResponse close(String key, String json) throws Exception {
        return close(reservation, key, json);
    }

    private MockHttpServletResponse close(long reservationId, String key, String json)
            throws Exception {
        MockHttpServletRequestBuilder req =
                post("/api/reservations/{id}/closing", reservationId)
                        .session(session())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json);
        if (key != null) {
            req.header("Idempotency-Key", key);
        }
        return mvc.perform(req).andReturn().getResponse();
    }

    private static void assertError(MockHttpServletResponse r, int status, String code)
            throws Exception {
        assertThat(r.getStatus()).isEqualTo(status);
        assertThat((String) JsonPath.read(r.getContentAsString(), "$.error.code")).isEqualTo(code);
    }

    /** 매장 로그인 + 현재 근무자 (세션을 직접 채운다) */
    private MockHttpSession session() {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, staff);
        return session;
    }

    private static long visitId(MockHttpServletResponse r) throws Exception {
        return ((Number) JsonPath.read(r.getContentAsString(), "$.visitId")).longValue();
    }

    private int payments() {
        return jdbc.queryForObject(
                "SELECT count(*) FROM payment WHERE shop_id = ?", Integer.class, shop);
    }
}
