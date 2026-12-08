import { expect, test } from './fixtures';
import type { Locator } from '@playwright/test';
import {
  cancelReservationByApi,
  deleteRoomByApi,
  expectTestIdBelow,
  expectTestIdPairsOnSameRow,
  expectTestIdsInDomOrder,
  loginByApi,
  nextWeekdayReservationLocalInputs,
} from './helpers';
import { toServiceDateTimeLocal } from '../../shared/utils/reservationTime';

async function expectFormControlsContained(container: Locator) {
  const metrics = await container.evaluate((element) => {
    const containerRect = element.getBoundingClientRect();

    return Array.from(element.querySelectorAll<HTMLElement>('input:not([type="checkbox"]), select, textarea')).map((control) => {
      const controlRect = control.getBoundingClientRect();
      const style = getComputedStyle(control);

      return {
        type: control instanceof HTMLInputElement ? control.type : control.tagName.toLowerCase(),
        controlLeft: controlRect.left,
        controlRight: controlRect.right,
        containerLeft: containerRect.left,
        containerRight: containerRect.right,
        controlHeight: controlRect.height,
        appearance: style.appearance,
        lineHeight: style.lineHeight,
        maxHeight: style.maxHeight,
        minInlineSize: style.minInlineSize,
        maxInlineSize: style.maxInlineSize,
        paddingBlockStart: style.paddingBlockStart,
        paddingBlockEnd: style.paddingBlockEnd,
        paddingInlineStart: style.paddingInlineStart,
        paddingInlineEnd: style.paddingInlineEnd,
        textAlign: style.textAlign,
      };
    });
  });

  expect(metrics.length).toBeGreaterThan(0);
  for (const metric of metrics) {
    expect(metric.controlLeft).toBeGreaterThanOrEqual(metric.containerLeft - 1);
    expect(metric.controlRight).toBeLessThanOrEqual(metric.containerRight + 1);
    expect(metric.minInlineSize).toBe('0px');
    expect(metric.maxInlineSize).toBe('100%');
    if (metric.type === 'date') {
      expect(metric.controlHeight).toBe(40);
      expect(metric.appearance).toBe('none');
      expect(metric.lineHeight).toBe('38px');
      expect(metric.maxHeight).toBe('40px');
      expect(metric.paddingBlockStart).toBe('0px');
      expect(metric.paddingBlockEnd).toBe('0px');
      expect(Number.parseFloat(metric.paddingInlineStart)).toBeGreaterThan(0);
      expect(Number.parseFloat(metric.paddingInlineEnd)).toBeGreaterThan(0);
      expect(metric.textAlign).toBe('center');
    }
  }
}

test('desktop filter controls share a 40px height', async ({ page, request }) => {
  await loginByApi(request);
  await page.setViewportSize({ width: 1440, height: 900 });

  const filters = [
    { route: '/admin/reservations', selector: '.filter-bar' },
    { route: '/admin/audit', selector: '.filter-bar' },
    { route: '/admin/recurrences', selector: '.filter-bar' },
    { route: '/admin/rooms', selector: '.inline-filter' },
  ];

  for (const filter of filters) {
    await page.goto(filter.route);
    const controls = page
      .locator(filter.selector)
      .locator('input:not([type="checkbox"]):not([type="radio"]):not([type="color"]), select, button');
    await expect(controls.first()).toBeVisible();
    const heights = await controls.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );
    expect(heights).toEqual(heights.map(() => 40));
  }
});

