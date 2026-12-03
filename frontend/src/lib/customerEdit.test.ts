// node --test 로 돌린다: 고객 기본 정보 수정 (명세서 2장, F78 · 생년월일 F91)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCustomerEditRequest, validateCustomerEdit, type CustomerEditValues } from './customerEdit.ts';

const base: CustomerEditValues = { name: '모의 고객', phone: '', gender: '', birthDate: '', keepYear: null, channel: '' };
const today = { year: 2026, month: 12, day: 3 };

test('validateCustomerEdit: 번호는 비워도 되고, 적으면 형식을 본다', () => {
  assert.equal(validateCustomerEdit(base, today), null);
  assert.equal(validateCustomerEdit({ ...base, phone: '010-0000-9999' }, today), null);
  assert.equal(validateCustomerEdit({ ...base, phone: '01000009999' }, today), null);
  assert.match(validateCustomerEdit({ ...base, phone: '02-000-0000' }, today)!, /010/);
});

test('validateCustomerEdit: 이름 필수 · 50자, 생년월일은 비워도 되고 적으면 실제 있는 8자리 날짜', () => {
  assert.match(validateCustomerEdit({ ...base, name: '  ' }, today)!, /이름/);
  assert.match(validateCustomerEdit({ ...base, name: '가'.repeat(51) }, today)!, /50자/);
  assert.equal(validateCustomerEdit({ ...base, birthDate: '20051111' }, today), null);
  assert.equal(validateCustomerEdit({ ...base, birthDate: '20261203' }, today), null); // 오늘
  for (const d of ['20261204', '18991231', '1995', '19951', '20050230', '1995x111']) {
    assert.match(validateCustomerEdit({ ...base, birthDate: d }, today)!, /생년월일/, d);
  }
});

test('toCustomerEditRequest: 빈 번호는 null(그대로 둠), 빈 선택 칸은 null(비움), 선호 언어는 보내지 않는다', () => {
  assert.deepEqual(toCustomerEditRequest({ ...base, name: ' 바뀐 고객 ' }), {
    name: '바뀐 고객',
    phone: null,
    gender: null,
    birthYear: null, // 생년월일도 연도도 없으면 비움
    acquisitionChannel: null,
  });
  assert.deepEqual(
    toCustomerEditRequest({ name: '모의 고객', phone: ' 010-0000-9999 ', gender: 'FEMALE', birthDate: '19951111', keepYear: null, channel: 'INSTAGRAM' }),
    { name: '모의 고객', phone: '010-0000-9999', gender: 'FEMALE', birthDate: '19951111', acquisitionChannel: 'INSTAGRAM' },
  );
});

test('toCustomerEditRequest: 연도만 있던 고객이 칸을 비워 두면 그 연도를 그대로 다시 보낸다 (월일을 지어내지 않음)', () => {
  const r = toCustomerEditRequest({ ...base, keepYear: 1995 });
  assert.equal(r.birthYear, 1995);
  assert.equal('birthDate' in r, false);
  // 생년월일을 적으면 그것만 보낸다
  const r2 = toCustomerEditRequest({ ...base, keepYear: 1995, birthDate: '19950304' });
  assert.equal(r2.birthDate, '19950304');
  assert.equal('birthYear' in r2, false);
});
