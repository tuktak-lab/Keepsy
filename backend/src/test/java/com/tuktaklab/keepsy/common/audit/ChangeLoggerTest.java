package com.tuktaklab.keepsy.common.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tuktaklab.keepsy.common.audit.ChangeLogger.Action;
import com.tuktaklab.keepsy.common.security.FeatureKey;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** 변경 이력 기록기 (Keepsy #577). 작업자 식별 · 바뀐 필드만 · 민감값 · 롤백. 실제 MySQL에서 돈다. 모의 데이터만 쓴다. */
@SpringBootTest
class ChangeLoggerTest {

    @Autowired ChangeLogger changeLogger;
    @Autowired JdbcTemplate jdbc;
    @Autowired ShopSession shopSession;
    @Autowired TransactionTemplate tx;

    private TestShopData data;
    private long shop;
    private long worker;
    private long pinStaff;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        worker = data.staff(shop, "ACTIVE", false);
        pinStaff = data.staff(shop, "ACTIVE", false);
        jdbc.update("UPDATE staff SET name = '핀스탭' WHERE id = ?", pinStaff);

        MockHttpSession session = new MockHttpSession();
        shopSession.setCurrentStaffId(session, worker);
        shopSession.setPin(session, pinStaff, LocalDateTime.now().plusMinutes(5));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        SecurityContextHolder.setContext(
                new SecurityContextImpl(
                        UsernamePasswordAuthenticationToken.authenticated(shop, null, List.of())));
    }

    @AfterEach
    void cleanUp() {
        RequestContextHolder.resetRequestAttributes();
        SecurityContextHolder.clearContext();
        data.cleanUp();
    }

    private List<Map<String, Object>> logs() {
        return jdbc.queryForList(
                "SELECT staff_id, staff_name, actor_type, access, target_type, target_id, action,"
                        + " CAST(before_json AS CHAR) AS before_json, CAST(after_json AS CHAR) AS after_json"
                        + " FROM change_log WHERE shop_id = ?",
                shop);
    }

    private void lock(String features) {
        jdbc.update("UPDATE shop SET pin_locked_features = ? WHERE id = ?", features, shop);
    }

    @Test
    void 공용_기능이면_현재_근무자로_남긴다() {
        lock("");

        changeLogger.create(
                FeatureKey.RESERVATION, ChangeLogger.RESERVATION, 7L, ChangeLogger.fields("a", 1));

        assertThat(logs())
                .singleElement()
                .satisfies(row ->
                        assertThat(row)
                                .containsEntry("staff_id", worker)
                                .containsEntry("actor_type", "STAFF")
                                .containsEntry("access", "PUBLIC")
                                .containsEntry("action", "CREATE")
                                .containsEntry("target_id", 7L));
    }

    @Test
    void 잠긴_기능이면_PIN_인증_스탭과_당시_이름으로_남긴다() {
        lock("PAYMENT_EDIT");

        changeLogger.update(
                FeatureKey.PAYMENT_EDIT,
                ChangeLogger.PAYMENT,
                1L,
                ChangeLogger.fields("amount", 10000),
                ChangeLogger.fields("amount", 12000));

        assertThat(logs())
                .singleElement()
                .satisfies(row ->
                        assertThat(row)
                                .containsEntry("staff_id", pinStaff)
                                .containsEntry("staff_name", "핀스탭")
                                .containsEntry("access", "PIN"));
    }

    @Test
    void 원장_PIN_기능은_PIN_인증_스탭으로_남긴다() {
        changeLogger.delete(
                FeatureKey.OWNER_PIN, ChangeLogger.DAY_OFF, 3L, ChangeLogger.fields("date", "x"));

        assertThat(logs())
                .singleElement()
                .satisfies(row ->
                        assertThat(row)
                                .containsEntry("staff_id", pinStaff)
                                .containsEntry("access", "OWNER_PIN")
                                .containsEntry("action", "DELETE")
                                .containsEntry("after_json", null));
    }

    @Test
    void 수정은_바뀐_필드만_남기고_바뀐_게_없으면_남기지_않는다() {
        changeLogger.update(
                FeatureKey.CUSTOMER_EDIT,
                ChangeLogger.CUSTOMER,
                1L,
                ChangeLogger.fields("name", "가", "grade", "A"),
                ChangeLogger.fields("name", "가", "grade", "B"));
        changeLogger.update(
                FeatureKey.CUSTOMER_EDIT,
                ChangeLogger.CUSTOMER,
                2L,
                ChangeLogger.fields("name", "가"),
                ChangeLogger.fields("name", "가"));

        assertThat(logs())
                .singleElement()
                .satisfies(row -> {
                    assertThat((String) row.get("before_json")).isEqualTo("{\"grade\": \"A\"}");
                    assertThat((String) row.get("after_json")).isEqualTo("{\"grade\": \"B\"}");
                });
    }

    @Test
    void 연락처는_마스킹하고_자유_텍스트는_변경됨만_남긴다() {
        changeLogger.update(
                FeatureKey.CUSTOMER_EDIT,
                ChangeLogger.CUSTOMER,
                1L,
                ChangeLogger.fields(
                        "phone", ChangeLogger.masked("010-0000-0001"),
                        "memo", ChangeLogger.redacted("모의 메모 하나")),
                ChangeLogger.fields(
                        "phone", ChangeLogger.masked("010-0000-0002"),
                        "memo", ChangeLogger.redacted("모의 메모 둘")));

        Map<String, Object> row = logs().getFirst();
        assertThat((String) row.get("before_json"))
                .contains("010-****-0001")
                .contains(ChangeLogger.CHANGED)
                .doesNotContain("0000")
                .doesNotContain("모의 메모");
        assertThat((String) row.get("after_json"))
                .contains("010-****-0002")
                .doesNotContain("모의 메모");
    }

    @Test
    void 끝_네_자리가_같아도_번호가_바뀌면_남긴다() {
        changeLogger.update(
                FeatureKey.CUSTOMER_EDIT,
                ChangeLogger.CUSTOMER,
                1L,
                ChangeLogger.fields("phone", ChangeLogger.masked("010-1111-0001")),
                ChangeLogger.fields("phone", ChangeLogger.masked("010-2222-0001")));

        assertThat(logs()).hasSize(1);
    }

    @Test
    void 변경이_롤백되면_이력도_남지_않는다() {
        assertThatThrownBy(() ->
                        tx.executeWithoutResult(status -> {
                            changeLogger.create(
                                    FeatureKey.RESERVATION,
                                    ChangeLogger.RESERVATION,
                                    1L,
                                    ChangeLogger.fields("a", 1));
                            throw new IllegalStateException("변경 실패");
                        }))
                .isInstanceOf(IllegalStateException.class);

        assertThat(logs()).isEmpty();
    }

    @Test
    void 요청_밖에서_불리면_남기지_않는다() {
        RequestContextHolder.resetRequestAttributes();

        changeLogger.record(
                FeatureKey.RESERVATION, ChangeLogger.RESERVATION, 1L, Action.CANCEL, null, null);

        assertThat(logs()).isEmpty();
    }

    @Test
    void 이년_지난_행은_정리한다() {
        changeLogger.create(
                FeatureKey.RESERVATION, ChangeLogger.RESERVATION, 1L, ChangeLogger.fields("a", 1));
        jdbc.update(
                "UPDATE change_log SET changed_at = ? WHERE shop_id = ?",
                LocalDateTime.now().minusYears(2).minusDays(1),
                shop);

        changeLogger.purgeExpired();

        assertThat(logs()).isEmpty();
    }
}