test('form controls stay within admin panels on narrow screens', async ({ page, request }) => {
  await loginByApi(request);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/admin/reservations');
  await expectFormControlsContained(page.locator('.filter-bar'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/admin/settings');
  await expectFormControlsContained(page.getByTestId('settings-form'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/admin/timetable');
  await expectFormControlsContained(page.locator('.timetable-panel'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByTestId('timetable-new-request-button').click();
  const requestPanel = page.getByTestId('timetable-quick-add-panel');
  await expectFormControlsContained(requestPanel);
  const requestControlHeights = await Promise.all([
    page.getByTestId('quick-add-start-input-date').evaluate((element) => element.getBoundingClientRect().height),
    page.getByTestId('quick-add-start-input').evaluate((element) => element.getBoundingClientRect().height),
  ]);
  expect(requestControlHeights).toEqual([40, 40]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/admin/audit');
  await expectFormControlsContained(page.locator('.audit-filter'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/admin/recurrences');
  await expectFormControlsContained(page.getByTestId('recurrence-form'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/admin/rooms');
  await page.getByTestId('room-create-button').click();
  await expectFormControlsContained(page.getByTestId('room-form'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByTestId('room-form-close').click();

  await page.goto('/admin/settings/tags');
  await page.locator('.page-header .primary-button').click();
  await expectFormControlsContained(page.locator('.quick-add-form'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('settings keep related fields paired on desktop and stacked in order on mobile', async ({ page, request }) => {
  await loginByApi(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/settings');

  await expect(page.getByLabel('예약 가능 시작일')).toBeVisible();
  await expect(page.getByLabel('예약 가능 종료일')).toBeVisible();
  await expect(page.getByTestId('settings-form')).not.toContainText('학기 시작일');
  await expect(page.getByTestId('settings-form')).not.toContainText('학기 종료일');

  const pairIds = ['settings-semester-pair', 'settings-hours-pair', 'settings-duration-pair'];
  for (const pairId of pairIds) {
    const pair = page.getByTestId(pairId);
    const labels = pair.locator('label');
    await expect(labels).toHaveCount(2);
    const desktopBoxes = await labels.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, top: box.top };
      }),
    );
    expect(Math.abs(desktopBoxes[0].top - desktopBoxes[1].top)).toBeLessThanOrEqual(1);
    expect(desktopBoxes[1].left).toBeGreaterThan(desktopBoxes[0].left);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const pairId of pairIds) {
    const labels = page.getByTestId(pairId).locator('label');
    const mobileBoxes = await labels.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, top: box.top };
      }),
    );
    expect(Math.abs(mobileBoxes[0].left - mobileBoxes[1].left)).toBeLessThanOrEqual(1);
    expect(mobileBoxes[1].top).toBeGreaterThan(mobileBoxes[0].top);
  }
});

test('reservation list applies all draft filters on submit and survives reload', async ({ page, request }) => {
  await loginByApi(request);
  await page.goto('/admin/reservations');

  await expect(page.locator('.sidebar').getByRole('link', { name: 'CSV 내보내기' })).toHaveCount(0);
  const csvButton = page.locator('.page-header').getByRole('button', { name: 'CSV 내보내기' });
  await expect(csvButton).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await csvButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('reservations.csv');

  await page.getByTestId('reservation-status-filter').selectOption('CONFIRMED');
  await page.getByTestId('reservation-keyword-filter').fill('testing-');
  await page.getByTestId('reservation-from-date-filter').fill('2026-05-01');
  await expect(page).not.toHaveURL(/status=CONFIRMED/);
  await expect(page).not.toHaveURL(/keyword=testing-/);
  await expect(page).not.toHaveURL(/fromDate=2026-05-01/);
  await page.getByTestId('reservation-search-button').click();

  await expect(page).toHaveURL(/status=CONFIRMED/);
  await expect(page).toHaveURL(/keyword=testing-/);
  await expect(page).toHaveURL(/fromDate=2026-05-01/);
  await expect(page).toHaveURL(/page=0/);

  await page.reload();

  await expect(page.getByTestId('reservation-status-filter')).toHaveValue('CONFIRMED');
  await expect(page.getByTestId('reservation-keyword-filter')).toHaveValue('testing-');
  await expect(page.getByTestId('reservation-from-date-filter')).toHaveValue('2026-05-01');
});

test('reservation list and detail expose timetable links with reservation date and room context', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('timetable-link-room');
  const reservationDay = nextWeekdayReservationLocalInputs({ daysAhead: 21, startHour: 10, endHour: 11 }).date;
  const reservation = await e2eData.createTestReservation(room.id, 'timetable-link', {
    startAt: `${reservationDay}T10:00:00+09:00`,
    endAt: `${reservationDay}T11:00:00+09:00`,
    memo: 'testing-timetable-link-seed',
  });
  const purpose = reservation.purpose || '';

  try {
    await page.goto(`/admin/reservations?keyword=${encodeURIComponent(purpose)}`);
    await page.getByTestId('reservation-row-timetable-link').click();

    await expect(page).toHaveURL(/\/admin\/timetable/);
    await expect(page).toHaveURL(/view=date/);
    await expect(page).toHaveURL(new RegExp(`date=${reservationDay}`));
    await expect(page).toHaveURL(new RegExp(`roomId=${room.id}`));

    await page.goto(`/admin/reservations/${reservation.id}`);
    await expect(page.getByRole('button', { name: '목록으로', exact: true })).toHaveCount(0);
    await expect(page.locator('.reservation-detail-page-header .muted')).toHaveCount(0);
    const adminDateTime = await page.locator('.reservation-detail-main dt', { hasText: '날짜/시간' })
      .locator('xpath=following-sibling::dd').innerText();
    expect(adminDateTime.match(/\([월화수목금토일]\)/g)).toHaveLength(2);
    const detailActions = page.getByTestId('reservation-primary-actions').locator('button, a');
    await expect(detailActions).toHaveText([
      '승인',
      '예약 취소',
      '수정',
      '복제',
    ]);
    const actionTops = await detailActions.evaluateAll((elements) =>
      elements.map((element) => Math.round(element.getBoundingClientRect().top)),
    );
    expect(new Set(actionTops).size).toBe(1);
    await page.getByTestId('reservation-detail-timetable-link').click();

    await expect(page).toHaveURL(/\/admin\/timetable/);
    await expect(page).toHaveURL(/view=date/);
    await expect(page).toHaveURL(new RegExp(`date=${reservationDay}`));
    await expect(page).toHaveURL(new RegExp(`roomId=${room.id}`));
  } finally {
    await cancelReservationByApi(request, reservation.id, 'testing-cleanup');
    await deleteRoomByApi(request, room.id);
  }
});

test('reservation detail action groups remain distinct without horizontal overflow on mobile', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('reservation-mobile-actions-room');
  const reservation = await e2eData.createTestReservation(room.id, 'reservation-mobile-actions');

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/reservations/${reservation.id}`);

    const actions = page.getByTestId('reservation-primary-actions');
    await expect(actions.locator('button, a')).toHaveText(['승인', '예약 취소', '수정', '복제']);
    await expect(page.getByTestId('reservation-edit-link')).toBeVisible();
    await expect(page.getByTestId('reservation-duplicate-link')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await cancelReservationByApi(request, reservation.id, 'testing-cleanup');
    await deleteRoomByApi(request, room.id);
  }
});

test('reservation edit: saved changes are visible on detail and list', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('reservation-edit-room');
  const reservation = await e2eData.createTestReservation(room.id, 'reservation-edit-seed');
  const updatedPurpose = e2eData.name('reservation-edit-updated');
  const processingMemo = '첫 번째 처리 내용\n두 번째 처리 내용';

  try {
    await page.goto(`/admin/reservations/${reservation.id}`);
    await page.getByTestId('reservation-edit-link').click();

    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}/edit$`));
    await expectTestIdsInDomOrder(page, [
      'reservation-purpose-input',
      'reservation-room-select',
      'reservation-date-input',
      'reservation-start-input',
      'reservation-end-input',
      'reservation-applicant-name-input',
      'reservation-show-applicant-name-input',
      'reservation-phone-input',
      'reservation-email-input',
      'reservation-status-select',
      'reservation-memo-input',
    ]);
    await expectTestIdPairsOnSameRow(page, [
      ['reservation-room-select', 'reservation-date-input'],
      ['reservation-start-input', 'reservation-end-input'],
      ['reservation-applicant-name-input', 'reservation-phone-input'],
      ['reservation-email-input', 'reservation-status-select'],
    ]);
    await expectTestIdBelow(page, 'reservation-applicant-name-input', 'reservation-show-applicant-name-input');
    await expect(page.getByTestId('reservation-show-applicant-name-input').locator('xpath=ancestor::fieldset')).toHaveCount(0);
    await expect(page.getByTestId('reservation-purpose-input').locator('..')).toHaveClass(/full-span/);
    await expect(page.getByTestId('reservation-status-select')).toBeEditable();
    await expect(page.getByTestId('reservation-memo-input').locator('..')).toHaveClass(/full-span/);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByTestId('reservation-start-input').locator('option[value="09:05"]')).toHaveCount(1);
    const phoneInput = page.getByTestId('reservation-phone-input');
    await expect(phoneInput).toHaveAttribute('type', 'tel');
    await expect(phoneInput).toHaveAttribute('inputmode', 'tel');
    await phoneInput.fill('010.1234.5678');
    await page.getByTestId('reservation-save-button').click();
    await expect(phoneInput.locator('..')).toContainText('전화번호는 숫자, 하이픈(-), 공백만 입력해 주세요.');
    await page.getByTestId('reservation-room-select').selectOption({ label: room.name });
    await expect(page.getByTestId('reservation-room-select')).toHaveValue(room.id);
    await page.getByTestId('reservation-purpose-input').fill(updatedPurpose);
    await page.getByTestId('reservation-email-input').fill('');
    await phoneInput.fill('');
    await page.getByTestId('reservation-memo-input').fill(processingMemo);
    const updateResponsePromise = page.waitForResponse((response) =>
      response.url().includes(`/api/admin/reservations/${reservation.id}`) &&
      response.request().method() === 'PUT',
    );
    await page.getByTestId('reservation-save-button').click();
    const updateResponse = await updateResponsePromise;
    const updatePayload = JSON.parse(updateResponse.request().postData() || '{}') as {
      applicantEmail?: string | null;
      applicantPhone?: string | null;
      memo?: string;
    };
    expect(updatePayload.applicantEmail).toBeNull();
    expect(updatePayload.applicantPhone).toBeNull();
    expect(updatePayload.memo).toBe(processingMemo);

    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}$`));
    await expect(page.getByTestId('reservation-purpose')).toHaveText(updatedPurpose);
    await expect(page.getByTestId('reservation-detail-applicant-email').locator('span').first()).toHaveText('-');
    await expect(page.getByTestId('reservation-detail-applicant-email')).toContainText('(비공개)');
    await expect(page.getByTestId('reservation-detail-applicant-phone').locator('span').first()).toHaveText('-');
    await expect(page.getByTestId('reservation-detail-applicant-phone')).toContainText('(비공개)');
    const updatedHistory = page.locator('.timeline > li').filter({ hasText: '첫 번째 처리 내용' });
    await expect(updatedHistory).toBeVisible();
    const displayedMemo = updatedHistory.locator('.processing-memo');
    await expect(displayedMemo).toHaveCSS('white-space', 'pre-wrap');
    await expect(displayedMemo).toHaveCSS('overflow-wrap', 'anywhere');
    expect((await displayedMemo.innerText()).split('\n')).toEqual([
      '처리 메모: 첫 번째 처리 내용',
      '두 번째 처리 내용',
    ]);
    await expect(updatedHistory).not.toContainText('삭제된 공간');
    await expect(updatedHistory.locator('.timeline-diff-row', { hasText: '공간' })).toHaveCount(0);

    await page.goto(`/admin/reservations?keyword=${encodeURIComponent(updatedPurpose)}`);
    await expect(page.getByTestId('reservations-table')).toContainText(updatedPurpose);
    await expect(page.getByTestId('reservations-table')).toContainText(room.name);
  } finally {
    await cancelReservationByApi(request, reservation.id, 'testing-cleanup');
    await deleteRoomByApi(request, room.id);
  }
});

test('reservation edit replaces an inactive current room without getting stuck loading', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const inactiveRoom = await e2eData.createTestRoom('reservation-edit-inactive-current');
  const replacementRoom = await e2eData.createTestRoom('reservation-edit-active-replacement');
  const reservation = await e2eData.createTestReservation(inactiveRoom.id, 'reservation-edit-inactive-room');
  await e2eData.setTestRoomEnabled(inactiveRoom.id, false);

  await page.goto(`/admin/reservations/${reservation.id}`);
  await page.getByTestId('reservation-edit-link').click();

  const roomSelect = page.getByTestId('reservation-room-select');
  await expect(roomSelect).toBeVisible();
  await expect(roomSelect).toHaveValue(inactiveRoom.id);
  await expect(roomSelect.locator(`option[value="${inactiveRoom.id}"]`)).toHaveAttribute('disabled', '');
  await expect(page.getByText('현재 공간은 예약 대상에서 제외되었습니다. 수정하려면 다른 공간을 선택해 주세요.')).toBeVisible();
  await expect(page.getByTestId('reservation-save-button')).toBeDisabled();

  await roomSelect.selectOption(replacementRoom.id);
  await expect(page.getByTestId('reservation-save-button')).toBeEnabled();
  await page.getByTestId('reservation-save-button').click();

  await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}$`));
  await expect(page.locator('.reservation-detail-main')).toContainText(replacementRoom.name);
});

test('reservation edit: no-op save closes without an update while a memo-only save persists', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('reservation-no-op-room');
  const reservation = await e2eData.createTestReservation(room.id, 'reservation-no-op');
  let updateRequests = 0;
  page.on('request', (requestEvent) => {
    if (
      requestEvent.method() === 'PUT'
      && requestEvent.url().includes(`/api/admin/reservations/${reservation.id}`)
    ) updateRequests += 1;
  });

  try {
    await page.goto(`/admin/reservations/${reservation.id}`);
    await page.getByTestId('reservation-edit-link').click();
    await expect(page.getByTestId('reservation-save-button')).toBeVisible();
    await page.getByTestId('reservation-memo-input').fill('   ');
    await page.getByTestId('reservation-save-button').click();

    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}$`));
    expect(updateRequests).toBe(0);
    await expect(page.getByRole('status')).toHaveCount(0);

    await page.getByTestId('reservation-edit-link').click();
    await page.getByTestId('reservation-memo-input').fill('testing-reservation-memo-only');
    const updateResponsePromise = page.waitForResponse((response) =>
      response.url().includes(`/api/admin/reservations/${reservation.id}`)
      && response.request().method() === 'PUT',
    );
    await page.getByTestId('reservation-save-button').click();
    await updateResponsePromise;

    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}$`));
    expect(updateRequests).toBe(1);
    const memoHistory = page.locator('.timeline > li').filter({ hasText: 'testing-reservation-memo-only' });
    await expect(memoHistory).toBeVisible();
    await expect(memoHistory).not.toContainText('삭제된 공간');
  } finally {
    await cancelReservationByApi(request, reservation.id, 'testing-cleanup');
    await deleteRoomByApi(request, room.id);
  }
});

