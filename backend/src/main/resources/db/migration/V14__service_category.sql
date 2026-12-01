-- V14 시술 카테고리를 매장이 직접 관리 (Keepsy #536, FR-SET-02)
-- 고정 5개(NAIL · LASH · WAXING · SEMI_PERMANENT · ETC)를 매장별 행으로 옮긴다. 다른 테이블의 category 칸은 이 표의 code를 그대로 쓴다.
-- 기본 5개는 code를 그대로 두고 name은 비워 둔다 (화면이 코드로 번역). 새 카테고리는 C{n} 코드와 이름을 갖는다.
-- 지우기는 deleted_at만 채운다 (과거 방문 · 예측 · 캠페인의 카테고리 이름이 계속 보이도록). 업종 끄기(F72)도 같은 칸을 쓴다.
CREATE TABLE service_category (
    id             BIGINT      NOT NULL AUTO_INCREMENT,
    shop_id        BIGINT      NOT NULL,
    code           VARCHAR(20) NOT NULL COMMENT '기본 NAIL | LASH | WAXING | SEMI_PERMANENT | ETC, 매장이 더한 것은 C{n}',
    name           VARCHAR(30) NULL COMMENT '비었으면 화면이 코드로 번역 (기본 5개)',
    cycle_min_days INT         NOT NULL COMMENT '카테고리 기본 주기 (FR-SET-02, C16)',
    cycle_max_days INT         NOT NULL,
    deleted_at     DATETIME    NULL COMMENT '지웠거나 업종을 끈 시각. 비었으면 사용 중',
    PRIMARY KEY (id),
    UNIQUE KEY uk_service_category_shop_code (shop_id, code),
    CONSTRAINT fk_service_category_shop FOREIGN KEY (shop_id) REFERENCES shop (id)
);

-- 기존 매장: shop의 기본 주기와 업종을 옮긴다. 카테고리 순서(= id 순)가 CONTRACTS 3장 순서가 되도록 카테고리별로 넣는다
INSERT INTO service_category (shop_id, code, cycle_min_days, cycle_max_days, deleted_at)
SELECT id, 'NAIL', nail_cycle_min_days, nail_cycle_max_days, IF(FIND_IN_SET('NAIL', industries) > 0, NULL, NOW()) FROM shop;
INSERT INTO service_category (shop_id, code, cycle_min_days, cycle_max_days, deleted_at)
SELECT id, 'LASH', lash_cycle_min_days, lash_cycle_max_days, IF(FIND_IN_SET('LASH', industries) > 0, NULL, NOW()) FROM shop;
INSERT INTO service_category (shop_id, code, cycle_min_days, cycle_max_days, deleted_at)
SELECT id, 'WAXING', waxing_cycle_min_days, waxing_cycle_max_days, IF(FIND_IN_SET('WAXING', industries) > 0, NULL, NOW()) FROM shop;
INSERT INTO service_category (shop_id, code, cycle_min_days, cycle_max_days, deleted_at)
SELECT id, 'SEMI_PERMANENT', semi_permanent_cycle_min_days, semi_permanent_cycle_max_days,
       IF(FIND_IN_SET('SEMI_PERMANENT', industries) > 0, NULL, NOW()) FROM shop;
INSERT INTO service_category (shop_id, code, cycle_min_days, cycle_max_days, deleted_at)
SELECT id, 'ETC', etc_cycle_min_days, etc_cycle_max_days, IF(FIND_IN_SET('ETC', industries) > 0, NULL, NOW()) FROM shop;

ALTER TABLE shop
    DROP COLUMN nail_cycle_min_days,
    DROP COLUMN nail_cycle_max_days,
    DROP COLUMN lash_cycle_min_days,
    DROP COLUMN lash_cycle_max_days,
    DROP COLUMN waxing_cycle_min_days,
    DROP COLUMN waxing_cycle_max_days,
    DROP COLUMN semi_permanent_cycle_min_days,
    DROP COLUMN semi_permanent_cycle_max_days,
    DROP COLUMN etc_cycle_min_days,
    DROP COLUMN etc_cycle_max_days,
    DROP COLUMN industries;
