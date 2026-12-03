-- 실제 받은 시술의 가격 (Keepsy #641, F94). 마감 · 방문 수정 때 그 시점의 메뉴 가격(원)을 시술마다 남긴다.
-- 이 칸이 생기기 전에 마감한 시술과 CSV로 가져온 방문(메뉴 미상)은 비워 둔다. 지어내지 않는다.
ALTER TABLE visit_service
    ADD COLUMN price INT NULL COMMENT '마감 시점 메뉴 가격(원). 이전 시술 · 가져온 방문이면 비움 (F94)' AFTER service_menu_id;
