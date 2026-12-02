package com.tuktaklab.keepsy.visit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.reservation.NewReservation;
import com.tuktaklab.keepsy.reservation.ReservationAppService;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 예약 · 방문 · 결제 변경 이력 (Keepsy #577). 작업자는 서버 세션 기준(공용은 현재 근무자, 잠긴 기능은 PIN 스탭), 수정은 바뀐 필드만. 실제
 * MySQL에서 돈다. 모의 데이터만 쓴다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class VisitChangeLogTest {

    private static final LocalDate DAY = LocalDate.of(2026, 11, 3);

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;
    @Autowired ReservationAppService reservations;
    @Autowired VisitAppService visits;

    private TestShopData data;
    private long shop;
    private long worker;
    private long pinStaff;
    private long gel;
    private long customer;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        worker = data.staff(shop, "ACTIVE", false);
        pinStaff = data.staff(shop, "ACTIVE", false);
        gel = data.menu(shop, 60);
        customer = data.customer(shop, false, null);
        jdbc.update("UPDATE staff SET name = '모의 PIN 스탭' WHERE id = ?", pinStaff);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    /** 현재 근무자는 worker, PIN 인증은 pinStaff */
    private MockHttpSession session() {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, worker);
        shopSession.setPin(session, pinStaff, LocalDateTime.now().plusMinutes(5));
        return session;
    }

    private void lock(String features) {
        jdbc.update("UPDATE shop SET pin_locked_features = ? WHERE id = ?", features, shop);
    }

    private long reserve(int hour) {
        return reservations.create(
                shop,
                new NewReservation(
                        customer,
                        worker,
                        DAY.atTime(hour, 0),
                        null,
                        null,
                        false,
                        null,
                        List.of(gel)),
                false);
    }

    private List<Map<String, Object>> logs(String targetType) {
        return jdbc.queryForList(
                "SELECT staff_id, staff_name, actor_type, access, target_id, action,"
                        + " CAST(before_json AS CHAR) AS before_json,"
                        + " CAST(after_json AS CHAR) AS after_json"
                        + " FROM change_log WHERE shop_id = ? AND target_type = ? ORDER BY id",
                shop,
                targetType);
    }

    @Test
    void 공용_기능으로_예약을_등록하면_현재_근무자로_남긴다() throws Exception {
        lock("");

        mvc.perform(
                        post("/api/reservations")
                                .session(session())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {"customerId":%d,"staffId":%d,"startAt":"2026-12-20T11:00:00+09:00",
                                         "memo":"모의 메모","serviceMenuIds":[%d]}
                                        """
                                                .formatted(customer, worker, gel)))
                .andExpect(status().isCreated());

        assertThat(logs("RESERVATION"))
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", worker)
                            .containsEntry("actor_type", "STAFF")
                            .containsEntry("access", "PUBLIC")
                            .containsEntry("action", "CREATE")
                            .containsEntry("before_json", null);
                    // 메모 본문은 남기지 않는다
                    assertThat((String) row.get("after_json"))
                            .contains("__CHANGED__")
                            .doesNotContain("모의 메모");
                });
    }

    @Test
    void 잠긴_결제_수정은_PIN_스탭으로_바뀐_금액만_남긴다() throws Exception {
        lock("PAYMENT_EDIT");
        long reservationId = reserve(11);
        visits.close(
                shop,
                reservationId,
                new Closing(null, 50000, PaymentMethod.CARD, null, false),
                worker);
        long paymentId =
                jdbc.queryForObject(
                        "SELECT id FROM payment WHERE reservation_id = ?",
                        Long.class,
                        reservationId);

        mvc.perform(
                        patch("/api/payments/{id}", paymentId)
                                .session(session())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"amount\":45000,\"method\":\"CARD\"}"))
                .andExpect(status().isNoContent());

        assertThat(logs("PAYMENT"))
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", pinStaff)
                            .containsEntry("staff_name", "모의 PIN 스탭")
                            .containsEntry("access", "PIN")
                            .containsEntry("target_id", paymentId)
                            .containsEntry("action", "UPDATE");
                    assertThat((String) row.get("before_json"))
                            .contains("50000")
                            .doesNotContain("method");
                    assertThat((String) row.get("after_json"))
                            .contains("45000")
                            .doesNotContain("method");
                });
    }

    @Test
    void 방문_정정으로_담당_스탭을_바꾸면_전후_스탭을_남긴다() throws Exception {
        lock("");
        long visitId = visits.completeWithoutPayment(shop, reserve(11), null);

        mvc.perform(
                        patch("/api/visits/{id}", visitId)
                                .session(session())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"services\":[{\"serviceMenuId\":%d,\"staffId\":%d,\"cycleExcluded\":false}]}"
                                                .formatted(gel, pinStaff)))
                .andExpect(status().isNoContent());

        assertThat(logs("VISIT"))
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", worker)
                            .containsEntry("target_id", visitId)
                            .containsEntry("action", "UPDATE");
                    assertThat((String) row.get("before_json"))
                            .contains("\"staffIds\": [" + worker + "]");
                    assertThat((String) row.get("after_json"))
                            .contains("\"staffIds\": [" + pinStaff + "]");
                });
    }

    @Test
    void 실패한_요청은_이력을_남기지_않는다() throws Exception {
        lock("");
        long reservationId = reserve(11);
        reservations.cancel(shop, reservationId);

        // 이미 취소된 예약을 다시 취소하면 409
        mvc.perform(
                        post("/api/reservations/{id}/cancel", reservationId)
                                .session(session())
                                .with(csrf()))
                .andExpect(status().isConflict());
        // 없는 결제 수정은 404
        mvc.perform(
                        patch("/api/payments/{id}", 999_999_999L)
                                .session(session())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"amount\":1000,\"method\":\"CASH\"}"))
                .andExpect(status().isNotFound());

        assertThat(
                        jdbc.queryForObject(
                                "SELECT COUNT(*) FROM change_log WHERE shop_id = ?",
                                Integer.class,
                                shop))
                .isZero();
    }
}
