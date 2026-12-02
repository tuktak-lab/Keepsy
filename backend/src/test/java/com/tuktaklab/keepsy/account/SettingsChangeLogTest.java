package com.tuktaklab.keepsy.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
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

/** 스탭 · 설정 변경 이력 (Keepsy #577). 실제 MySQL에서 돈다. 모의 데이터만 쓴다. */
@SpringBootTest
@AutoConfigureMockMvc
class SettingsChangeLogTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;

    private TestShopData data;
    private long shop;
    private long owner;
    private long member;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        owner = data.staff(shop, "ACTIVE", true);
        member = data.staff(shop, "ACTIVE", false);
        jdbc.update("UPDATE staff SET name = '모의 원장' WHERE id = ?", owner);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    /** 근무자 = 직원, 원장 PIN 인증 여부만 바꾼다 */
    private MockHttpSession session(boolean ownerPin) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
        shopSession.setCurrentStaffId(session, member);
        if (ownerPin) {
            shopSession.setPin(session, owner, LocalDateTime.now().plusMinutes(5));
        }
        return session;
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
    void 스탭_PIN_변경은_변경됨만_남기고_PIN과_해시는_남기지_않는다() throws Exception {
        mvc.perform(
                        put("/api/staff/{id}/pin", member)
                                .session(session(true))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"pin\":\"482915\"}"))
                .andExpect(status().isNoContent());

        String hash =
                jdbc.queryForObject(
                        "SELECT pin_hash FROM staff WHERE id = ?", String.class, member);
        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("target_type", "STAFF")
                            .containsEntry("target_id", member)
                            .containsEntry("action", "UPDATE")
                            .containsEntry("staff_id", owner);
                    String json = row.get("before_json") + " " + row.get("after_json");
                    assertThat(json).contains("__CHANGED__").doesNotContain("482915");
                    assertThat(json).doesNotContain(hash);
                });
    }

    @Test
    void 스탭_수정은_바뀐_필드만_원장_PIN_스탭과_이름으로_남긴다() throws Exception {
        mvc.perform(
                        patch("/api/staff/{id}", member)
                                .session(session(true))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"새 이름\"}"))
                .andExpect(status().isOk());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("staff_id", owner)
                            .containsEntry("staff_name", "모의 원장")
                            .containsEntry("actor_type", "STAFF")
                            .containsEntry("access", "OWNER_PIN")
                            .containsEntry("action", "UPDATE");
                    assertThat((String) row.get("before_json"))
                            .contains("\"name\"")
                            .contains("스탭")
                            .doesNotContain("lockedFeatureAllowed");
                    assertThat((String) row.get("after_json")).contains("새 이름");
                });
    }

    @Test
    void 기능_잠금을_바꾸면_잠긴_목록_전후가_남는다() throws Exception {
        jdbc.update("UPDATE shop SET pin_locked_features = '' WHERE id = ?", shop);

        mvc.perform(
                        put("/api/feature-locks")
                                .session(session(true))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"features\":{\"CAMPAIGN_VIEW\":\"PIN\"}}"))
                .andExpect(status().isNoContent());

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat(row)
                            .containsEntry("target_type", "FEATURE_LOCK")
                            .containsEntry("target_id", shop)
                            .containsEntry("action", "UPDATE");
                    assertThat((String) row.get("before_json"))
                            .contains("\"locked\"")
                            .doesNotContain("CAMPAIGN_VIEW");
                    assertThat((String) row.get("after_json")).contains("CAMPAIGN_VIEW");
                });
    }

    @Test
    void 원장_PIN이_없어_403이면_남기지_않는다() throws Exception {
        mvc.perform(
                        patch("/api/staff/{id}", member)
                                .session(session(false))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"새 이름\"}"))
                .andExpect(status().isForbidden());

        assertThat(logs()).isEmpty();
    }
}
