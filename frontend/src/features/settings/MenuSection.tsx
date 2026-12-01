import { useEffect, useState } from 'react';
import { toast } from '@/components/common/Toast';
import { ApiError, api } from '@/lib/api';
import { formatWon } from '@/lib/format';
import {
  ATTRIBUTES,
  ATTRIBUTE_LABEL,
  CATEGORIES,
  CATEGORY_LABEL,
  DURATION_STEPS,
  changesPrediction,
  emptyMenuValues,
  formatDuration,
  toCategoryRequest,
  toCreateRequest,
  toCycleValues,
  toCyclesRequest,
  toMenuValues,
  toPatchRequest,
  validateCycles,
  validateMenu,
  validateNewCategory,
  type Category,
  type CategoryCycle,
  type CycleValues,
  type Menu,
  type MenuValues,
  type NewCategoryValues,
  type PredictionAttribute,
} from '@/lib/menus';
import { reloadCategories, type CategoryItem } from '@/lib/categories';
import { detailsText } from '@/lib/reservationForm';
import { t } from '@/lib/i18n';

// 시술 메뉴 · 카테고리 · 기본 주기 (FR-SET-02, F84). 변경은 원장 PIN이 필요하다 (api.ts가 PIN 창을 띄움).
// API: GET · POST · PATCH /api/service-menus, GET · POST · PATCH · DELETE /api/service-categories, PUT /api/category-cycles (docs CONTRACTS 6장 「매장 설정 (SET)」)
// 카테고리는 매장이 더하고 이름을 바꾸고 지운다 (#536). 지운 카테고리는 서버가 숨김으로 두어 지난 기록에는 이름이 남는다.
// 메뉴가 있는 카테고리를 지울 때는 메뉴를 다른 카테고리로 옮길지(moveTo) 함께 숨길지(hideMenus) 고른다.
// 메뉴의 기본 주기나 예측 속성을 바꾸면 그 메뉴를 받은 고객 전체의 예측이 다시 계산되므로 저장 전에 한 번 더 확인한다.

/** 편집 중인 메뉴 한 줄. `menuId`가 null이면 새 메뉴 */
type Editing = { menuId: number | null; category: Category; values: MenuValues; confirm: boolean; error: string; busy: boolean };
/** 카테고리 하나를 더하거나(code null) 이름을 바꾸거나 지우는 중. moveTo가 빈 값이면 메뉴도 함께 숨긴다 */
type CatEdit = { mode: 'add' | 'rename' | 'delete'; code: string | null; values: NewCategoryValues; moveTo: string; error: string; busy: boolean };

const errorText = (err: unknown): string =>
  err instanceof ApiError ? (err.code === 'invalid' ? (detailsText(err.details) ?? err.message) : err.message) : t('common.pin.tryLater');

