package com.tuktaklab.keepsy.account;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tuktaklab.keepsy.common.error.ApiException;
import com.tuktaklab.keepsy.common.error.ErrorCode;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 가입 때 고르는 매장 업종 검사 (Keepsy #421, F72). 켜고 끄기는 settings의 시술 카테고리가 맡는다 (#536). DB 없이 돈다. */
class ShopIndustriesTest {

    private static void assertInvalid(List<String> values) {
        assertThatThrownBy(() -> Shop.requireIndustries(values))
                .isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).errorCode())
                .isEqualTo(ErrorCode.INVALID);
    }

    @Test
    void 기본_카테고리_5개_중_하나_이상이면_통과() {
        assertThatCode(() -> Shop.requireIndustries(List.of("ETC", "NAIL")))
                .doesNotThrowAnyException();
        assertThatCode(() -> Shop.requireIndustries(Shop.CATEGORIES)).doesNotThrowAnyException();
    }

    @Test
    void 비었거나_null이면_invalid() {
        assertInvalid(List.of());
        assertInvalid(null);
    }

    @Test
    void 같은_값이_두_번이거나_5개_밖의_값이거나_null이_섞이면_invalid() {
        assertInvalid(List.of("NAIL", "NAIL"));
        assertInvalid(List.of("NAIL", "HAIR"));
        assertInvalid(List.of("nail"));
        assertInvalid(Arrays.asList("NAIL", null));
    }
}
