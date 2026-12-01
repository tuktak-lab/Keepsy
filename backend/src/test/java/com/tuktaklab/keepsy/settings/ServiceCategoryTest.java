package com.tuktaklab.keepsy.settings;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.tuktaklab.keepsy.common.security.ShopSession;
import com.tuktaklab.keepsy.prediction.PredictionAppService;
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
import org.springframework.test.web.servlet.ResultActions;

/** 시술 카테고리 추가 · 수정 · 삭제 (Keepsy #536, FR-SET-02). 실제 MySQL에서 돈다. 모의 데이터만 쓴다. */
@SpringBootTest
@AutoConfigureMockMvc
class ServiceCategoryTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;
    @Autowired PredictionAppService predictions;

    private TestShopData data;
    private long shop;
    private long owner;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        owner = data.staff(shop, "ACTIVE", true);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    private MockHttpSession session(long shopId, long staffId, boolean ownerPin) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(
                                shopId, null, List.of())));
        shopSession.setCurrentStaffId(session, staffId);
        if (ownerPin) {
            shopSession.setPin(session, staffId, LocalDateTime.now().plusMinutes(5));
        }
        return session;
    }

    private MockHttpSession owner() {
        return session(shop, owner, true);
    }

    private ResultActions create(String name, int min, int max) throws Exception {
        return mvc.perform(
                post("/api/service-categories")
                        .session(owner())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                                "{\"name\":\"%s\",\"cycleMinDays\":%d,\"cycleMaxDays\":%d}"
                                        .formatted(name, min, max)));
    }

    private ResultActions patchCategory(String code, String body) throws Exception {
        return mvc.perform(
                patch("/api/service-categories/" + code)
                        .session(owner())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body));
    }

    private ResultActions deleteCategory(String code, String query) throws Exception {
        return mvc.perform(
                delete("/api/service-categories/" + code + query).session(owner()).with(csrf()));
    }

    private String menuCategory(long menuId) {
        return jdbc.queryForObject(
                "SELECT category FROM service_menu WHERE id = ?", String.class, menuId);
    }

    @Test
    void 가입_기본_5개를_순서대로_주고_근무자도_볼_수_있다() throws Exception {
        data.menu(shop, 60);
        mvc.perform(get("/api/service-categories").session(session(shop, owner, false)))
                .andExpect(status().isOk())
                .andExpect(
                        jsonPath("$[*].code")
                                .value(contains("NAIL", "LASH", "WAXING", "SEMI_PERMANENT", "ETC")))
                .andExpect(jsonPath("$[0].name").doesNotExist())
                .andExpect(jsonPath("$[0].menuCount").value(1))
                .andExpect(jsonPath("$[1].cycleMinDays").value(30))
                .andExpect(jsonPath("$[1].deleted").value(false));
    }

    @Test
    void 추가하면_새_코드로_목록_끝에_붙고_메뉴를_만들_수_있다() throws Exception {
        create(" 헤드스파 ", 14, 28)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.code").value("C6"));

        mvc.perform(get("/api/service-categories").session(owner()))
                .andExpect(jsonPath("$[5].code").value("C6"))
                .andExpect(jsonPath("$[5].name").value("헤드스파"))
                .andExpect(jsonPath("$[5].cycleMaxDays").value(28));
        mvc.perform(get("/api/shop").session(owner()))
                .andExpect(jsonPath("$.industries[5]").value("C6"));
        mvc.perform(
                        post("/api/service-menus")
                                .session(owner())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"category\":\"C6\",\"name\":\"두피 케어\",\"price\":30000,"
                                                + "\"durationMinutes\":60,\"cycleMinDays\":14,\"cycleMaxDays\":28}"))
                .andExpect(status().isCreated());
    }

    @Test
    void 사용_중인_카테고리와_이름이_같으면_duplicate_409() throws Exception {
        create("네일", 14, 28)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("duplicate"));
        create("헤드스파", 14, 28).andExpect(status().isCreated());
        patchCategory("NAIL", "{\"name\":\"헤드스파\"}").andExpect(status().isConflict());
    }

    @Test
    void 이름과_기본_주기를_바꾸고_주기가_바뀌면_메뉴_없는_방문의_예측을_다시_계산한다() throws Exception {
        long customer = data.customer(shop, false, null);
        LocalDate visitDate = LocalDate.of(2026, 10, 1);
        importedVisit(customer, visitDate, "LASH");
        predictions.recalculate(shop, customer);

        patchCategory("LASH", "{\"name\":\"래쉬\",\"cycleMinDays\":35,\"cycleMaxDays\":70}")
                .andExpect(status().isNoContent());

        assertThat(
                        jdbc.queryForMap(
                                "SELECT name, cycle_min_days, cycle_max_days FROM service_category"
                                        + " WHERE shop_id = ? AND code = 'LASH'",
                                shop))
                .containsEntry("name", "래쉬")
                .containsEntry("cycle_min_days", 35);
        assertThat(
                        jdbc.queryForObject(
                                "SELECT end_date FROM customer_prediction WHERE customer_id = ?"
                                        + " AND category = 'LASH'",
                                LocalDate.class,
                                customer))
                .isEqualTo(visitDate.plusDays(70));
    }

    @Test
    void 메뉴가_있는_카테고리는_옮길_곳이나_숨김_확인이_없으면_conflict_409이고_그대로() throws Exception {
        long menu = data.menu(shop, 60);

        deleteCategory("NAIL", "")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("conflict"));
        deleteCategory("NAIL", "?moveTo=NAIL").andExpect(status().isBadRequest());

        assertThat(menuCategory(menu)).isEqualTo("NAIL");
        mvc.perform(get("/api/service-categories").session(owner()))
                .andExpect(jsonPath("$[0].deleted").value(false));
    }

    @Test
    void 옮길_카테고리를_주면_메뉴를_옮기고_카테고리를_숨긴다() throws Exception {
        long menu = data.menu(shop, 60);

        deleteCategory("NAIL", "?moveTo=ETC").andExpect(status().isNoContent());

        assertThat(menuCategory(menu)).isEqualTo("ETC");
        mvc.perform(get("/api/service-categories").session(owner()))
                .andExpect(jsonPath("$[0].deleted").value(true))
                .andExpect(jsonPath("$[0].menuCount").value(0))
                .andExpect(jsonPath("$[4].menuCount").value(1));
        mvc.perform(get("/api/shop").session(owner()))
                .andExpect(
                        jsonPath("$.industries")
                                .value(contains("LASH", "WAXING", "SEMI_PERMANENT", "ETC")));
        patchCategory("NAIL", "{\"name\":\"다시\"}").andExpect(status().isNotFound());
    }

    @Test
    void 메뉴_숨김을_확인하면_메뉴는_지운_카테고리에_남는다() throws Exception {
        long menu = data.menu(shop, 60);

        deleteCategory("NAIL", "?hideMenus=true").andExpect(status().isNoContent());

        assertThat(menuCategory(menu)).isEqualTo("NAIL");
        mvc.perform(get("/api/service-categories").session(owner()))
                .andExpect(jsonPath("$[0].deleted").value(true));
    }

    @Test
    void 마지막_카테고리는_지울_수_없다() throws Exception {
        for (String code : List.of("NAIL", "LASH", "WAXING", "SEMI_PERMANENT")) {
            deleteCategory(code, "").andExpect(status().isNoContent());
        }
        deleteCategory("ETC", "")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("invalid"));
    }

    @Test
    void 다른_매장의_카테고리는_not_found_404() throws Exception {
        long other = data.shop();
        long otherOwner = data.staff(other, "ACTIVE", true);
        mvc.perform(
                        post("/api/service-categories")
                                .session(session(other, otherOwner, true))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"name\":\"헤드스파\",\"cycleMinDays\":14,\"cycleMaxDays\":28}"))
                .andExpect(status().isCreated());

        patchCategory("C6", "{\"name\":\"뺏기\"}").andExpect(status().isNotFound());
        deleteCategory("C6", "").andExpect(status().isNotFound());
        assertThat(
                        jdbc.queryForObject(
                                "SELECT name FROM service_category WHERE shop_id = ? AND code = 'C6'",
                                String.class,
                                other))
                .isEqualTo("헤드스파");
    }

    @Test
    void 카테고리를_더하고_지워도_다른_카테고리의_예측은_그대로다() throws Exception {
        long customer = data.customer(shop, false, null);
        importedVisit(customer, LocalDate.of(2026, 9, 1), "LASH");
        importedVisit(customer, LocalDate.of(2026, 10, 1), "LASH");
        predictions.recalculate(shop, customer);
        String sql = "SELECT * FROM customer_prediction WHERE customer_id = ? ORDER BY category";
        List<Map<String, Object>> before = jdbc.queryForList(sql, customer);

        create("헤드스파", 14, 28).andExpect(status().isCreated());
        deleteCategory("NAIL", "").andExpect(status().isNoContent());
        predictions.recalculate(shop, customer);

        assertThat(jdbc.queryForList(sql, customer)).isEqualTo(before);
    }

    @Test
    void 원장_PIN_인증이_없으면_바꿀_수_없다() throws Exception {
        mvc.perform(
                        post("/api/service-categories")
                                .session(session(shop, owner, false))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"name\":\"헤드스파\",\"cycleMinDays\":14,\"cycleMaxDays\":28}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("owner_pin_required"));
        mvc.perform(
                        delete("/api/service-categories/NAIL")
                                .session(session(shop, owner, false))
                                .with(csrf()))
                .andExpect(status().isForbidden());
    }

    /** CSV로 가져온 방문: 메뉴 없음 (FR-CUS-13) */
    private void importedVisit(long customerId, LocalDate date, String category) {
        jdbc.update(
                "INSERT INTO visit (shop_id, customer_id, visit_date, source) VALUES (?, ?, ?, 'IMPORT')",
                shop,
                customerId,
                date);
        long visitId =
                jdbc.queryForObject(
                        "SELECT id FROM visit WHERE shop_id = ? AND customer_id = ? AND visit_date = ?",
                        Long.class,
                        shop,
                        customerId,
                        date);
        jdbc.update(
                "INSERT INTO visit_service (shop_id, visit_id, category) VALUES (?, ?, ?)",
                shop,
                visitId,
                category);
    }
}