/** @param industries 켜 둔 업종. 매장 정보에서 바뀌면 카테고리를 다시 읽는 신호로만 쓴다 */
export function MenuSection({ industries }: { industries: string[] | null | undefined }) {
  const [menus, setMenus] = useState<Menu[] | null>(null);
  const [cats, setCats] = useState<CategoryItem[] | null>(null);
  const [cycleValues, setCycleValues] = useState<CycleValues | null>(null);
  const [savedCycleValues, setSavedCycleValues] = useState<CycleValues | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [catEdit, setCatEdit] = useState<CatEdit | null>(null);
  const [filter, setFilter] = useState<string | null>(null); // null = 전체
  const [cycleError, setCycleError] = useState('');
  const [cycleBusy, setCycleBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // 카테고리는 공용 저장소로 다시 받아, 다른 화면의 카테고리 이름도 함께 바뀌게 한다
    Promise.all([api<Menu[]>('/api/service-menus', { silent: true }), reloadCategories()])
      .then(([m, c]) => {
        if (cancelled) return;
        if (!c) return setLoadFailed(true);
        setMenus(m);
        setCats(c);
        const v = toCycleValues(c.filter((x) => !x.deleted).map((x) => ({ category: x.code, minDays: x.cycleMinDays, maxDays: x.cycleMaxDays })));
        setCycleValues(v);
        setSavedCycleValues(v);
      })
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [reload, industries]);

  if (loadFailed && !menus) {
    return (
      <section id="st-menu" className="st-card">
        <h2 data-guide="settings-menu">{t('settings.menu.title')}</h2>
        <p className="st-meta">
          {t('settings.loadFailedDot')}{' '}
          <button
            type="button"
            className="st-btn"
            onClick={() => {
              setLoadFailed(false);
              setReload((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </button>
        </p>
      </section>
    );
  }
  if (!menus || !cats || !cycleValues || !savedCycleValues) {
    return (
      <section id="st-menu" className="st-card">
        <h2 data-guide="settings-menu">{t('settings.menu.title')}</h2>
        <p className="st-meta">{t('common.loading')}</p>
      </section>
    );
  }

  const active = cats.filter((c) => !c.deleted);
  const shown = active.map((c) => c.code);
  // 업종에서 끈 기본 카테고리만 알린다 (매장이 지운 카테고리는 알리지 않는다)
  const hidden = cats.filter((c) => c.deleted && (CATEGORIES as readonly string[]).includes(c.code)).map((c) => c.code);
  const visible = filter && shown.includes(filter) ? [filter] : shown;
  // 편집 중이던 카테고리가 꺼지면 편집을 닫는다 (안 닫으면 다른 버튼이 계속 잠긴다)
  if (editing && !shown.includes(editing.category)) setEditing(null);
  const busy = editing !== null || catEdit !== null;

  const catOf = (c: Category) => active.find((x) => x.code === c);
  const cycleOf = (c: Category): CategoryCycle | undefined => {
    const x = catOf(c);
    return x && { category: c, minDays: x.cycleMinDays, maxDays: x.cycleMaxDays };
  };

  const startEdit = (category: Category, menu?: Menu) =>
    setEditing({
      menuId: menu?.id ?? null,
      category,
      values: menu ? toMenuValues(menu) : emptyMenuValues(cycleOf(category)),
      confirm: false,
      error: '',
      busy: false,
    });

  const change = (patch: Partial<MenuValues>) => editing && setEditing({ ...editing, values: { ...editing.values, ...patch }, confirm: false, error: '' });

  async function saveMenu() {
    if (!editing || !menus) return;
    const problem = validateMenu(editing.values);
    if (problem) return setEditing({ ...editing, error: problem });
    const original = editing.menuId !== null ? menus.find((m) => m.id === editing.menuId) : undefined;
    const patch = original ? toPatchRequest(original, editing.values) : null;
    if (original && patch && Object.keys(patch).length === 0) return setEditing(null); // 바뀐 것이 없다
    if (patch && changesPrediction(patch) && !editing.confirm) return setEditing({ ...editing, confirm: true }); // 예측 재계산 확인
    setEditing({ ...editing, busy: true, error: '' });
    try {
      if (original && patch) await api(`/api/service-menus/${original.id}`, { method: 'PATCH', body: patch, silent: true });
      else await api('/api/service-menus', { method: 'POST', body: toCreateRequest(editing.category, editing.values), silent: true });
      toast(original ? t('settings.menu.editedToast') : t('settings.menu.addedToast'));
      setEditing(null);
      setReload((n) => n + 1);
    } catch (err) {
      setEditing({ ...editing, busy: false, confirm: false, error: errorText(err) });
    }
  }

  // ── 카테고리 더하기 · 이름 바꾸기 · 지우기 ──
  const openCat = (mode: CatEdit['mode'], code: string | null = null) =>
    setCatEdit({
      mode,
      code,
      values: { name: code ? CATEGORY_LABEL[code] : '', minDays: '28', maxDays: '56' },
      moveTo: active.find((c) => c.code !== code)?.code ?? '',
      error: '',
      busy: false,
    });
  const editCat = (patch: Partial<CatEdit>) => catEdit && setCatEdit({ ...catEdit, ...patch, error: '' });

  async function saveCat() {
    if (!catEdit) return;
    const { mode, code, values } = catEdit;
    const problem = mode === 'delete' ? null : validateNewCategory(values, mode === 'rename');
    if (problem) return setCatEdit({ ...catEdit, error: problem });
    setCatEdit({ ...catEdit, busy: true, error: '' });
    try {
      if (mode === 'add') {
        await api('/api/service-categories', { method: 'POST', body: toCategoryRequest(values), silent: true });
        toast(t('settings.cat.addedToast', { name: values.name.trim() }));
      } else if (mode === 'rename' && code) {
        await api(`/api/service-categories/${code}`, { method: 'PATCH', body: { name: values.name.trim() }, silent: true });
        toast(t('settings.cat.renamedToast'));
      } else if (code) {
        const menuCount = catOf(code)?.menuCount ?? 0;
        const query = menuCount === 0 ? '' : catEdit.moveTo ? `?moveTo=${encodeURIComponent(catEdit.moveTo)}` : '?hideMenus=true';
        await api(`/api/service-categories/${code}${query}`, { method: 'DELETE', silent: true });
        toast(t('settings.cat.deletedToast', { name: CATEGORY_LABEL[code] }));
        if (filter === code) setFilter(null);
      }
      setCatEdit(null);
      setReload((n) => n + 1);
    } catch (err) {
      setCatEdit({ ...catEdit, busy: false, error: errorText(err) });
    }
  }

  const cyclesDirty = JSON.stringify(cycleValues) !== JSON.stringify(savedCycleValues);

  async function saveCycles() {
    if (!cycleValues) return;
    const problem = validateCycles(cycleValues);
    if (problem) return setCycleError(problem);
    setCycleBusy(true);
    setCycleError('');
    try {
      await api('/api/category-cycles', { method: 'PUT', body: toCyclesRequest(cycleValues), silent: true });
      toast(t('settings.menu.cyclesToast'));
      setReload((n) => n + 1);
    } catch (err) {
      setCycleError(errorText(err));
    } finally {
      setCycleBusy(false);
    }
  }

  /** 카테고리 더하기 · 이름 바꾸기 · 지우기 한 줄 */
  const catForm = (ce: CatEdit) => {
    const menuCount = catOf(ce.code ?? '')?.menuCount ?? 0;
    return (
      <div className="st-row st-edit">
        {ce.mode === 'delete' ? (
          <>
            <span className="grow">{t('settings.cat.deleteAsk', { name: CATEGORY_LABEL[ce.code ?? ''] })}</span>
            {menuCount > 0 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexBasis: '100%', flexWrap: 'wrap' }}>
                <span className="st-meta">{t('settings.cat.hasMenus', { n: menuCount })}</span>
                <select className="st-time" aria-label={t('settings.cat.menusAria')} value={ce.moveTo} onChange={(e) => editCat({ moveTo: e.target.value })}>
                  {active
                    .filter((c) => c.code !== ce.code)
                    .map((c) => (
                      <option key={c.code} value={c.code}>
                        {t('settings.cat.moveTo', { name: CATEGORY_LABEL[c.code] })}
                      </option>
                    ))}
                  <option value="">{t('settings.cat.hideMenus')}</option>
                </select>
              </span>
            ) : null}
          </>
        ) : (
          <>
            <input
              className="st-fld grow"
              maxLength={30}
              autoFocus
              placeholder={t('settings.cat.namePh')}
              aria-label={t('settings.cat.namePh')}
              value={ce.values.name}
              onChange={(e) => editCat({ values: { ...ce.values, name: e.target.value } })}
              onKeyDown={(e) => e.key === 'Enter' && void saveCat()}
            />
            {ce.mode === 'add' ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="st-meta">{t('settings.cat.cycle')}</span>
                <input className="st-time num" inputMode="numeric" aria-label={t('settings.cat.minAria')} value={ce.values.minDays} onChange={(e) => editCat({ values: { ...ce.values, minDays: e.target.value } })} />~
                <input className="st-time num" inputMode="numeric" aria-label={t('settings.cat.maxAria')} value={ce.values.maxDays} onChange={(e) => editCat({ values: { ...ce.values, maxDays: e.target.value } })} />
                {t('settings.menu.dayUnit')}
              </span>
            ) : null}
          </>
        )}
        {ce.error ? (
          <p className="st-err" style={{ flexBasis: '100%' }} role="alert">
            {ce.error}
          </p>
        ) : null}
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <button type="button" className="st-btn" disabled={ce.busy} onClick={() => setCatEdit(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="st-btn p" disabled={ce.busy} onClick={() => void saveCat()}>
            {ce.busy ? t('common.saving') : ce.mode === 'add' ? t('settings.menu.add') : ce.mode === 'rename' ? t('customer.save') : t('settings.cat.delete')}
          </button>
        </span>
      </div>
    );
  };

  return (
    <section id="st-menu" className="st-card">
      <h2 data-guide="settings-menu">{t('settings.menu.title')}</h2>
      <p className="st-meta">{t('settings.menu.intro')}</p>
      <div className="st-note">
        <b>{t('settings.menu.excludePre')}</b>{t('settings.menu.excludeBody')}
        <br />
        <b>{t('settings.menu.endPre')}</b>{t('settings.menu.endBody')}
      </div>

      {hidden.length > 0 ? (
        <p className="st-meta">
          {t('settings.menu.hidden', { list: hidden.map((c) => CATEGORY_LABEL[c]).join(' · ') })}
        </p>
      ) : null}

      {/* 등록된 카테고리로 만든 상단 필터 (카테고리별 메뉴 개수) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <span className="st-seg" role="group" aria-label={t('settings.cat.filterAria')} style={{ flexWrap: 'wrap' }}>
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>
            {t('settings.cat.all')} <span className="num">{menus.filter((m) => shown.includes(m.category)).length}</span>
          </button>
          {active.map((c) => (
            <button key={c.code} type="button" aria-pressed={filter === c.code} onClick={() => setFilter(c.code)}>
              {CATEGORY_LABEL[c.code]} <span className="num">{c.menuCount}</span>
            </button>
          ))}
        </span>
        <button type="button" className="st-btn add" disabled={busy} onClick={() => openCat('add')}>
          {t('settings.cat.add')}
        </button>
      </div>
      {catEdit?.mode === 'add' ? catForm(catEdit) : null}

      {/* 카테고리별 메뉴 묶음 (아코디언). 넓은 화면에서 두 열 (SettingsPage.css .st-catgrid) */}
      <div className="st-catgrid">
        {visible.map((cat) => {
          const list = menus.filter((m) => m.category === cat);
          const cycle = cycleOf(cat);
          const newHere = editing !== null && editing.menuId === null && editing.category === cat;
          return (
            <details key={cat} className="st-catbox" open>
              <summary className="st-cat">
                {CATEGORY_LABEL[cat]} <span className="st-meta num">{t('settings.menu.catDefault', { range: cycle ? t('settings.menu.daysRange', { min: cycle.minDays, max: cycle.maxDays }) : '-' })}</span>
              </summary>
              {catEdit !== null && catEdit.mode !== 'add' && catEdit.code === cat ? (
                catForm(catEdit)
              ) : (
                <div className="st-row">
                  <span className="grow st-meta">{t('settings.cat.menuCount', { n: list.length })}</span>
                  <button type="button" className="st-btn" disabled={busy} onClick={() => openCat('rename', cat)}>
                    {t('settings.cat.rename')}
                  </button>
                  <button type="button" className="st-btn" disabled={busy || active.length === 1} title={active.length === 1 ? t('settings.cat.lastOne') : undefined} onClick={() => openCat('delete', cat)}>
                    {t('settings.cat.delete')}
                  </button>
                </div>
              )}
              {list.length === 0 && !newHere ? <p className="st-meta">{t('settings.menu.noMenus')}</p> : null}
              {list.map((m) =>
                editing?.menuId === m.id ? (
                  <MenuEditor key={m.id} editing={editing} onChange={change} onSave={() => void saveMenu()} onCancel={() => setEditing(null)} />
                ) : (
                  <div className="st-row" key={m.id}>
                    <span className="grow nm">{m.name}</span>
                    <span className="num">{formatWon(m.price)}</span>
                    <span className="num st-meta">{formatDuration(m.durationMinutes)}</span>
                    <span className="num st-meta">
                      {t('settings.menu.cycleOf', { min: m.cycleMinDays, max: m.cycleMaxDays })}
                    </span>
                    <span className={m.predictionAttribute === 'NORMAL' ? 'st-tag' : 'st-tag w'}>{ATTRIBUTE_LABEL[m.predictionAttribute]}</span>
                    <button type="button" className="st-btn" disabled={busy} onClick={() => startEdit(cat, m)}>
                      {t('customer.edit')}
                    </button>
                  </div>
                ),
              )}
              {newHere && editing ? (
                <MenuEditor editing={editing} onChange={change} onSave={() => void saveMenu()} onCancel={() => setEditing(null)} />
              ) : (
                <div className="st-row">
                  <button type="button" className="st-btn add" disabled={busy} onClick={() => startEdit(cat)}>
                    {t('settings.menu.addMenu', { category: CATEGORY_LABEL[cat] })}
                  </button>
                </div>
              )}
            </details>
          );
        })}
      </div>

      <div>
        <div className="st-lbl">{t('settings.menu.catCycles')}</div>
        <p className="st-meta">{t('settings.menu.catCyclesNote')}</p>
        <div className="st-rowgrid">
          {shown
            .filter((cat) => cycleValues[cat])
            .map((cat) => (
              <div className="st-row" key={cat}>
                <span className="nm" style={{ width: 64, fontWeight: 600 }}>
                  {CATEGORY_LABEL[cat]}
                </span>
                <input
                  className="st-time num"
                  inputMode="numeric"
                  aria-label={t('settings.menu.catMinAria', { category: CATEGORY_LABEL[cat] })}
                  value={cycleValues[cat].minDays}
                  onChange={(e) => {
                    setCycleError('');
                    setCycleValues({ ...cycleValues, [cat]: { ...cycleValues[cat], minDays: e.target.value } });
                  }}
                />
                <span>~</span>
                <input
                  className="st-time num"
                  inputMode="numeric"
                  aria-label={t('settings.menu.catMaxAria', { category: CATEGORY_LABEL[cat] })}
                  value={cycleValues[cat].maxDays}
                  onChange={(e) => {
                    setCycleError('');
                    setCycleValues({ ...cycleValues, [cat]: { ...cycleValues[cat], maxDays: e.target.value } });
                  }}
                />
                <span className="st-meta">{t('settings.menu.dayUnit')}</span>
              </div>
            ))}
        </div>
        {cycleError ? (
          <p className="st-err" role="alert">
            {cycleError}
          </p>
        ) : null}
        <div className="st-savebar">
          <span className="st-meta">{cyclesDirty ? t('settings.unsaved') : t('settings.noChange')}</span>
          <button type="button" className="st-btn p" disabled={!cyclesDirty || cycleBusy} onClick={() => void saveCycles()}>
            {cycleBusy ? t('common.saving') : t('settings.menu.cyclesSave')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** 메뉴 한 줄 편집 (수정 · 추가 공용). 기본 주기나 예측 속성을 바꾸면 저장 전에 재계산 확인을 한 번 더 받는다 */
function MenuEditor(props: { editing: Editing; onChange: (patch: Partial<MenuValues>) => void; onSave: () => void; onCancel: () => void }) {
  const { editing, onChange, onSave, onCancel } = props;
  const v = editing.values;
  const isNew = editing.menuId === null;
  const label = (k: string) => t('settings.menu.fieldAria', { menu: isNew ? t('settings.menu.newMenu') : v.name, field: k });
  return (
    <div className="st-row st-edit">
      <input className="st-fld grow" placeholder={t('settings.menu.fName')} aria-label={label(t('settings.menu.fName'))} maxLength={100} value={v.name} onChange={(e) => onChange({ name: e.target.value })} autoFocus />
      <input className="st-time num" inputMode="numeric" placeholder={t('settings.menu.fPriceWon')} aria-label={label(t('settings.menu.fPrice'))} value={v.price} onChange={(e) => onChange({ price: e.target.value })} />
      <select className="st-time" aria-label={label(t('settings.menu.fDuration'))} value={v.durationMinutes} onChange={(e) => onChange({ durationMinutes: Number(e.target.value) })}>
        {DURATION_STEPS.map((m) => (
          <option key={m} value={m}>
            {formatDuration(m)}
          </option>
        ))}
      </select>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input className="st-time num" inputMode="numeric" aria-label={label(t('settings.menu.fCycleMin'))} value={v.cycleMinDays} onChange={(e) => onChange({ cycleMinDays: e.target.value })} />~
        <input className="st-time num" inputMode="numeric" aria-label={label(t('settings.menu.fCycleMax'))} value={v.cycleMaxDays} onChange={(e) => onChange({ cycleMaxDays: e.target.value })} />{t('settings.menu.dayUnit')}
      </span>
      <select
        className="st-time"
        aria-label={label(t('settings.menu.fAttr'))}
        value={v.predictionAttribute}
        onChange={(e) => onChange({ predictionAttribute: e.target.value as PredictionAttribute })}
      >
        {ATTRIBUTES.map(([value, text]) => (
          <option key={value} value={value}>
            {t(text)}
          </option>
        ))}
      </select>
      {editing.confirm ? (
        <div className="st-note" style={{ flexBasis: '100%' }} role="alert">
          {t('settings.menu.recalcPre')}<b>{t('settings.menu.recalcBold')}</b>{t('settings.menu.recalcPost')}
        </div>
      ) : null}
      {editing.error ? (
        <p className="st-err" style={{ flexBasis: '100%' }} role="alert">
          {editing.error}
        </p>
      ) : null}
      <span style={{ display: 'inline-flex', gap: 8 }}>
        <button type="button" className="st-btn" disabled={editing.busy} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="button" className="st-btn p" disabled={editing.busy} onClick={onSave}>
          {editing.busy ? t('common.saving') : editing.confirm ? t('settings.menu.yesSave') : isNew ? t('settings.menu.add') : t('customer.save')}
        </button>
      </span>
    </div>
  );
}
