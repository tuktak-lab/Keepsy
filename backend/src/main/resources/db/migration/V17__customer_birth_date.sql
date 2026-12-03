-- V17 고객 생년월일 (Keepsy #636, FR-CUS-01)
-- 출생 연도 대신 생년월일(YYYYMMDD)을 받는다. 기존 birth_year는 지우지 않고 남겨 월일 없이 연도만 있는 고객을 그대로 보여 준다.
-- 월일을 임의로 채우지 않으므로 기존 행의 birth_date는 NULL이다. 생년월일을 저장하면 birth_year도 그 연도로 맞춘다.
ALTER TABLE customer
    ADD COLUMN birth_date DATE NULL COMMENT '생년월일. NULL이면 birth_year만 있거나 둘 다 없음' AFTER birth_year;
