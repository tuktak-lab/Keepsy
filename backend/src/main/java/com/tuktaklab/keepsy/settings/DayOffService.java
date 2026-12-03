package com.tuktaklab.keepsy.settings;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import com.tuktaklab.keepsy.common.error.GlobalExceptionHandler.FieldViolation;
import com.tuktaklab.keepsy.common.security.ShopScope;
import com.tuktaklab.keepsy.common.time.TimeConfig;
import com.tuktaklab.keepsy.settings.port.DayOffReferences;
import com.tuktaklab.keepsy.settings.port.DayOffReferences.Booked;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 매장 · 스탭 임시 휴무일 (FR-SET-07). 기간은 최대 31일, 페이징 없음 (F22) */
@Service
@RequiredArgsConstructor
public class DayOffService {

    /** 조회 기간 상한(일), {@code to} 포함 (F22) */
    static final int MAX_DAYS = 31;

    private final DayOffRepository dayOffRepository;
    private final DayOffReferences references;
    private final Clock clock;

    /** 등록을 막는 확정 예약 하나 ({@code conflict}의 details, #644) */
    public record BlockingReservation(long id, OffsetDateTime startAt, String customerName) {}

    /**
     * @throws ApiException {@code from} > {@code to}이거나 31일을 넘으면 {@code invalid}
     */
    @Transactional(readOnly = true)
    public List<DayOff> dayOffs(long shopId, LocalDate from, LocalDate to) {
        if (from.isAfter(to) || ChronoUnit.DAYS.between(from, to) >= MAX_DAYS) {
            throw new ApiException(ErrorCode.INVALID, "기간은 31일 이내로 조회해 주세요");
        }
        return dayOffRepository.findByShopIdAndOffDateBetweenOrderByOffDateAscStaffIdAscIdAsc(
                shopId, from, to);
    }

    /**
     * 휴무일을 등록한다 (FR-SET-07, C7). 그날(지금 이후) 대상의 확정 예약이 하나라도 있으면 등록하지 않는다. 화면이 충돌 목록을 보여 준 뒤 새로 잡힌
     * 예약도 여기서 다시 확인해 막는다 (#644).
     *
     * @param staffId 매장 휴무면 null
     * @return 새 휴무일 ID
     * @throws ApiException 지난 날짜 · 비활성 스탭이면 {@code invalid}, 다른 매장 · 없는 스탭이면 {@code not_found}, 같은
     *     날 같은 대상이 있으면 {@code duplicate} (F32), 걸리는 확정 예약이 있으면 {@code conflict}이고 details에 그 예약
     *     목록(시작 시각순)
     */
    @Transactional
    public long create(long shopId, LocalDate date, Long staffId, String reason) {
        LocalDateTime now = LocalDateTime.now(clock);
        if (date.isBefore(now.toLocalDate())) {
            throw invalid("date", "지난 날짜는 휴무로 등록할 수 없습니다");
        }
        // 예약 등록 · 수정은 담당 스탭 행을 잠근 뒤 휴무일과 겹침을 검사한다. 같은 행을 먼저 잠가, 아래 예약 확인과 저장 사이에 그 스탭의 예약이
        // 새로 잡히지 못하게 한다. MySQL REPEATABLE READ는 첫 일반 SELECT에서 스냅샷을 잡으므로 잠금이 트랜잭션의 첫 조회여야 한다
        // (ReservationAppService.create와 같은 이유). 같은 대상 휴무 등록끼리도 이 잠금으로 줄을 서서 duplicate 검사가 맞는다
        if (staffId == null) {
            references.lockAllStaff(shopId);
        } else {
            boolean active = ShopScope.orNotFound(references.lockStaff(shopId, staffId));
            if (!active) {
                throw invalid("staffId", "비활성 스탭은 휴무를 등록할 수 없습니다");
            }
        }
        boolean exists =
                staffId == null
                        ? dayOffRepository.existsByShopIdAndOffDateAndStaffIdIsNull(shopId, date)
                        : dayOffRepository.existsByShopIdAndOffDateAndStaffId(
                                shopId, date, staffId);
        if (exists) {
            throw new ApiException(ErrorCode.DUPLICATE, "그날 이미 같은 휴무가 있습니다");
        }
        List<Booked> booked = references.confirmedOn(shopId, staffId, date, now);
        if (!booked.isEmpty()) {
            throw new ApiException(
                    ErrorCode.CONFLICT,
                    "그날 확정 예약을 다른 날짜 · 스탭으로 옮기거나 취소한 뒤 휴무를 등록해 주세요",
                    booked.stream()
                            .map(b ->
                                    new BlockingReservation(
                                            b.id(),
                                            TimeConfig.offset(b.startAt()),
                                            b.customerName()))
                            .toList());
        }
        return dayOffRepository.save(DayOff.create(shopId, staffId, date, reason)).getId();
    }

    /**
     * @throws ApiException 다른 매장 · 없는 휴무일이면 {@code not_found}
     */
    @Transactional
    public void delete(long shopId, long dayOffId) {
        dayOffRepository.delete(
                ShopScope.orNotFound(dayOffRepository.findByIdAndShopId(dayOffId, shopId)));
    }

    private static ApiException invalid(String field, String reason) {
        return new ApiException(
                ErrorCode.INVALID, reason, List.of(new FieldViolation(field, reason)));
    }
}
