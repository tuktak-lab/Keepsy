package com.tuktaklab.keepsy.reservation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import com.tuktaklab.keepsy.reservation.ReservationAppService.ActualServiceView;
import com.tuktaklab.keepsy.support.TestShopData;
import com.tuktaklab.keepsy.visit.Closing;
import com.tuktaklab.keepsy.visit.PaymentMethod;
import com.tuktaklab.keepsy.visit.VisitAppService;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 완료된 예약 상세의 실제 받은 시술 (Keepsy #641, F94, FR-VIS-01 · FR-PAY-04). 마감 때 메뉴 가격을 시술마다 남기고, 나중에 메뉴 가격이
 * 바뀌어도 그 방문의 가격은 그대로다. 실제 MySQL에서 돈다. 모의 데이터만 쓴다.
 */
@SpringBootTest
class ActualServicesTest {

    private static final LocalDate DAY = LocalDate.of(2026, 11, 3);

    @Autowired ReservationAppService reservations;
    @Autowired VisitAppService visits;
    @Autowired JdbcTemplate jdbc;

    private TestShopData data;
    private long shop;
    private long staff;
    private long other;
    private long gel;
    private long care;
    private long customer;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        staff = data.staff(shop, "ACTIVE", false);
        other = data.staff(shop, "ACTIVE", false);
        jdbc.update("UPDATE staff SET name = '모의 스탭 B' WHERE id = ?", other);
        gel = data.menu(shop, 60); // 「젤」 50,000원
        care = data.menu(shop, 30);
        jdbc.update("UPDATE service_menu SET name = '케어', price = 20000 WHERE id = ?", care);
        customer = data.customer(shop, false, null);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    @Test
    void 마감하면_실제_시술마다_그때_메뉴_가격이_남고_메뉴_가격이_바뀌어도_그대로다() {
        long id = reserve(List.of(gel));

        // 예약한 메뉴(젤)와 다르게 실제로는 젤 + 케어를 받았고, 케어는 다른 스탭이 했다
        visits.close(
                shop,
                id,
                new Closing(
                        List.of(
                                new Closing.Item(gel, staff, false),
                                new Closing.Item(care, other, false)),
                        65000,
                        PaymentMethod.CARD,
                        null,
                        false),
                staff);
        jdbc.update("UPDATE service_menu SET price = 99000 WHERE id IN (?, ?)", gel, care);

        assertThat(reservations.detail(shop, id).actualServices())
                .extracting(
                        ActualServiceView::serviceMenuId,
                        ActualServiceView::name,
                        ActualServiceView::price,
                        a -> a.staff().id(),
                        a -> a.staff().name())
                .containsExactly(
                        tuple(gel, "젤", 50000, staff, "스탭"),
                        tuple(care, "케어", 20000, other, "모의 스탭 B"));
        // 예정 시술은 지금처럼 예약한 메뉴 · 지금 가격
        assertThat(reservations.detail(shop, id).services())
                .extracting(ReservationAppService.ServiceView::price)
                .containsExactly(99000);
    }

    @Test
    void 예정_시술_그대로_마감해도_가격이_남는다() {
        long id = reserve(List.of(gel, care));

        visits.close(shop, id, new Closing(null, 70000, PaymentMethod.CASH, null, false), staff);

        assertThat(reservations.detail(shop, id).actualServices())
                .extracting(ActualServiceView::name, ActualServiceView::price)
                .containsExactly(tuple("젤", 50000), tuple("케어", 20000));
    }

    @Test
    void 방문을_고치면_남은_시술은_가격을_지키고_새_시술은_그때_가격을_남긴다() {
        long id = reserve(List.of(gel));
        visits.close(shop, id, new Closing(null, 50000, PaymentMethod.CARD, null, false), staff);
        long visitId =
                jdbc.queryForObject(
                        "SELECT visit_id FROM reservation WHERE id = ?", Long.class, id);
        jdbc.update("UPDATE service_menu SET price = price + 1000 WHERE id IN (?, ?)", gel, care);

        visits.editVisit(
                shop,
                visitId,
                List.of(new Closing.Item(gel, other, false), new Closing.Item(care, staff, false)));

        assertThat(reservations.detail(shop, id).actualServices())
                .extracting(ActualServiceView::name, ActualServiceView::price, a -> a.staff().id())
                .containsExactly(tuple("젤", 50000, other), tuple("케어", 21000, staff));
    }

    @Test
    void 가격을_남기기_전에_마감한_시술은_가격이_null이다() {
        long id = reserve(List.of(gel));
        visits.close(shop, id, new Closing(null, 50000, PaymentMethod.CARD, null, false), staff);
        jdbc.update("UPDATE visit_service SET price = NULL WHERE reservation_id = ?", id);

        assertThat(reservations.detail(shop, id).actualServices())
                .extracting(ActualServiceView::name, ActualServiceView::price)
                .containsExactly(tuple("젤", null));
    }

    @Test
    void 완료가_아닌_예약은_실제_시술이_빈_목록이다() {
        long confirmed = reserve(List.of(gel));
        long canceled = reserve(DAY.plusDays(1), List.of(gel));
        reservations.cancel(shop, canceled);

        assertThat(reservations.detail(shop, confirmed).actualServices()).isEmpty();
        assertThat(reservations.detail(shop, canceled).actualServices()).isEmpty();
    }

    @Test
    void 마감을_되돌리면_다시_확정이라_빈_목록이다() {
        long id = reserve(List.of(gel));
        visits.close(shop, id, new Closing(null, 50000, PaymentMethod.CARD, null, false), staff);
        long visitId =
                jdbc.queryForObject(
                        "SELECT visit_id FROM reservation WHERE id = ?", Long.class, id);

        visits.deleteVisit(shop, visitId);

        assertThat(reservations.detail(shop, id).actualServices()).isEmpty();
    }

    private long reserve(List<Long> menus) {
        return reserve(DAY, menus);
    }

    private long reserve(LocalDate day, List<Long> menus) {
        return reservations.create(
                shop,
                new NewReservation(
                        customer, staff, day.atTime(11, 0), null, null, false, null, menus),
                false);
    }
}
