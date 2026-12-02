package com.tuktaklab.keepsy.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.support.TestShopData;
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

/** 고객 변경 이력 (Keepsy #577). 실제 MySQL에서 돈다. 모의 데이터만 쓴다. */
@SpringBootTest
@AutoConfigureMockMvc
class CustomerChangeLogTest {

    private static final String REGISTER =
            """
            {"name":"모의 고객","phone":"010-0000-%s","consents":["PRIVACY"],"consentMethod":"TABLET"}
            """;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;

    private TestShopData data;
    private long shop;
    private long worker;
    private long pinStaff;
    private long owner;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        worker = data.staff(shop, "ACTIVE", false);
        pinStaff = data.staff(shop, "ACTIVE", false);
        owner = data.staff(shop, "ACTIVE", true);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    /** 현재 근무자는 worker, PIN 인증은 pin */
    private MockHttpSession session(long pin) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, worker);
        shopSession.setPin(session, pin, LocalDateTime.now().plusMinutes(5));
        return session;
    }

    private void lock(String features) {
        jdbc.update("UPDATE shop SET pin_locked_features = ? WHERE id = ?", features, shop);
    }

    private List<Map<String, Object>> logs() {
        return jdbc.queryForList(
                "SELECT staff_id, staff_name, actor_type, access, target_type, target_id, action,"
                        + " CAST(before_json AS CHAR) AS before_json,"
                        + " CAST(after_json AS CHAR) AS after_json"
                        + " FROM change_log WHERE shop_id = ? ORDER BY id",
                shop);
    }

    @Test
    void 공용_기능으로_등록하면_현재_근무자로_남기고_번호는_마스킹한다() throws Exception {
        lock("");

        mvc.perform(
                        post("/api/customers")
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REGISTER.formatted("1234")))
                .andExpect(status().isCreated());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", worker)
                            .containsEntry("staff_name", "스탭")
                            .containsEntry("actor_type", "STAFF")
                            .containsEntry("access", "PUBLIC")
                            .containsEntry("target_type", "CUSTOMER")
                            .containsEntry("action", "CREATE")
                            .containsEntry("before_json", null);
                    assertThat((String) row.get("after_json"))
                            .contains("010-****-1234")
                            .contains("__CHANGED__")
                            .doesNotContain("010-0000-1234")
                            .doesNotContain("모의 고객");
                });
    }

    @Test
    void 잠긴_기능으로_등록하면_PIN_인증_스탭으로_남긴다() throws Exception {
        lock("CUSTOMER_WRITE");

        mvc.perform(
                        post("/api/customers")
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REGISTER.formatted("1235")))
                .andExpect(status().isCreated());

        assertThat(logs())
                .singleElement()
                .satisfies(row ->
                        assertThat(row)
                                .containsEntry("staff_id", pinStaff)
                                .containsEntry("access", "PIN"));
    }

    @Test
    void 수정은_바뀐_필드만_남긴다() throws Exception {
        lock("");
        long customer = data.customer(shop, false, null); // 010-0000-0001

        mvc.perform(
                        patch("/api/customers/{id}", customer)
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {"name":"모의 고객","phone":"010-0000-9999","birthYear":1990}
                                        """))
                .andExpect(status().isNoContent());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("target_id", customer)
                            .containsEntry("action", "UPDATE");
                    assertThat((String) row.get("before_json"))
                            .contains("010-****-0001")
                            .contains("birthYear")
                            .doesNotContain("name");
                    assertThat((String) row.get("after_json"))
                            .contains("010-****-9999")
                            .contains("1990")
                            .doesNotContain("name");
                });
    }

    @Test
    void 실패한_요청은_남기지_않는다() throws Exception {
        lock("");
        long customer = data.customer(shop, false, null);

        // 검증 실패 400
        mvc.perform(
                        post("/api/customers")
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {"name":"모의 고객","phone":"010-0000-1236","consents":["MARKETING"],"consentMethod":"TABLET"}
                                        """))
                .andExpect(status().isBadRequest());
        // 다른 매장 · 없는 고객 404
        mvc.perform(
                        patch("/api/customers/{id}", customer + 100_000)
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"모의 고객\"}"))
                .andExpect(status().isNotFound());
        // 같은 번호 중복 409: 저장 뒤 실패라 롤백
        mvc.perform(
                        post("/api/customers")
                                .session(session(pinStaff))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REGISTER.formatted("0001")))
                .andExpect(status().isConflict());

        assertThat(logs()).isEmpty();
    }

    @Test
    void 예약_제한은_원장_PIN으로_사유는_변경됨만_남긴다() throws Exception {
        long customer = data.customer(shop, false, null);

        mvc.perform(
                        put("/api/customers/{id}/booking-restriction", customer)
                                .session(session(owner))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"restricted\":true,\"reason\":\"모의 사유\"}"))
                .andExpect(status().isNoContent());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", owner)
                            .containsEntry("access", "OWNER_PIN");
                    assertThat((String) row.get("after_json"))
                            .contains("true")
                            .contains("__CHANGED__")
                            .doesNotContain("모의 사유");
                });
    }

    @Test
    void 삭제는_마스킹한_요약으로_남는다() throws Exception {
        long customer = data.customer(shop, false, null);

        mvc.perform(delete("/api/customers/{id}", customer).session(session(owner)).with(csrf()))
                .andExpect(status().isNoContent());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", owner)
                            .containsEntry("action", "DELETE")
                            .containsEntry("after_json", null);
                    assertThat((String) row.get("before_json"))
                            .contains("010-****-0001")
                            .doesNotContain("모의 고객");
                });
    }
}
