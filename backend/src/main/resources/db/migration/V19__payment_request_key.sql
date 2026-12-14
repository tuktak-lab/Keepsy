-- 시술 마감 요청의 멱등 키 (Keepsy #689). 같은 Idempotency-Key로 다시 온 마감(재시도 · 더블클릭)이 결제를 더 만들지 않게 결제에 남긴다.
-- 헤더 없이 마감한 결제와 이 칸이 생기기 전 결제는 비워 둔다. UNIQUE는 매장 단위이고 NULL끼리는 겹쳐도 된다.
ALTER TABLE payment
    ADD COLUMN request_key VARCHAR(64) NULL COMMENT '마감 요청 Idempotency-Key. 헤더 없이 마감했으면 비움' AFTER canceled,
    ADD UNIQUE KEY uk_payment_shop_request_key (shop_id, request_key);
