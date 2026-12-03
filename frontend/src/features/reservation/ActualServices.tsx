import { formatWon } from '@/lib/format';
import { t } from '@/lib/i18n';

// 완료된 예약 상세의 「실제 받은 시술」 (#641, FR-VIS-01 · FR-PAY-04). GET /api/reservations/{id}의 actualServices.
// 예약 당시 메뉴나 지금 메뉴 가격이 아니라, 마감 때 그 방문에 남긴 시술 · 가격이다 (가격은 마감 당시 메뉴 가격이라 결제 금액과 다를 수 있다).
// 가격을 남기기 전에 마감한 시술은 price가 null → 「기록 없음」. 실제 시술 기록이 하나도 없으면 빈 상태 안내.

export type ActualService = { serviceMenuId: number; name: string; price: number | null; staff: { id: number; name: string } };

export function ActualServices({ items }: { items: ActualService[] }) {
  return (
    <section className="card detail-card actual-services" aria-labelledby="actual-services-title">
      <div className="pv-head">
        <h2 id="actual-services-title">{t('reservation.actual.title')}</h2>
      </div>
      {items.length === 0 ? (
        <p className="meta">{t('reservation.actual.empty')}</p>
      ) : (
        <>
          <ul className="as-list">
            {items.map((s, i) => (
              <li key={`${s.serviceMenuId}-${i}`}>
                <span>
                  {s.name}
                  <span className="meta"> · {s.staff.name}</span>
                </span>
                {s.price === null ? <span className="meta as-price">{t('reservation.actual.noPrice')}</span> : <span className="num as-price">{formatWon(s.price)}</span>}
              </li>
            ))}
          </ul>
          <p className="meta as-note">{t('reservation.actual.note')}</p>
        </>
      )}
    </section>
  );
}
