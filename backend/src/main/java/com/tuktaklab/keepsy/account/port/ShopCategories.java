package com.tuktaklab.keepsy.account.port;

import java.util.List;

/** 매장 업종 = 사용 중인 시술 카테고리 (F72, #536). 카테고리 표는 settings가 맡는다 (DEVELOPMENT 4장 「도메인 연동」) */
public interface ShopCategories {

    /** 가입 때 기본 카테고리 5개를 만들고 {@code enabled}만 켠다. 가입 트랜잭션 안에서 부른다 */
    void create(long shopId, List<String> enabled);

    /** 켜 둔 업종(사용 중인 카테고리 코드), 화면 순서 */
    List<String> enabled(long shopId);

    /**
     * 보낸 코드만 켜고 나머지는 끈다. 메뉴 · 방문 · 예측은 그대로 둔다.
     *
     * @throws com.tuktaklab.keepsy.common.error.ApiException 규칙을 어기면 {@code invalid}
     */
    void setEnabled(long shopId, List<String> codes);
}
