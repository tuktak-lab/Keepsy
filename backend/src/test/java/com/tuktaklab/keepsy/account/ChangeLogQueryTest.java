package com.tuktaklab.keepsy.account;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;

/** 변경 이력 조회 (Keepsy #577): 원장 PIN 전용, 필터 · 최신순 페이지, 매장 격리, 수정 · 삭제 경로 없음. 모의 데이터만 쓴다. */
@SpringBootTest
@AutoConfigureMockMvc
class ChangeLogQueryTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;

    private TestShopData data;
    private long shop;
    private long owner;
    private long staff;
    private long otherShop;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        owner = data.staff(shop, "ACTIVE", true);
        staff = data.staff(shop, "ACTIVE", false);
        otherShop = data.shop();
        long otherStaff = data.staff(otherShop, "ACTIVE", true);

        insertLog(shop, owner, "STAFF", "UPDATE", LocalDateTime.of(2026, 11, 1, 10, 0));
        insertLog(shop, staff, "RESERVATION", "CREATE", LocalDateTime.of(2026, 11, 2, 10, 0));
        insertLog(shop, staff, "PAYMENT", "CANCEL", LocalDateTime.of(2026, 11, 3, 10, 0));
        insertLog(otherShop, otherStaff, "PAYMENT", "CANCEL", LocalDateTime.of(2026, 11, 3, 11, 0));
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    private void insertLog(
            long shopId, long staffId, String type, String action, LocalDateTime at) {
        jdbc.update(
                "INSERT INTO change_log (shop_id, staff_id, staff_name, actor_type, access,"
                        + " target_type, target_id, action, before_json, after_json, changed_at)"
                        + " VALUES (?, ?, '스탭', 'STAFF', 'PIN', ?, 1, ?, '{\"amount\": 1}', '{\"amount\": 2}', ?)",
                shopId,
                staffId,
                type,
                action,
                at);
    }

    private MockHttpSession session(Long pinStaff) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, staff);
        if (pinStaff != null) {
            shopSession.setPin(session, pinStaff, LocalDateTime.now().plusMinutes(5));
        }
        return session;
    }

    @Test
    void 원장_PIN이면_이_매장_이력만_최신순으로_준다() throws Exception {
        mvc.perform(get("/api/change-logs").session(session(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.items[0].targetType").value("PAYMENT"))
                .andExpect(jsonPath("$.items[0].before.amount").value(1))
                .andExpect(jsonPath("$.items[0].after.amount").value(2))
                .andExpect(jsonPath("$.items[2].targetType").value("STAFF"));
    }

    @Test
    void 직원_기간_유형_동작으로_거른다() throws Exception {
        mvc.perform(
                        get("/api/change-logs")
                                .param("staffId", String.valueOf(staff))
                                .param("from", "2026-11-02")
                                .param("to", "2026-11-02")
                                .session(session(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].targetType").value("RESERVATION"));
        mvc.perform(
                        get("/api/change-logs")
                                .param("targetType", "PAYMENT")
                                .param("action", "CANCEL")
                                .session(session(owner)))
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    void 페이지로_나눠_준다() throws Exception {
        mvc.perform(
                        get("/api/change-logs")
                                .param("page", "1")
                                .param("size", "2")
                                .session(session(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.items.length()").value(1));
    }

    @Test
    void 원장이_아닌_PIN이나_PIN_없이는_볼_수_없다() throws Exception {
        mvc.perform(get("/api/change-logs").session(session(staff)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("owner_pin_required"));
        mvc.perform(get("/api/change-logs").session(session(null)))
                .andExpect(status().isForbidden());
    }

    @Test
    void 잘못된_조건은_invalid() throws Exception {
        mvc.perform(
                        get("/api/change-logs")
                                .param("from", "2026-11-03")
                                .param("to", "2026-11-01")
                                .session(session(owner)))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/change-logs").param("action", "DROP").session(session(owner)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void 이력을_고치거나_지우는_경로는_없다() throws Exception {
        mvc.perform(delete("/api/change-logs/1").session(session(owner)))
                .andExpect(status().is4xxClientError());
        mvc.perform(put("/api/change-logs/1").session(session(owner)))
                .andExpect(status().is4xxClientError());
    }
}
