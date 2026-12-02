-- V15 변경 이력 (Keepsy #577)
-- 누가 어떤 데이터를 바꿨는지 변경 전후와 함께 남긴다. 원장 PIN으로만 조회한다.
-- 명세 · CONTRACTS 반영은 구현 뒤 Keepsy #571에서 한다. 기존 테이블 · 데이터는 건드리지 않는다.
-- access_log(개인정보 접근 기록, NFR-06)는 그대로 두고 따로 둔다.

-- 2년 보관 (access_log와 같게, #577 「적용한 결정」). 대상을 지워도 이력은 남으므로 대상에는 외래 키를 걸지 않는다.
-- 스탭도 이름을 함께 남겨 두므로 외래 키를 걸지 않는다.
CREATE TABLE change_log (
    id          BIGINT       NOT NULL AUTO_INCREMENT,
    shop_id     BIGINT       NOT NULL,
    staff_id    BIGINT       NULL     COMMENT '잠긴 기능이면 PIN 인증 스탭, 공용 기능이면 현재 근무자 (ARCHITECTURE 6장). SYSTEM이면 NULL',
    staff_name  VARCHAR(50)  NULL     COMMENT '기록 당시 스탭 이름',
    actor_type  VARCHAR(10)  NOT NULL COMMENT 'STAFF | SYSTEM (SYSTEM은 나중 확장용)',
    access      VARCHAR(10)  NULL     COMMENT '기록 당시 그 기능의 접근 수준 PUBLIC | PIN | OWNER_PIN',
    target_type VARCHAR(30)  NOT NULL COMMENT '대상 유형 (예: CUSTOMER, RESERVATION, PAYMENT)',
    target_id   BIGINT       NULL     COMMENT '대상 ID. 매장 단위 설정처럼 ID가 없으면 NULL',
    action      VARCHAR(20)  NOT NULL COMMENT 'CREATE | UPDATE | DELETE | CANCEL | NO_SHOW | COMPLETE | IMPORT',
    before_json JSON         NULL     COMMENT '바뀐 필드의 변경 전 값. PIN · 비밀번호 없음, 연락처 마스킹, 자유 텍스트는 「변경됨」만',
    after_json  JSON         NULL     COMMENT '바뀐 필드의 변경 후 값',
    changed_at  DATETIME     NOT NULL,
    PRIMARY KEY (id),
    -- 기간 조회 · 2년 지난 행 정리
    KEY idx_change_log_shop_changed (shop_id, changed_at),
    -- 직원별 조회
    KEY idx_change_log_shop_staff_changed (shop_id, staff_id, changed_at),
    CONSTRAINT fk_change_log_shop FOREIGN KEY (shop_id) REFERENCES shop (id)
);
