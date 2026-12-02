package com.tuktaklab.keepsy.account;

import com.tuktaklab.keepsy.common.time.TimeConfig;
import com.tuktaklab.keepsy.common.web.PageResponse;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 변경 이력 조회 (Keepsy #577). {@code change_log}는 {@link
 * com.tuktaklab.keepsy.common.audit.ChangeLogger}가 쓰고, 여기는 읽기만 한다. 수정 · 삭제 경로는 없다. 항상 세션 매장의 행만 본다
 * (NFR-03).
 */
@Repository
@RequiredArgsConstructor
class ChangeLogQuery {

    record Item(
            long id,
            OffsetDateTime changedAt,
            Long staffId,
            String staffName,
            String actorType,
            String access,
            String targetType,
            Long targetId,
            String action,
            Map<String, Object> before,
            Map<String, Object> after) {}

    /** 조건. null이면 거르지 않는다. 기간은 changed_at 날짜 기준 양 끝 포함 */
    record Filter(LocalDate from, LocalDate to, Long staffId, String targetType, String action) {}

    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final NamedParameterJdbcTemplate jdbc;
    private final JsonMapper json;

    /** 최신순, 같으면 ID 역순 (idx_change_log_shop_changed · idx_change_log_shop_staff_changed) */
    @Transactional(readOnly = true)
    PageResponse<Item> find(long shopId, Filter filter, int page, int size) {
        MapSqlParameterSource p = new MapSqlParameterSource("shopId", shopId);
        StringBuilder where = new StringBuilder(" WHERE shop_id = :shopId");
        if (filter.from() != null) {
            where.append(" AND changed_at >= :from");
            p.addValue("from", filter.from().atStartOfDay());
        }
        if (filter.to() != null) {
            where.append(" AND changed_at < :toExclusive");
            p.addValue("toExclusive", filter.to().plusDays(1).atStartOfDay());
        }
        if (filter.staffId() != null) {
            where.append(" AND staff_id = :staffId");
            p.addValue("staffId", filter.staffId());
        }
        if (filter.targetType() != null) {
            where.append(" AND target_type = :targetType");
            p.addValue("targetType", filter.targetType());
        }
        if (filter.action() != null) {
            where.append(" AND action = :action");
            p.addValue("action", filter.action());
        }
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM change_log" + where, p, Long.class);
        p.addValue("size", size).addValue("offset", (long) page * size);
        List<Item> items =
                jdbc.query(
                        "SELECT id, changed_at, staff_id, staff_name, actor_type, access, target_type,"
                                + " target_id, action, before_json, after_json FROM change_log"
                                + where
                                + " ORDER BY changed_at DESC, id DESC LIMIT :size OFFSET :offset",
                        p,
                        (rs, i) ->
                                new Item(
                                        rs.getLong("id"),
                                        TimeConfig.offset(
                                                rs.getObject("changed_at", LocalDateTime.class)),
                                        rs.getObject("staff_id", Long.class),
                                        rs.getString("staff_name"),
                                        rs.getString("actor_type"),
                                        rs.getString("access"),
                                        rs.getString("target_type"),
                                        rs.getObject("target_id", Long.class),
                                        rs.getString("action"),
                                        parse(rs.getString("before_json")),
                                        parse(rs.getString("after_json"))));
        return new PageResponse<>(items, page, size, total == null ? 0 : total);
    }

    private Map<String, Object> parse(String text) {
        return text == null ? null : json.readValue(text, MAP);
    }
}