test('public form reservation edit does not offer applicant name visibility', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('public-visibility-edit-room');
  const reservation = await e2eData.createTestPublicReservation(room.id, 'public-visibility-edit');

  await page.goto(`/admin/reservations/${reservation.id}`);
  await expect(page.getByTestId('reservation-detail-applicant-name')).toContainText('(비공개)');

  await page.goto(`/admin/reservations/${reservation.id}/edit`);
  await expect(page.getByTestId('reservation-save-button')).toBeVisible();
  await expect(page.getByTestId('reservation-show-applicant-name-input')).toHaveCount(0);
});

for (const view of ['date', 'room'] as const) {
  test(`reservation duplicate keeps the source schedule from ${view} view`, async ({ page, request, e2eData }) => {
    await loginByApi(request);
    await page.clock.install();
    const room = await e2eData.createTestRoom('reservation-duplicate-room');
    const tag = await e2eData.createTestTag('reservation-duplicate-series', { color: '#0f766e' });
    const recurrence = await e2eData.createTestRecurringReservation(room.id, 'reservation-duplicate-source', {
      tagId: tag.id,
    });
    const recurrenceResponse = await request.get(`/api/admin/recurrences/${recurrence.recurrenceId}`);
    expect(recurrenceResponse.ok(), await recurrenceResponse.text()).toBeTruthy();
    const recurrenceDetail = await recurrenceResponse.json() as { reservations: Array<{ id: string }> };
    const sourceReservationId = recurrenceDetail.reservations[0]?.id;
    expect(sourceReservationId, JSON.stringify(recurrenceDetail)).toBeTruthy();
    const sourceResponse = await request.get(`/api/admin/reservations/${sourceReservationId}`);
    expect(sourceResponse.ok(), await sourceResponse.text()).toBeTruthy();
    const source = await sourceResponse.json() as {
      room: { id: string; name: string };
      applicantName: string;
      applicantEmail: string;
      applicantPhone: string;
      purpose: string;
      status: string;
      startAt: string;
      endAt: string;
    };
    let duplicatedReservationId: string | undefined;
    const start = toServiceDateTimeLocal(source.startAt);
    const end = toServiceDateTimeLocal(source.endAt);
    const date = start.slice(0, 10);
    const monday = new Date(date + 'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const week = monday.toISOString().slice(0, 10);

    async function expectDuplicateQuickAddPrefill() {
      await expect(page.getByTestId('timetable-quick-add-panel')).toBeVisible();
      await expect(page.getByTestId('quick-add-room-select')).toHaveValue(source.room.id);
      await expect(page.getByTestId('quick-add-applicant-name-input')).toHaveValue(source.applicantName);
      await expect(page.getByTestId('quick-add-email-input')).toHaveValue(source.applicantEmail);
      await expect(page.getByTestId('quick-add-phone-input')).toHaveValue(source.applicantPhone);
      await expect(page.getByTestId('quick-add-purpose-input')).toHaveValue(source.purpose);
      await expect(page.getByTestId('quick-add-status-select')).toHaveValue(source.status);
      await expect(page.getByTestId('quick-add-start-input-date')).toHaveValue(date);
      await expect(page.getByTestId('quick-add-start-input')).toHaveValue(start.slice(11, 16));
      await expect(page.getByTestId('quick-add-end-input')).toHaveValue(end.slice(11, 16));
    }

    if (view === 'date') {
      // A direct detail link uses the ordinary date view.
      await page.goto(`/admin/reservations/${sourceReservationId}`);
      await page.getByTestId('reservation-duplicate-link').click();
      await expectDuplicateQuickAddPrefill();
      await expect(page.getByTestId('timetable-view-date')).toHaveAttribute('aria-selected', 'true');
    }
    const params = view === 'date' ? { date, roomId: room.id } : { weekStart: week, roomViewRoomId: room.id };
    await page.goto(`/admin/timetable?view=${view}&${new URLSearchParams(Object.entries(params))}`);
    const block = view === 'date' ? 'reservation-timetable-block' : 'reservation-room-timetable-block';
    await page.getByTestId(block).filter({ hasText: source.purpose }).first().click();
    await page.getByTestId('reservation-duplicate-link').click();
    await expectDuplicateQuickAddPrefill();
    // Reload clears the query cache so the displayed range must be fetched again.
    const query = page.waitForRequest(req => {
      const url = new URL(req.url());
      return url.pathname === '/api/admin/timetable/reservations' && url.searchParams.get('view') === view;
    });
    await page.reload();
    const range = new URL((await query).url()).searchParams;
    expect(range.get('date')).toBe(view === 'date' ? date : week);
    if (view === 'room') {
      expect(range.get('roomId')).toBe(room.id);
      await expect(page.getByTestId('timetable-room-select')).toHaveValue(room.id);
    }
    await expect(page.getByTestId(view === 'date' ? 'timetable-date-input' : 'timetable-week-input')).toHaveValue(view === 'date' ? date : week);
    await expect(page.getByTestId(`timetable-view-${view}`)).toHaveAttribute('aria-selected', 'true');
    await expectDuplicateQuickAddPrefill();

    async function submitDuplicate() {
      const responsePromise = page.waitForResponse((response) =>
        response.url().includes('/api/admin/reservations') &&
        response.request().method() === 'POST',
      );
      await page.getByTestId('quick-add-save-button').click();
      return responsePromise;
    }

    const conflict = await submitDuplicate();
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'TIME_SLOT_CONFLICT' });
    const targetRoomId = view === 'room' ? (await e2eData.createTestRoom('duplicate-target')).id : room.id;
    if (view === 'room') {
      await page.reload();
      await expectDuplicateQuickAddPrefill();
      await page.getByTestId('quick-add-room-select').selectOption(targetRoomId);
    } else {
      await page.getByTestId('quick-add-start-input').selectOption('15:00');
      await page.getByTestId('quick-add-end-input').selectOption('16:00');
    }
    await page.getByTestId('quick-add-memo-input').fill('testing-duplicate-create');
    const detailPath = `/api/admin/reservations/${sourceReservationId}`;
    await page.route('**' + detailPath, async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), purpose: 'testing-refetched-source' } });
    });
    await page.clock.fastForward(35_000);
    const refreshed = page.waitForResponse(res => new URL(res.url()).pathname === detailPath);
    await page.evaluate(() => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')); });
    await refreshed;
    await expect(page.getByTestId('quick-add-memo-input')).toHaveValue('testing-duplicate-create');
    const createResponse = await submitDuplicate();
    const createResponseBody = await createResponse.text();
    expect(createResponse.ok(), createResponseBody).toBeTruthy();

    const duplicated = JSON.parse(createResponseBody) as {
      id: string;
      recurrenceId: string | null;
      series: unknown | null;
      recurrenceException: boolean;
    };
    duplicatedReservationId = duplicated.id;
    e2eData.registerReservation(duplicatedReservationId);

    const saved = await (await request.get(`/api/admin/reservations/${duplicated.id}`)).json();
    expect(saved.room.id).toBe(targetRoomId);
    expect(toServiceDateTimeLocal(saved.startAt)).toBe(view === 'date' ? date + 'T15:00' : start);
    expect(toServiceDateTimeLocal(saved.endAt)).toBe(view === 'date' ? date + 'T16:00' : end);
    expect(duplicated.id).not.toBe(sourceReservationId);
    expect(duplicated.recurrenceId).toBeNull();
    expect(duplicated.series).toBeNull();
    expect(duplicated.recurrenceException).toBe(false);
    await expect(page.getByTestId('timetable-quick-add-panel')).toBeHidden();
    await expect(page.getByTestId(block).filter({ hasText: source.purpose }).first()).toBeVisible();

    await page.goto(`/admin/reservations/${duplicatedReservationId}`);
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${duplicatedReservationId}$`));
    await expect(page.getByTestId('reservation-purpose')).toHaveText(source.purpose);
    await expect(page.getByRole('heading', { name: '예약 상세', exact: true })).toBeVisible();

    await page.goto(`/admin/reservations?keyword=${encodeURIComponent(source.purpose)}`);
    await expect(page.getByTestId('reservations-table')).toContainText(source.purpose);
  });
}

test('reservation duplicate keeps historical times and an unavailable source room', async ({ page, e2eData }) => {
  const room = await e2eData.createTestRoom('duplicate-historical');
  const source = await e2eData.createTestReservation(room.id, 'duplicate-historical');
  await e2eData.setTestRoomEnabled(room.id, false);
  await page.route(`**/api/admin/reservations/${source.id}`, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(),
      startAt: '2020-12-31T16:05:00Z', endAt: '2020-12-31T16:35:00Z',
    } });
  });
  await page.goto(`/admin/timetable?view=room&duplicateReservationId=${source.id}`);
  await expect(page.getByTestId('quick-add-room-select')).toHaveValue(room.id);
  await expect(page.getByTestId('quick-add-room-select').locator('option:checked')).toHaveJSProperty('disabled', true);
  await expect(page.getByTestId('quick-add-start-input-date')).toHaveValue('2021-01-01');
  await expect(page.getByTestId('quick-add-start-input')).toHaveValue('01:05');
  await expect(page.getByTestId('quick-add-end-input')).toHaveValue('01:35');
  await expect(page.getByTestId('timetable-room-select')).toHaveValue(room.id);
  await expect(page.getByTestId('timetable-week-input')).toHaveValue('2020-12-28');
});

test('deleted reservation audit row is read-only and detail URL shows domain guidance', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('reservation-delete-room');
  const reservation = await e2eData.createTestReservation(room.id, 'reservation-delete-seed');

  try {
    await page.goto(`/admin/reservations/${reservation.id}`);
    await page.getByTestId('reservation-delete-button').click();
    await expect(page.getByTestId('reservation-delete-modal')).toBeVisible();
    await page.getByTestId('reservation-delete-modal').getByLabel('처리 메모').fill('testing-delete-reason');
    await page.getByTestId('reservation-delete-confirm-button').click();

    await expect(page).toHaveURL(new RegExp(`/admin/audit\\?reservationId=${reservation.id}&action=DELETED`));
    await expect(page.getByTestId('audit-reservation-id-input')).toHaveValue(reservation.id);
    await expect(page.getByTestId('audit-action-select')).toHaveValue('DELETED');
    const table = page.getByTestId('audit-table');
    await expect(table.locator('.audit-snapshot-room')).toHaveText(room.name);
    await expect(table).toContainText('testing-delete-reason');
    await expect(table.locator('.audit-snapshot-time')).not.toHaveText('-');
    await expect(table).not.toContainText(reservation.purpose || '');
    await expect(table.locator(`a[href="/admin/reservations/${reservation.id}"]`)).toHaveCount(0);

    await page.goto(`/admin/reservations/${reservation.id}`);
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${reservation.id}$`));
    await expect(page.getByRole('heading', { name: '삭제된 예약입니다' })).toBeVisible();
    await expect(page.getByText('이 예약은 이미 삭제되어 상세 정보를 볼 수 없습니다.')).toBeVisible();
    await expect(page.getByRole('link', { name: '감사 로그로 이동' }))
      .toHaveAttribute('href', `/admin/audit?reservationId=${reservation.id}`);

    await page.getByRole('link', { name: '예약 목록으로 돌아가기' }).click();
    await expect(page).toHaveURL(/\/admin\/reservations$/);
  } finally {
    await deleteRoomByApi(request, room.id);
  }
});

