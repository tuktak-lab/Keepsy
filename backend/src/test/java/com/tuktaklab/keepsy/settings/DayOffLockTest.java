package com.tuktaklab.keepsy.settings;

import static org.assertj.core.api.Assertions.assertThat;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.reservation.NewReservation;
import com.tuktaklab.keepsy.reservation.ReservationAppService;
import com.tuktaklab.keepsy.support.TestShopData;
import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 휴무일 등록과 예약 등록이 동시에 들어올 때 (Keepsy #644, FR-SET-07, C7). 한쪽이 담당 스탭 행을 잡은 동안 다른 쪽이 그 잠금을 기다리는 것을 확인한
 * 뒤 먼저 온 쪽을 커밋한다. 뒤에 온 쪽은 먼저 커밋된 것을 보고 거절돼야 한다. 실제 MySQL에서 돈다. 모의 데이터만 쓴다.
 */
@SpringBootTest
class DayOffLockTest {

    /** 지난 날짜 검사에 걸리지 않게 앞으로의 날 */
    private static final LocalDate DAY = LocalDate.now().plusDays(30);

    @Autowired DayOffService dayOffs;
    @Autowired ReservationAppService reservations;
    @Autowired TransactionTemplate tx;
    @Autowired JdbcTemplate jdbc;

    private TestShopData data;
    private long shop;
    private long staff;
    private long gel;

    @BeforeEach
    void seed() {
        data = new TestShopData(jdbc);
        shop = data.shop();
        data.staff(shop, "ACTIVE", true);
        staff = data.staff(shop, "ACTIVE", false);
        gel = data.menu(shop, 60);
    }

    @AfterEach
    void cleanUp() {
        data.cleanUp();
    }

    @Test
    void 확인_뒤_같은_스탭_예약이_먼저_커밋되면_스탭_휴무는_conflict() throws Exception {
        Throwable failed = reservationFirst(() -> dayOffs.create(shop, DAY, staff, null));

        assertConflictWithReservation(failed);
    }

    @Test
    void 확인_뒤_어느_스탭이든_예약이_먼저_커밋되면_매장_휴무는_conflict() throws Exception {
        Throwable failed = reservationFirst(() -> dayOffs.create(shop, DAY, null, null));

        assertConflictWithReservation(failed);
    }

    @Test
    void 휴무_등록이_먼저_커밋되면_그날_예약은_reservation_conflict() throws Exception {
        Throwable failed;
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<Long> waiting =
                    tx.execute(status -> {
                        dayOffs.create(shop, DAY, staff, null);
                        Future<Long> f = pool.submit(this::reserve);
                        awaitStaffLockWait(f);
                        return f;
                    });
            failed = failure(waiting);
        } finally {
            pool.shutdownNow();
        }

        assertThat(failed).isInstanceOf(ApiException.class);
        assertThat(((ApiException) failed).errorCode()).isEqualTo(ErrorCode.RESERVATION_CONFLICT);
        assertThat(count("SELECT count(*) FROM reservation WHERE shop_id = ?")).isZero();
        assertThat(count("SELECT count(*) FROM day_off WHERE shop_id = ?")).isOne();
    }

    private void assertConflictWithReservation(Throwable failed) {
        assertThat(failed).isInstanceOf(ApiException.class);
        ApiException e = (ApiException) failed;
        assertThat(e.errorCode()).isEqualTo(ErrorCode.CONFLICT);
        assertThat((List<?>) e.details()).hasSize(1);
        assertThat(count("SELECT count(*) FROM day_off WHERE shop_id = ?")).isZero();
        assertThat(count("SELECT count(*) FROM reservation WHERE shop_id = ?")).isOne();
    }

    /**
     * 도우미 트랜잭션이 예약 등록처럼 담당 스탭 행을 먼저 잡고, 그동안 {@code dayOff}를 다른 스레드에서 실행한다. 그 스레드가 스탭 잠금을 기다리기 시작하면
     * 도우미가 예약을 넣고 커밋한다.
     *
     * @return {@code dayOff}가 던진 예외 (성공했으면 null)
     */
    private Throwable reservationFirst(Callable<Long> dayOff) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<Long> waiting =
                    tx.execute(status -> {
                        jdbc.queryForObject(
                                "SELECT id FROM staff WHERE id = ? FOR UPDATE", Long.class, staff);
                        Future<Long> f = pool.submit(dayOff);
                        awaitStaffLockWait(f);
                        reserve();
                        return f;
                    });
            return failure(waiting);
        } finally {
            pool.shutdownNow();
        }
    }

    private static Throwable failure(Future<?> f) throws InterruptedException {
        try {
            f.get();
            return null;
        } catch (ExecutionException e) {
            return e.getCause();
        }
    }

    private long reserve() {
        return reservations.create(
                shop,
                new NewReservation(
                        null, staff, DAY.atTime(11, 0), null, null, false, null, List.of(gel)),
                false);
    }

    /**
     * 다른 연결이 스탭 행 {@code FOR UPDATE}를 기다리기 시작할 때까지 (고정 sleep 대신 조건 polling, ReservationLockTest와 같은
     * 방식). CI 계정은 {@code performance_schema} 권한이 없어 {@code information_schema.PROCESSLIST}를 쓴다.
     */
    private void awaitStaffLockWait(Future<?> command) {
        long deadline = System.nanoTime() + 10_000_000_000L;
        while (jdbc.queryForObject(
                        "SELECT count(*) FROM information_schema.PROCESSLIST"
                                + " WHERE ID <> CONNECTION_ID()"
                                + " AND LOWER(INFO) LIKE '%from staff %'"
                                + " AND LOWER(INFO) LIKE '%for update%'",
                        Integer.class)
                == 0) {
            if (command.isDone() || System.nanoTime() > deadline) {
                throw new AssertionError("명령이 스탭 잠금을 기다리지 않았습니다");
            }
            Thread.onSpinWait();
        }
    }

    private int count(String sql) {
        return jdbc.queryForObject(sql, Integer.class, shop);
    }
}
