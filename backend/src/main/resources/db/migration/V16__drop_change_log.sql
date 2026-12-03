-- V16 변경 이력 삭제 (Keepsy #623)
-- 매장 설정의 「변경 이력」 기능을 하지 않기로 해서 V15에서 만든 change_log를 지운다. 쌓인 변경 이력 행도 함께 사라진다.
-- V15는 이미 적용된 DB가 있어 고치지 않는다. access_log(개인정보 접근 기록, NFR-06)는 그대로 둔다.
DROP TABLE change_log;
