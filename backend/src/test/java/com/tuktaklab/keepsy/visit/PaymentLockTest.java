package com.tuktaklab.keepsy.visit;

import static org.assertj.core.api.Assertions.assertThat;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.reservation.NewReservation;
import com.tuktaklab.keepsy.reservation.ReservationAppService;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 결제 수정 · 취소 · 방문 삭제가 같은 결제에 동시에 와도 앞선 변경을 덮어쓰지 않는다. 실제 커밋이 필요해 테스트에 트랜잭션을 걸지 않고 {@link
 * TestShopData}로 정리한다. 실제 MySQL에서 돈다.
 */
@SpringBootTest
class PaymentLockTest {

    private static final int ROUNDS = 20;
    private static final int NEW_AMOUNT = 45000;
    private static final LocalDate DAY = LocalDate.of(2026, 11, 3);

    @Autowired VisitAppService visits;
    @Autowired ReservationAppService reservations;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired PaymentRepository paymentRepository;

    private TestShopData data;
    private long shop;
    private long staff;
    private long menu;
    private long customer;
    private ExecutorService pool;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        staff = data.staff(shop, "ACTIVE", false);
        menu = data.menu(shop, 60);
        customer = data.customer(shop, false, null);
        pool = Executors.newFixedThreadPool(2);
    }

    @AfterEach
    void cleanUp() {
        pool.shutdownNow();
        data.cleanUp();
    }

    @Test
    void 수정과_취소가_동시에_와도_취소가_204면_취소된_채로_남는다() throws Exception {
        long reservation = reserve(DAY);
        int canceledLost = 0;
        int amountLost = 0;
        for (int i = 0; i < ROUNDS; i++) {
            close(reservation); // 완료된 예약에 다시 마감하면 결제가 하나 더 생긴다 (E4)
            long payment = lastPayment();
            boolean[] ok =
                    race(
                            () ->
                                    visits.updatePayment(
                                            shop, payment, NEW_AMOUNT, PaymentMethod.CASH),
                            () -> visits.cancelPayment(shop, payment));
            Map<String, Object> row = row(payment);
            // 서비스가 예외 없이 끝나면 API는 204
            if (ok[1] && !(Boolean) row.get("canceled")) {
                canceledLost++;
            }
            if (ok[0] && (Integer) row.get("amount") != NEW_AMOUNT) {
                amountLost++;
            }
        }
        System.out.printf(
                "[PaymentLockTest] 수정 · 취소 %d라운드 중 취소가 사라짐 %d, 수정 금액이 사라짐 %d%n",
                ROUNDS, canceledLost, amountLost);

        assertThat(canceledLost).as("취소 204인데 canceled=false인 라운드").isZero();
        assertThat(amountLost).as("수정 204인데 금액이 옛 값인 라운드").isZero();
    }

    /**
     * 방문 삭제가 결제를 읽은 뒤 쓰기 전에 수정이 커밋되는 순서를 만든다. 도우미 트랜잭션이 수정을 내보내 결제 행을 쥔 채로 삭제를 다른 스레드에서 시작하고, 삭제가
     * 결제 행을 기다리기 시작하면 커밋한다. 수정 전에는 삭제가 잠금 없이 읽은 옛 금액으로 덮어썼다.
     */
    @Test
    void 방문_삭제가_결제_수정과_겹쳐도_수정한_금액을_덮어쓰지_않는다() throws Exception {
        long visit = close(reserve(DAY));
        long payment = lastPayment();

        Future<?> delete =
                tx.execute(status -> {
                    visits.updatePayment(shop, payment, NEW_AMOUNT, PaymentMethod.CASH);
                    paymentRepository.flush();
                    Future<?> f = pool.submit(() -> visits.deleteVisit(shop, visit));
                    awaitPaymentLockWait(f);
                    return f;
                });
        delete.get(10, TimeUnit.SECONDS);

        assertThat(row(payment))
                .containsEntry("amount", NEW_AMOUNT)
                .containsEntry("canceled", true)
                .containsEntry("visit_id", null);
    }

    /** 다른 연결이 결제 행을 기다리기 시작할 때까지 (VisitClosingLockTest#awaitCustomerLockWait와 같은 방식) */
    private void awaitPaymentLockWait(Future<?> later) {
        long deadline = System.nanoTime() + 10_000_000_000L;
        while (jdbc.queryForObject(
                        "SELECT count(*) FROM information_schema.PROCESSLIST"
                                + " WHERE ID <> CONNECTION_ID() AND LOWER(INFO) LIKE '%payment%'",
                        Integer.class)
                == 0) {
            if (later.isDone() || System.nanoTime() > deadline) {
                throw new AssertionError("방문 삭제가 결제 행을 기다리지 않았습니다");
            }
            Thread.onSpinWait();
        }
    }

    /**
     * 두 작업을 동시에 출발시킨다. 업무 규칙 거절(취소된 결제 수정 등)은 실패, 그 밖의 예외는 그대로 던진다.
     *
     * @return 작업마다 성공했는지, 같은 순서
     */
    private boolean[] race(Runnable a, Runnable b) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        Future<Boolean> fa = pool.submit(() -> ok(start, a));
        Future<Boolean> fb = pool.submit(() -> ok(start, b));
        start.countDown();
        return new boolean[] {fa.get(10, TimeUnit.SECONDS), fb.get(10, TimeUnit.SECONDS)};
    }

    private static boolean ok(CountDownLatch start, Runnable action) throws InterruptedException {
        start.await();
        try {
            action.run();
            return true;
        } catch (ApiException e) {
            return false;
        }
    }

    private long reserve(LocalDate day) {
        return reservations.create(
                shop,
                new NewReservation(
                        customer, staff, day.atTime(11, 0), null, null, false, null, List.of(menu)),
                false);
    }

    private long close(long reservationId) {
        return visits.close(
                shop,
                reservationId,
                new Closing(null, 50000, PaymentMethod.CARD, null, false),
                staff);
    }

    private long lastPayment() {
        return jdbc.queryForObject(
                "SELECT max(id) FROM payment WHERE shop_id = ?", Long.class, shop);
    }

    private Map<String, Object> row(long payment) {
        return jdbc.queryForMap(
                "SELECT amount, canceled, visit_id FROM payment WHERE id = ?", payment);
    }
}
