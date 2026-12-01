package com.tuktaklab.keepsy.account;

/** 스탭 상태 (CONTRACTS 3장, FR-ACC-04) */
public enum StaffStatus {
    ACTIVE,
    /** 삭제됨 (#537). 기록이 ID로 가리키므로 행은 남긴다. DB 값은 비활성 시절 이름 그대로 */
    INACTIVE
}