test('admin can request a reservation from the timetable and see it on detail and list pages', async ({ page, request, e2eData }) => {
  await loginByApi(request);
  const room = await e2eData.createTestRoom('reservation-create-room');
  const purpose = e2eData.name('reservation-create');
  const reservationTime = nextWeekdayReservationLocalInputs();
  let createdReservationId: string | undefined;

  try {
    await page.goto(`/admin/timetable?view=date&date=${reservationTime.date}&roomId=${room.id}`);
    await page.getByTestId('timetable-empty-slot').first().click();
    await expect(page.getByTestId('timetable-quick-add-panel')).toBeVisible();
    await expectTestIdsInDomOrder(page, [
      'quick-add-purpose-input',
      'quick-add-room-select',
      'quick-add-start-input-date',
      'quick-add-start-input',
      'quick-add-end-input',
      'quick-add-applicant-name-input',
      'quick-add-show-applicant-name-input',
      'quick-add-phone-input',
      'quick-add-email-input',
      'quick-add-status-select',
      'quick-add-memo-input',
    ]);
    await expectTestIdPairsOnSameRow(page, [
      ['quick-add-room-select', 'quick-add-start-input-date'],
      ['quick-add-start-input', 'quick-add-end-input'],
      ['quick-add-applicant-name-input', 'quick-add-phone-input'],
      ['quick-add-email-input', 'quick-add-status-select'],
    ]);
    await expectTestIdBelow(page, 'quick-add-applicant-name-input', 'quick-add-show-applicant-name-input');
    await expect(page.getByTestId('quick-add-show-applicant-name-input').locator('xpath=ancestor::fieldset')).toHaveCount(0);
    await expect(page.getByTestId('quick-add-status-select')).toBeEditable();
    await page.getByTestId('quick-add-room-select').selectOption(room.id);
    await page.getByTestId('quick-add-applicant-name-input').fill('testing-admin');
    await page.getByTestId('quick-add-email-input').fill(`testing-reservation-${Date.now()}@example.test`);
    await page.getByTestId('quick-add-phone-input').fill('010-1111-2222');
    await page.getByTestId('quick-add-show-applicant-name-input').check();
    await page.getByTestId('quick-add-purpose-input').fill(purpose);
    await page.getByTestId('quick-add-start-input-date').fill(reservationTime.date);
    await page.getByTestId('quick-add-start-input').selectOption(reservationTime.startAt.slice(11, 16));
    await page.getByTestId('quick-add-end-input').selectOption(reservationTime.endAt.slice(11, 16));
    await page.getByTestId('quick-add-memo-input').fill('testing-create-verification');

    await expect(page.getByTestId('quick-add-room-select')).toHaveValue(room.id);
    await expect(page.getByTestId('quick-add-purpose-input')).toHaveValue(purpose);
    await expect(page.getByTestId('quick-add-start-input')).toHaveValue(reservationTime.startAt.slice(11, 16));
    await expect(page.getByTestId('quick-add-end-input')).toHaveValue(reservationTime.endAt.slice(11, 16));

    const createResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/api/admin/reservations') &&
      response.request().method() === 'POST',
    );
    await page.getByTestId('quick-add-save-button').click();
    const createResponse = await createResponsePromise;
    const createResponseBody = await createResponse.text();
    const createPayload = JSON.parse(createResponse.request().postData() || '{}') as {
      showApplicantName?: boolean;
    };
    expect(createPayload.showApplicantName).toBe(true);
    expect(createResponse.ok(), createResponseBody).toBeTruthy();

    const created = JSON.parse(createResponseBody) as { id: string };
    createdReservationId = created.id;
    e2eData.registerReservation(createdReservationId);

    await expect(page.getByTestId('reservation-date-timetable')).toContainText(purpose);
    await page.getByText(purpose).click();
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${createdReservationId}$`));
    await expect(page.getByTestId('reservation-purpose')).toHaveText(purpose);
    await expect(page.getByRole('heading', { name: '예약 상세', exact: true })).toBeVisible();
    await expect(page.locator('.reservation-detail-main dt')).toHaveCount(6);
    await expect(page.locator('.reservation-detail-main .status-badge')).toBeVisible();
    await expect(page.getByTestId('reservation-detail-applicant-name')).toContainText('(공개)');
    await expect(page.getByTestId('reservation-detail-applicant-phone')).toContainText('(비공개)');
    await expect(page.getByTestId('reservation-detail-applicant-email')).toContainText('(비공개)');
    await expectTestIdsInDomOrder(page, [
      'reservation-detail-applicant-name',
      'reservation-detail-applicant-phone',
      'reservation-detail-applicant-email',
    ]);
    await expect(page.getByRole('heading', { name: '감사 이력' })).toBeVisible();
    await expect(page.locator('.timeline')).toContainText('testing-create-verification');

    await page.getByTestId('reservation-edit-link').click();
    await expect(page.getByTestId('reservation-show-applicant-name-input')).toBeChecked();
    await page.getByTestId('reservation-show-applicant-name-input').uncheck();
    const updateResponsePromise = page.waitForResponse((response) =>
      response.url().includes(`/api/admin/reservations/${createdReservationId}`) &&
      response.request().method() === 'PUT',
    );
    await page.getByTestId('reservation-save-button').click();
    const updateResponse = await updateResponsePromise;
    expect(updateResponse.ok(), await updateResponse.text()).toBeTruthy();
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${createdReservationId}$`));
    await expect(page.getByTestId('reservation-detail-applicant-name')).toContainText('(비공개)');
    await expect(page.locator('.timeline')).toContainText('신청자 이름 보이기');

    await page.goto(`/timetable?view=date&date=${reservationTime.date}&roomId=${room.id}`);
    const publicTimetableBlock = page.locator('.reservation-block').filter({ hasText: purpose });
    await expect(publicTimetableBlock).toBeVisible();
    await expect(publicTimetableBlock).not.toContainText('testing-admin');

    await page.goto(`/admin/reservations?keyword=${encodeURIComponent(purpose)}`);
    await expect(page.getByTestId('reservations-table')).toContainText(purpose);
    await expect(page.getByTestId('reservations-table')).toContainText(room.name);
  } finally {
    if (createdReservationId) {
      await cancelReservationByApi(request, createdReservationId, 'testing-cleanup');
    }
    await deleteRoomByApi(request, room.id);
  }
});
