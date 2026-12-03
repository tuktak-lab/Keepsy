package com.tuktaklab.keepsy.settings.port;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/** 휴무일 등록에 필요한 스탭 · 예약 값 (다른 도메인의 값, DEVELOPMENT 4장 「도메인 연동」) */
public interface DayOffReferences {

    /**
     * 스탭 행을 {@code SELECT … FOR UPDATE}로 잠근다. 예약 등록 · 수정도 담당 스탭 행을 먼저 잠그므로 그 스탭의 예약과 휴무 등록이 줄을 선다
     * (#644)
     *
     * @return 이 매장 스탭이면 활성 여부, 없거나 다른 매장이면 empty
     */
    Optional<Boolean> lockStaff(long shopId, long staffId);

    /** 매장 휴무용: 이 매장 스탭 행을 모두 ID 순서로 잠근다 (#644) */
    void lockAllStaff(long shopId);

    /**
     * @param customerName 고객 없는 예약이면 null
     */
    record Booked(long id, LocalDateTime startAt, String customerName) {}

    /**
     * 그날 {@code from} 이후 확정 예약, 시작 시각순 (FR-SET-07, F12)
     *
     * @param staffId null이면 매장 전체
     */
    List<Booked> confirmedOn(long shopId, Long staffId, LocalDate date, LocalDateTime from);
}
