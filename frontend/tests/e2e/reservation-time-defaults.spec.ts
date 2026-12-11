import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { publicRequestInputStorageKey } from '../../shared/utils/publicRequestInput';
import type { PublicReservationUpdatePayload } from '../../shared/api/types';

const fixedInstant = new Date('2026-07-13T15:45:00Z'); // 2026-07-14 00:45 Asia/Seoul
const expectedStart = '2026-07-14T09:00';
const expectedEnd = '2026-07-14T09:30';
const publicPastMessage = '이미 지난 시간에는 예약할 수 없습니다. 예약 시간을 다시 확인해 주세요.';
const room = {
  id: '00000000-0000-0000-0000-000000000101',
  name: 'testing-room-time-default',
  location: 'testing-building',
  capacity: 30,
  description: 'testing-room-time-default-description',
  enabled: true,
  deleted: false,
  createdAt: '2026-07-01T00:00:00+09:00',
  updatedAt: '2026-07-01T00:00:00+09:00',
  deletedAt: null,
};

for (const timezoneId of ['Asia/Seoul', 'UTC']) {
  test.describe(`toolbar reservation defaults in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test('admin and public panels use the same exact Seoul time and preserve manual edits', async ({ page }) => {
      await mockReservationApis(page, '2026-07-31', {
        completionMessage: '   ',
        specialApprovalStartTime: '09:00:00',
        specialApprovalEndTime: '18:00:00',
      });

      await page.goto('/admin/timetable');
      await expect(page.getByTestId('timetable-new-request-button')).toBeVisible();
      await page.clock.setFixedTime(fixedInstant);
      await page.getByTestId('timetable-new-request-button').click();
      await expect(page.getByTestId('timetable-quick-add-panel').locator('.side-panel-header .muted')).toHaveText(
        '관리자는 예약을 승인 상태로 저장할 수 있으며, 과거 시간대의 예약도 등록할 수 있습니다.',
      );
      const adminStart = page.getByTestId('quick-add-start-input');
      const adminEnd = page.getByTestId('quick-add-end-input');
      await expect(page.getByTestId('quick-add-start-input-date')).toHaveValue(expectedStart.slice(0, 10));
      await expect(adminStart).toHaveValue('09:00');
      await expect(adminEnd).toHaveValue('09:30');
      await expect(adminEnd.locator('option[value="09:30"]')).toHaveText('09:30 (총 30분)');
      await expect(page.getByText('관리자는 신청을 바로 승인 상태로 저장할 수 있습니다.')).toBeVisible();
      await expect(page.getByText('선택한 날짜의 공간 예약 현황을 시간순으로 보여줍니다.')).toBeVisible();
      const adminSummary = page.getByTestId('reservation-date-timetable').locator('.timetable-summary');
      await expect(adminSummary).toContainText('운영 시간 09:00–18:00');
      await expect(adminSummary).not.toContainText('활성 공간');
      await expect(adminSummary).not.toContainText(/예약 \d+건/);
      await expect(adminStart.locator('option[value="09:05"]')).toHaveCount(1);
      await expect(adminStart.locator('option[value="09:01"]')).toHaveCount(0);

      await page.getByTestId('quick-add-start-input-date').fill('2026-07-15');
      await adminStart.selectOption('10:00');
      await adminEnd.selectOption('10:30');
      await page.getByTestId('quick-add-room-select').selectOption(room.id);
      await expect(adminStart).toHaveValue('10:00');
      await expect(adminEnd).toHaveValue('10:30');
      await page.getByTestId('timetable-quick-add-close').click();

      await page.goto('/timetable');
      const publicSummary = page.getByTestId('reservation-date-timetable').locator('.timetable-summary');
      await expect(publicSummary).toContainText('운영 시간 09:00–18:00');
      await expect(publicSummary).not.toContainText('신청 가능 시간');
      await expect(publicSummary).not.toContainText('활성 공간');
      await expect(publicSummary).not.toContainText(/예약 \d+건/);
      await page.getByTestId('public-new-request-button').click();
      await expect(page.getByTestId('public-quick-request-panel').locator('.side-panel-header .muted')).toHaveText(
        '신청은 승인 대기 상태로 저장됩니다.',
      );
      const publicStart = page.getByTestId('public-request-start-input');
      const publicEnd = page.getByTestId('public-request-end-input');
      await expect(page.getByTestId('public-request-start-input-date')).toHaveValue(expectedStart.slice(0, 10));
      await expect(publicStart).toHaveValue('09:00');
      await expect(publicEnd).toHaveValue('09:30');
      await expect(publicEnd.locator('option[value="09:30"]')).toHaveText('09:30 (총 30분)');
      await expect(page.getByText('시간표의 빈 칸을 누르면 해당 날짜, 시간, 공간으로 예약 신청 화면이 열립니다.'))
        .toBeVisible();
      await expect(page.getByText('선택한 날짜의 공간 예약 현황을 시간순으로 보여줍니다.')).toHaveCount(0);
      await expect(page.locator('.public-notice')).toHaveCount(0);
      await expect(page.getByTestId('public-request-status-select')).toHaveCount(0);

      await page.getByTestId('public-request-start-input-date').fill('2026-07-15');
      await publicStart.selectOption('10:00');
      await publicEnd.selectOption('10:30');
      await page.getByTestId('public-request-room-select').selectOption(room.id);
      await expect(publicStart).toHaveValue('10:00');
      await expect(publicEnd).toHaveValue('10:30');
      await publicStart.selectOption('17:30');
      await expect(publicEnd).toHaveValue('');
      await publicStart.selectOption('10:00');
      await publicEnd.selectOption('10:30');

      await page.getByTestId('public-request-purpose-input').fill('testing-reservation-time-default');
      await page.getByTestId('public-request-applicant-name-input').fill('testing-user');
      await page.getByTestId('public-request-email-input').fill('testing-user@example.test');
      await page.getByTestId('public-request-phone-input').fill('010-1234-5678');
      await page.getByTestId('public-request-cancel-password-input').fill('testing-password');
      const responsePromise = page.waitForResponse((response) =>
        response.url().includes('/api/public/reservations') && response.request().method() === 'POST',
      );
      await page.getByTestId('public-request-submit-button').click();
      const createResponse = await responsePromise;
      const createRequest = createResponse.request();
      expect(createRequest.postDataJSON()).toMatchObject({
        startAt: '2026-07-15T10:00:00+09:00',
        endAt: '2026-07-15T10:30:00+09:00',
      });
      expect((await createResponse.json() as { status: string }).status).toBe('REQUESTED');
      await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
      const completionToast = page.getByTestId('public-reservation-success-toast');
      await expect(completionToast).toContainText(
        '예약 신청이 완료되었습니다. 관리자 승인 후 예약이 확정됩니다.',
      );
      await expect(page.getByRole('dialog', { name: '예약 신청 완료' })).toHaveCount(0);
    });
  });
}

for (const width of [1440, 390]) {
  test(`public saved request input survives consecutive requests while clearing only current form fields at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.clock.setFixedTime(fixedInstant);
    await mockReservationApis(page, '2026-07-31');
    const secondRoom = { ...room, id: '00000000-0000-0000-0000-000000000102', name: 'testing-room-reuse-next' };
    await page.route('**/api/public/rooms', (route) => route.fulfill({ json: [room, secondRoom] }));
    await page.goto('/timetable?view=date&date=2026-07-15');
    const panel = page.getByTestId('public-quick-request-panel');
    const clearButton = page.getByTestId('public-request-clear-input-button');
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(clearButton).toBeVisible();
    await expect(clearButton).toHaveText('입력 정보 비우기');
    await clearButton.click();
    await expect(clearButton).toBeVisible();
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    expect(await storedPublicRequestInput(page)).toBeNull();

    await fillPublicRequestPanel(page, 'reuse-first');
    await page.getByTestId('public-request-room-select').selectOption(room.id);
    expect(await storedPublicRequestInput(page)).toBeNull();
    let releaseFirstResponse!: () => void;
    const firstResponseGate = new Promise<void>((resolve) => { releaseFirstResponse = resolve; });
    await page.route('**/api/public/reservations', async (route) => {
      await firstResponseGate;
      await route.fulfill({ status: 201, json: { id: '00000000-0000-0000-0000-000000000201', status: 'REQUESTED', message: null } });
    }, { times: 1 });
    await page.getByTestId('public-request-submit-button').click();
    await expect(page.getByTestId('public-request-submit-button')).toBeDisabled();
    expect(await storedPublicRequestInput(page)).toBeNull();
    releaseFirstResponse();
    await expect(panel).toBeHidden();
    const firstInput = publicRequestInputForTest('reuse-first');
    expect(await storedPublicRequestInput(page)).toEqual(firstInput);

    await page.getByTestId('public-timetable-date-input').fill('2026-07-16');
    await page.getByRole('button', { name: `${secondRoom.name} 11:00-11:30 예약 신청`, exact: true }).click();
    await expectPublicRequestInput(page, firstInput);
    await expect(page.getByTestId('public-request-room-select')).toHaveValue(secondRoom.id);
    await expect(page.getByTestId('public-request-start-input-date')).toHaveValue('2026-07-16');
    await expect(page.getByTestId('public-request-start-input')).toHaveValue('11:00');
    await expect(page.getByTestId('public-request-end-input')).toHaveValue('11:30');
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');

    await expect(clearButton).toHaveAttribute('type', 'button');
    await page.evaluate(() => document.fonts.ready);
    const [headerBox, buttonBox, purposeBox, formBox] = await Promise.all([
      panel.locator('.side-panel-header').boundingBox(), clearButton.boundingBox(),
      page.getByTestId('public-request-purpose-input').boundingBox(), panel.locator('form').boundingBox(),
    ]);
    expect(buttonBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(purposeBox!.y);
    expect(Math.abs(buttonBox!.x + buttonBox!.width - formBox!.x - formBox!.width)).toBeLessThanOrEqual(1);
    expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await testInfo.attach(`public-form-clear-${width}`, {
      body: await page.screenshot(), contentType: 'image/png',
    });

    await fillPublicRequestPanel(page, 'reuse-unsent');
    // Refetch stale timetable data while a user is editing the already-open form.
    await refetchPublicTimetable(page, new Date(fixedInstant.getTime() + 35_000));
    await expectPublicRequestInput(page, publicRequestInputForTest('reuse-unsent'));
    expect(await storedPublicRequestInput(page)).toEqual(firstInput);
    await page.getByTestId('public-quick-request-close').click();
    expect(await storedPublicRequestInput(page)).toEqual(firstInput);
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, firstInput);
    await expect(page.getByTestId('public-request-room-select')).toHaveValue('');
    await expect(page.getByTestId('public-request-start-input-date')).toHaveValue('2026-07-14');
    await expect(page.getByTestId('public-request-start-input')).toHaveValue('09:00');
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');

    await fillPublicRequestPanel(page, 'reuse-failed');
    await page.getByTestId('public-request-room-select').selectOption(secondRoom.id);
    await page.route('**/api/public/reservations', (route) => route.fulfill({
      status: 409, json: { code: 'RESERVATION_CONFLICT', message: 'testing-request-rejected' },
    }), { times: 1 });
    await page.getByTestId('public-request-submit-button').click();
    await expect(panel.locator('.quick-add-submit-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('public-request-submit-button')).toBeEnabled();
    expect(await storedPublicRequestInput(page)).toEqual(firstInput);
    await expectPublicRequestInput(page, publicRequestInputForTest('reuse-failed'));

    await fillPublicRequestPanel(page, 'reuse-updated');
    await page.getByTestId('public-request-submit-button').click();
    await expect(panel).toBeHidden();
    const updatedInput = publicRequestInputForTest('reuse-updated');
    expect(await storedPublicRequestInput(page)).toEqual(updatedInput);
    await page.getByTestId('public-timetable-view-room').click();
    await page.getByTestId('public-timetable-room-select').selectOption(secondRoom.id);
    const timetableUrl = page.url();
    await page.reload();
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, updatedInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await page.getByTestId('public-quick-request-close').click();
    expect(page.url()).toBe(timetableUrl);

    await page.goto('/');
    await page.goBack();
    await expect(page).toHaveURL(timetableUrl);
    await expect(page.getByTestId('public-timetable-room-select')).toHaveValue(secondRoom.id);

    await page.goto('/admin/timetable');
    await page.getByTestId('timetable-new-request-button').click();
    for (const id of ['quick-add-purpose-input', 'quick-add-applicant-name-input', 'quick-add-email-input', 'quick-add-phone-input']) {
      await expect(page.getByTestId(id)).toHaveValue('');
    }
    await expect(clearButton).toHaveCount(0);
    await page.getByTestId('timetable-quick-add-close').click();
    await page.goto(timetableUrl);
    await expect(page).toHaveURL(timetableUrl);
    await expect(page.getByTestId('public-timetable-room-select')).toHaveValue(secondRoom.id);
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, updatedInput);
    await page.getByTestId('public-request-room-select').selectOption(secondRoom.id);
    await page.getByTestId('public-request-start-input-date').fill('2026-07-17');
    await page.getByTestId('public-request-start-input').selectOption('14:00');
    await page.getByTestId('public-request-end-input').selectOption('15:00');
    await page.getByTestId('public-request-cancel-password-input').fill('Keep1!');
    await page.evaluate(() => sessionStorage.setItem('testing-unrelated-state', 'keep'));
    const storedBeforeClear = await page.evaluate((key) => sessionStorage.getItem(key), publicRequestInputStorageKey);
    await clearButton.click();
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(clearButton).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), publicRequestInputStorageKey)).toBe(storedBeforeClear);
    expect(await page.evaluate(() => sessionStorage.getItem('testing-unrelated-state'))).toBe('keep');
    await expect(page.getByTestId('public-request-room-select')).toHaveValue(secondRoom.id);
    await expect(page.getByTestId('public-request-start-input-date')).toHaveValue('2026-07-17');
    await expect(page.getByTestId('public-request-start-input')).toHaveValue('14:00');
    await expect(page.getByTestId('public-request-end-input')).toHaveValue('15:00');
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await expect(panel).toBeVisible();
    await clearButton.click();
    await refetchPublicTimetable(page, new Date(fixedInstant.getTime() + 70_000));
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await expect(clearButton).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), publicRequestInputStorageKey)).toBe(storedBeforeClear);
    await page.getByTestId('public-quick-request-close').click();
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, updatedInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await page.reload();
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, updatedInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await expect(clearButton).toBeVisible();
    await clearButton.click();
    await fillPublicRequestPanel(page, 'reuse-after-clear');
    await page.getByTestId('public-request-room-select').selectOption(room.id);
    await page.getByTestId('public-request-submit-button').click();
    await expect(panel).toBeHidden();
    expect(await storedPublicRequestInput(page)).toEqual(publicRequestInputForTest('reuse-after-clear'));
  });
}

for (const storedValue of ['{broken', 'null', '[]', '42', '{"purpose":"testing-only"}', '{"purpose":17,"applicantName":[],"applicantEmail":false,"applicantPhone":null}']) {
  test(`public saved request input ignores invalid storage: ${storedValue}`, async ({ page }) => {
    await mockReservationApis(page, '2026-07-31');
    await page.clock.setFixedTime(fixedInstant);
    await page.goto('/timetable');
    await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: publicRequestInputStorageKey, value: storedValue });
    await page.getByTestId('public-new-request-button').click();
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(page.getByTestId('public-request-clear-input-button')).toBeVisible();
    await fillPublicRequestPanel(page, 'invalid-storage');
    await page.getByTestId('public-request-room-select').selectOption(room.id);
    await page.getByTestId('public-request-submit-button').click();
    await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
    expect(await storedPublicRequestInput(page)).toEqual(publicRequestInputForTest('invalid-storage'));
  });
}

for (const blockedOperation of ['access', 'getItem', 'setItem', 'removeItem']) {
  test(`public saved request input tolerates blocked storage ${blockedOperation}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await mockReservationApis(page, '2026-07-31');
    await page.clock.setFixedTime(fixedInstant);
    await page.goto('/timetable');
    await page.evaluate(({ key, value, operation }) => {
      sessionStorage.setItem(key, JSON.stringify(value));
      let blockedCalls = 0;
      Reflect.set(window, 'testingBlockedStorageCalls', () => blockedCalls);
      const blocked = () => {
        blockedCalls += 1;
        throw new DOMException('testing-storage-blocked', 'SecurityError');
      };
      if (operation === 'access') Object.defineProperty(window, 'sessionStorage', { configurable: true, get: blocked });
      else Object.defineProperty(Storage.prototype, operation, { configurable: true, value: blocked });
    }, { key: publicRequestInputStorageKey, value: publicRequestInputForTest('blocked'), operation: blockedOperation });
    await page.getByTestId('public-new-request-button').click();
    if (blockedOperation === 'access' || blockedOperation === 'getItem') {
      await expectPublicRequestInput(page, emptyPublicRequestInput);
    } else {
      await expectPublicRequestInput(page, publicRequestInputForTest('blocked'));
    }
    await fillPublicRequestPanel(page, 'blocked-storage-unsent');
    const blockedCallsBeforeClear = await page.evaluate(() => Reflect.get(window, 'testingBlockedStorageCalls')());
    await page.getByTestId('public-request-clear-input-button').click();
    await expectPublicRequestInput(page, emptyPublicRequestInput);
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
    await expect(page.getByTestId('public-request-clear-input-button')).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, 'testingBlockedStorageCalls')())).toBe(blockedCallsBeforeClear);
    await fillPublicRequestPanel(page, 'blocked-storage-success');
    await page.getByTestId('public-request-room-select').selectOption(room.id);
    await page.getByTestId('public-request-submit-button').click();
    await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
    await expect(page.getByTestId('public-reservation-success-toast')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}

test('public saved request input never restores extra form fields from storage', async ({ page }) => {
  await mockReservationApis(page, '2026-07-31');
  await page.clock.setFixedTime(fixedInstant);
  await page.goto('/timetable');
  const saved = publicRequestInputForTest('extra-fields');
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, JSON.stringify(value)), {
    key: publicRequestInputStorageKey,
    value: { ...saved, roomId: room.id, startAt: '2026-07-31T16:00', endAt: '2026-07-31T17:00', cancelPassword: 'NeverRestore1!', status: 'CONFIRMED', memo: 'testing-memo' },
  });
  await page.getByTestId('public-new-request-button').click();
  await expectPublicRequestInput(page, saved);
  await expect(page.getByTestId('public-request-room-select')).toHaveValue('');
  await expect(page.getByTestId('public-request-start-input-date')).toHaveValue('2026-07-14');
  await expect(page.getByTestId('public-request-start-input')).toHaveValue('09:00');
  await expect(page.getByTestId('public-request-end-input')).toHaveValue('09:30');
  await expect(page.getByTestId('public-request-cancel-password-input')).toHaveValue('');
});

test('public completion toast stays within mobile viewport and restarts its timeout', async ({ page }) => {
  const completionMessage = `testing-toast-first-line\n${'testing-toast-unbroken-'.repeat(12)}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockReservationApis(page, '2026-07-31', { completionMessage: `  ${completionMessage}  ` });
  await page.goto('/timetable');
  await page.clock.setFixedTime(fixedInstant);

  async function submitRequest(purpose: string) {
    await page.getByTestId('public-new-request-button').click();
    await page.getByTestId('public-request-start-input-date').fill('2026-07-15');
    await page.getByTestId('public-request-start-input').selectOption('10:00');
    await page.getByTestId('public-request-end-input').selectOption('10:30');
    await page.getByTestId('public-request-room-select').selectOption(room.id);
    await page.getByTestId('public-request-purpose-input').fill(purpose);
    await page.getByTestId('public-request-applicant-name-input').fill('testing-toast-user');
    await page.getByTestId('public-request-email-input').fill('testing-toast-user@example.test');
    await page.getByTestId('public-request-phone-input').fill('010-1234-5678');
    await page.getByTestId('public-request-cancel-password-input').fill('testing-password');
    const responsePromise = page.waitForResponse((response) =>
      response.url().includes('/api/public/reservations') && response.request().method() === 'POST',
    );
    await page.getByTestId('public-request-submit-button').click();
    const response = await responsePromise;
    expect((await response.json() as { status: string }).status).toBe('REQUESTED');
    await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
  }

  await submitRequest('testing-toast-first');
  const toast = page.getByTestId('public-reservation-success-toast');
  await expect(toast).toBeVisible();
  await expect(toast).toHaveCSS('animation-name', 'public-reservation-toast-lifecycle-reduced');
  await expect(toast).toHaveCSS('white-space', 'pre-wrap');
  await expect(toast).toHaveCSS('overflow-wrap', 'anywhere');
  expect(await toast.locator('span').textContent()).toBe(completionMessage);
  const toastBox = await toast.boundingBox();
  expect(toastBox).not.toBeNull();
  expect(toastBox!.x).toBeGreaterThanOrEqual(0);
  expect(toastBox!.x + toastBox!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.waitForTimeout(3_000);
  await submitRequest('testing-toast-second');
  await page.waitForTimeout(3_500);
  await expect(toast).toBeVisible();
  await expect(toast).toBeHidden({ timeout: 3_500 });
});

test('public disabled message preserves line breaks within the mobile viewport', async ({ page }) => {
  const disabledMessage = `testing-disabled-first-line\n${'testing-disabled-unbroken-'.repeat(12)}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await mockReservationApis(page, '2026-07-31', {
    reservationEnabled: false,
    reservationDisabledMessage: disabledMessage,
  });

  await page.goto('/timetable');
  const message = page.locator('.public-reservation-disabled-message');
  expect(await message.textContent()).toBe(disabledMessage);
  await expect(message).toHaveCSS('white-space', 'pre-wrap');
  await expect(message).toHaveCSS('overflow-wrap', 'anywhere');
  const messageBox = await message.boundingBox();
  expect(messageBox).not.toBeNull();
  expect(messageBox!.x).toBeGreaterThanOrEqual(0);
  expect(messageBox!.x + messageBox!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('public and admin timetable summaries use stable mobile rows without changing desktop layout', async ({ page }) => {
  await mockReservationApis(page, '2026-07-31', {
    specialApprovalStartTime: '09:00',
    specialApprovalEndTime: '18:00',
  });
  const cases = [
    { url: '/timetable?view=date&date=2026-07-13', testId: 'reservation-date-timetable' },
    { url: `/timetable?view=room&roomViewRoomId=${room.id}&weekStart=2026-07-13`, testId: 'reservation-room-timetable' },
    { url: '/admin/timetable?view=date&date=2026-07-13', testId: 'reservation-date-timetable' },
    { url: `/admin/timetable?view=room&roomViewRoomId=${room.id}&weekStart=2026-07-13`, testId: 'reservation-room-timetable' },
  ];

  await page.setViewportSize({ width: 390, height: 844 });
  for (const scenario of cases) {
    await page.goto(scenario.url);
    const summary = page.getByTestId(scenario.testId).locator('.timetable-summary');
    const details = summary.locator('.timetable-summary-details');
    const legend = details.locator('.timetable-availability-legend');
    const legendItems = legend.locator(':scope > span');
    const separator = details.locator('.timetable-summary-separator');
    const hours = details.locator(':scope > span').last();

    await expect(details).toHaveCSS('flex-direction', 'column');
    await expect(details).toHaveCSS('justify-content', 'flex-start');
    await expect(legend).toHaveCSS('flex-wrap', 'wrap');
    await expect(separator).toBeHidden();
    expect(await legendItems.evaluateAll((elements) =>
      elements.every((element) => getComputedStyle(element).whiteSpace === 'nowrap'))).toBe(true);

    const [detailsBox, legendBox, hoursBox, itemBoxes] = await Promise.all([
      details.boundingBox(),
      legend.boundingBox(),
      hours.boundingBox(),
      legendItems.evaluateAll((elements) => elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y };
      })),
    ]);
    expect(detailsBox).not.toBeNull();
    expect(legendBox).not.toBeNull();
    expect(hoursBox).not.toBeNull();
    expect(Math.abs(legendBox!.x - detailsBox!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(hoursBox!.x - detailsBox!.x)).toBeLessThanOrEqual(1);
    expect(hoursBox!.y).toBeGreaterThanOrEqual(legendBox!.y + legendBox!.height - 1);
    expect(Math.max(...itemBoxes.map((box) => box.y)) - Math.min(...itemBoxes.map((box) => box.y)))
      .toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  for (const scenario of cases) {
    await page.goto(scenario.url);
    const summary = page.getByTestId(scenario.testId).locator('.timetable-summary');
    const details = summary.locator('.timetable-summary-details');
    const legend = details.locator('.timetable-availability-legend');
    const separator = details.locator('.timetable-summary-separator');
    const hours = details.locator(':scope > span').last();

    await expect(summary).toHaveCSS('flex-direction', 'row');
    await expect(details).toHaveCSS('flex-direction', 'row');
    await expect(details).toHaveCSS('justify-content', 'flex-end');
    await expect(separator).toBeVisible();
    await expect(separator).toHaveText('|');
    const [summaryBox, detailsBox, legendBox, hoursBox] = await Promise.all([
      summary.boundingBox(), details.boundingBox(), legend.boundingBox(), hours.boundingBox(),
    ]);
    expect(summaryBox).not.toBeNull();
    expect(detailsBox).not.toBeNull();
    expect(legendBox).not.toBeNull();
    expect(hoursBox).not.toBeNull();
    expect(Math.abs(detailsBox!.x + detailsBox!.width - (summaryBox!.x + summaryBox!.width)))
      .toBeLessThanOrEqual(1);
    expect(Math.abs(
      legendBox!.y + legendBox!.height / 2 - (hoursBox!.y + hoursBox!.height / 2),
    )).toBeLessThanOrEqual(1);
  }
});

test('date and room timetables keep the 64px time column labels contained', async ({ page }) => {
  await mockReservationApis(page, '2026-07-31');
  const cases = [
    { url: '/timetable?view=date&date=2026-07-13', testId: 'reservation-date-timetable' },
    { url: `/timetable?view=room&roomViewRoomId=${room.id}&weekStart=2026-07-13`, testId: 'reservation-room-timetable' },
  ];

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const scenario of cases) {
      await page.goto(scenario.url);
      const timetable = page.getByTestId(scenario.testId);
      const grid = timetable.locator('.timetable-grid');
      const corner = grid.locator('.timetable-corner');
      const timeColumn = grid.locator('.timetable-time-column');
      const firstContentHeader = grid.locator('.timetable-room-header, .timetable-day-header').first();
      const labels = timeColumn.locator('.timetable-time-label');

      await expect(corner).toHaveCSS('width', '64px');
      await expect(labels.first()).toHaveCSS('right', '8px');
      const [columnBox, headerBox, labelMetrics] = await Promise.all([
        timeColumn.boundingBox(),
        firstContentHeader.boundingBox(),
        labels.evaluateAll((elements) => elements.map((element) => {
          const box = element.getBoundingClientRect();
          return {
            left: box.left,
            right: box.right,
            textFits: element.scrollWidth <= element.clientWidth + 1,
          };
        })),
      ]);
      if (!columnBox || !headerBox) throw new Error('Could not measure timetable time column.');
      expect(columnBox.width).toBe(64);
      expect(Math.abs(columnBox.x + columnBox.width - headerBox.x)).toBeLessThanOrEqual(1);
      expect(labelMetrics.every((label) => (
        label.left >= columnBox.x - 1
        && label.right <= columnBox.x + columnBox.width + 1
        && label.right <= headerBox.x + 1
        && label.textFits
      ))).toBe(true);
      if (viewport.width === 390) {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    }
  }
});

test('public blocks unavailable future suggestions while admin allows manual past input', async ({ page }) => {
  await mockReservationApis(page, '2026-07-13');

  await page.goto('/admin/timetable');
  await expect(page.getByTestId('timetable-new-request-button')).toBeVisible();
  await page.clock.setFixedTime(fixedInstant);
  await page.getByTestId('timetable-new-request-button').click();
  await expect(page.getByTestId('reservation-time-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('timetable-quick-add-panel').locator('.side-panel-header .muted')).toHaveText(
    '관리자는 예약을 승인 상태로 저장할 수 있으며, 과거 시간대의 예약도 등록할 수 있습니다.',
  );
  await expect(page.getByTestId('quick-add-start-input')).toHaveValue('');
  await expect(page.getByTestId('quick-add-end-input')).toHaveValue('');
  await expect(page.getByTestId('quick-add-save-button')).toBeEnabled();
  await page.getByTestId('timetable-quick-add-close').click();

  await page.goto('/timetable');
  await page.getByTestId('public-new-request-button').click();
  await expect(page.getByTestId('public-quick-request-panel').locator('.side-panel-header .muted')).toHaveText(
    '신청은 승인 대기 상태로 저장됩니다.',
  );
  await expect(page.getByTestId('reservation-time-unavailable')).toContainText(
    '설정된 예약 가능 기간에 예약 가능한 미래 운영 시간이 없습니다. 운영 설정을 확인해 주세요.',
  );
  await expect(page.getByTestId('reservation-time-unavailable')).not.toContainText('학기');
  await expect(page.getByTestId('public-request-start-input')).toHaveValue('');
  await expect(page.getByTestId('public-request-end-input')).toHaveValue('');
  await expect(page.getByTestId('public-request-submit-button')).toBeDisabled();
});

for (const policy of [
  { minReservationMinutes: 30, expectedEnd: '09:30' },
  { minReservationMinutes: 45, expectedEnd: '09:45' },
  { minReservationMinutes: 60, expectedEnd: '10:00' },
  { minReservationMinutes: 120, expectedEnd: '11:00' },
]) {
  test(`minimum ${policy.minReservationMinutes} uses its duration with a one-cell hover in both timetable views`, async ({ page }) => {
    await mockReservationApis(page, '2026-07-31', policy);
    const date = '2026-07-13';

    await page.goto(`/admin/timetable?view=date&date=${date}`);
    const dateCandidate = page.getByRole('button', {
      name: `${room.name} 09:00-${policy.expectedEnd} 예약 신청`,
    });
    await dateCandidate.hover();
    expect(await dateCandidate.evaluate((element) => getComputedStyle(element, '::before').height))
      .toBe('48px');
    await dateCandidate.click();
    await expect(page.getByTestId('quick-add-start-input-date')).toHaveValue(date);
    await expect(page.getByTestId('quick-add-start-input')).toHaveValue('09:00');
    await expect(page.getByTestId('quick-add-end-input')).toHaveValue(policy.expectedEnd);
    await page.getByTestId('timetable-quick-add-close').click();

    await page.getByTestId('timetable-view-room').click();
    const roomCandidate = page.getByRole('button', {
      name: `${room.name} 월 09:00-${policy.expectedEnd} 예약 신청`,
    });
    await roomCandidate.hover();
    expect(await roomCandidate.evaluate((element) => getComputedStyle(element, '::before').height))
      .toBe('48px');
    await roomCandidate.click();
    await expect(page.getByTestId('quick-add-start-input')).toHaveValue('09:00');
    await expect(page.getByTestId('quick-add-end-input')).toHaveValue(policy.expectedEnd);
  });
}

test('public and admin can open a past slot while public submission shows the policy error', async ({ page }) => {
  await mockReservationApis(page, '2026-07-31');
  let publicCreateRequests = 0;
  await page.route('**/api/public/reservations', (route) => {
    publicCreateRequests += 1;
    return route.fulfill({
    status: 422,
    json: {
      code: 'PAST_RESERVATION_TIME',
      message: publicPastMessage,
      timestamp: '2026-07-13T01:15:00Z',
      path: '/api/public/reservations',
      fieldErrors: [],
    },
    });
  });
  await page.clock.setFixedTime(new Date('2026-07-13T01:15:00Z')); // 10:15 Asia/Seoul

  await page.goto('/timetable?view=date&date=2026-07-13');
  const publicPastSlot = page.getByRole('button', { name: new RegExp(`${room.name} 09:00-09:30`) });
  await expect(publicPastSlot).toBeEnabled();
  await publicPastSlot.hover();
  expect(await publicPastSlot.evaluate((element) => getComputedStyle(element, '::before').height)).toBe('48px');
  await publicPastSlot.click();
  await expect(page.getByTestId('public-quick-request-panel').locator('.side-panel-header .muted')).toHaveText(
    '신청은 승인 대기 상태로 저장됩니다.',
  );
  await expect(page.getByTestId('public-request-start-input-date')).toHaveValue('2026-07-13');
  await expect(page.getByTestId('public-request-start-input')).toHaveValue('09:00');
  await expect(page.getByTestId('public-request-end-input')).toHaveValue('09:30');
  await expect(page.getByRole('button', { name: `${room.name} 10:30-11:00 예약 신청` })).toBeEnabled();

  await page.getByTestId('public-request-purpose-input').fill('testing-reservation-public-past');
  await page.getByTestId('public-request-applicant-name-input').fill('testing-user');
  await page.getByTestId('public-request-email-input').fill('testing-user@example.test');
  await page.getByTestId('public-request-phone-input').fill('010-1234-5678');
  await page.getByTestId('public-request-cancel-password-input').fill('testing-password');
  await page.getByTestId('public-request-submit-button').click();
  await expect(page.getByTestId('public-quick-request-panel')).toContainText(publicPastMessage);
  await page.evaluate(() => {
    document.body.style.zoom = '2';
  });
  const submitError = page.getByTestId('public-quick-request-panel').locator('.quick-add-submit-error');
  expect(await submitError.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
  await page.evaluate(() => {
    document.body.style.zoom = '';
  });
  expect(publicCreateRequests).toBe(0);

  await page.goto('/admin/timetable?view=date&date=2026-07-13');
  let adminCreateRequests = 0;
  await page.route('**/api/admin/reservations', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    adminCreateRequests += 1;
    return route.fulfill({
      status: 201,
      json: { id: '00000000-0000-0000-0000-000000000301' },
    });
  });
  const adminPastSlot = page.getByRole('button', { name: `${room.name} 09:00-09:30 예약 신청` });
  await expect(adminPastSlot).toBeEnabled();
  await adminPastSlot.click();
  await expect(page.getByTestId('quick-add-start-input-date')).toHaveValue('2026-07-13');
  await expect(page.getByTestId('quick-add-start-input')).toHaveValue('09:00');
  await expect(page.getByTestId('timetable-quick-add-panel').locator('.side-panel-header .muted')).toHaveText(
    '관리자는 예약을 승인 상태로 저장할 수 있으며, 과거 시간대의 예약도 등록할 수 있습니다.',
  );
  await page.getByTestId('quick-add-applicant-name-input').fill('testing-admin');
  await page.getByTestId('quick-add-email-input').fill('testing-admin@example.test');
  await page.getByTestId('quick-add-phone-input').fill('010-5555-5555');
  await page.getByTestId('quick-add-purpose-input').fill('testing-reservation-admin-past');
  await page.getByTestId('quick-add-save-button').click();
  await expect(page.getByTestId('timetable-quick-add-panel')).toBeHidden();
  expect(adminCreateRequests).toBe(1);
});

test('empty slot hover fills the 30-minute grid cell when minimum duration is shorter', async ({ page }) => {
  await mockReservationApis(page, '2026-07-31', { minReservationMinutes: 10 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/timetable?view=date&date=2026-07-13');

  const slot = page.getByRole('button', { name: new RegExp(`${room.name} 09:00-09:10`) });
  await slot.hover();

  const sizes = await slot.evaluate((element) => ({
    slotHeight: element.getBoundingClientRect().height,
    hoverHeight: Number.parseFloat(getComputedStyle(element, '::before').height),
  }));
  expect(sizes.hoverHeight).toBe(sizes.slotHeight);
  expect(sizes.slotHeight).toBe(48);
});

test('public hides special approval while admin distinguishes it and both mark closed time without an x', async ({ page }) => {
  const publicNoticeMessage = `testing-public-notice-first-line\n${'testing-public-notice-unbroken-'.repeat(12)}`;
  await mockReservationApis(page, '2026-07-31', {
    specialApprovalStartTime: '10:00',
    specialApprovalEndTime: '17:00',
    specialApprovalDaysOfWeek: ['TUESDAY', 'WEDNESDAY', 'THURSDAY'],
    publicNotice: `  ${publicNoticeMessage}  `,
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/timetable?view=date&date=2026-07-13');
  const publicNotice = page.locator('.public-notice');
  const publicNoticeText = publicNotice.locator('.public-notice-message');
  expect(await publicNoticeText.textContent()).toBe(publicNoticeMessage);
  await expect(publicNoticeText).toHaveCSS('white-space', 'pre-wrap');
  await expect(publicNoticeText).toHaveCSS('overflow-wrap', 'anywhere');
  await expect(publicNotice).not.toContainText('신청 가능 시간');
  await expect(publicNotice).not.toContainText('승인 대기');
  const publicNoticeBox = await publicNotice.boundingBox();
  expect(publicNoticeBox).not.toBeNull();
  expect(publicNoticeBox!.x).toBeGreaterThanOrEqual(0);
  expect(publicNoticeBox!.x + publicNoticeBox!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const publicDateSummary = page.getByTestId('reservation-date-timetable').locator('.timetable-summary');
  await expect(publicDateSummary).toContainText('운영 시간 09:00–18:00');
  await expect(publicDateSummary).not.toContainText('특별 허가');
  await expect(publicDateSummary).not.toContainText('활성 공간');
  await expect(publicDateSummary).not.toContainText(/예약 \d+건/);
  await expect(page.getByText('선택한 날짜의 공간 예약 현황을 시간순으로 보여줍니다.')).toHaveCount(0);
  await expect(page.getByText('운영하지 않음', { exact: true })).toBeVisible();
  await expect(page.getByText('특별 허가 필요', { exact: true })).toHaveCount(0);
  const publicExceptionSlot = page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` });
  await expect(publicExceptionSlot).toBeEnabled();
  await expect(publicExceptionSlot).toHaveClass(/availability-available/);
  await publicExceptionSlot.click();
  await expect(page.getByTestId('public-quick-request-panel')).toBeVisible();
  await page.getByTestId('public-quick-request-close').click();
  await expect(page.locator('.availability-special-approval')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`/timetable?view=room&roomViewRoomId=${room.id}&weekStart=2026-07-13`);
  const publicRoomSummary = page.getByTestId('reservation-room-timetable').locator('.timetable-summary');
  await expect(publicRoomSummary).toContainText('운영 시간 09:00–18:00');
  await expect(publicRoomSummary).not.toContainText('특별 허가');
  await expect(publicRoomSummary).not.toContainText(/예약 \d+건/);
  await expect(page.getByText('선택한 공간의 예약 현황을 날짜와 시간 기준으로 보여줍니다.')).toHaveCount(0);
  const weeklyAvailableColumn = page.locator('.timetable-room-column.availability-available').nth(1);
  const weeklyExceptionSlot = weeklyAvailableColumn.getByRole('button', {
    name: /10:00-10:30 예약 신청/,
  }).first();
  await expect(weeklyExceptionSlot).toBeEnabled();
  await weeklyExceptionSlot.click();
  await expect(page.getByTestId('public-quick-request-panel')).toBeVisible();
  await page.getByTestId('public-quick-request-close').click();
  const operatingUnavailableHeader = page.locator('.timetable-day-header.availability-operating-unavailable').first();
  const weeklyOperatingUnavailableColumn = page.locator('.timetable-room-column.availability-operating-unavailable').first();
  await expect(operatingUnavailableHeader).toHaveCSS('background-color', 'rgb(247, 231, 229)');
  await expect(weeklyOperatingUnavailableColumn).toHaveCSS('background-color', 'rgb(247, 231, 229)');
  const weeklyOperatingSlots = weeklyOperatingUnavailableColumn.locator(
    '.timetable-unavailable-slot.availability-operating-unavailable',
  );
  expect(await weeklyOperatingSlots.count()).toBeGreaterThan(0);
  expect(await weeklyOperatingSlots.evaluateAll((elements) => elements.every(
    (element) => getComputedStyle(element, '::after').content === 'none',
  ))).toBe(true);

  await page.goto('/timetable?view=date&date=2026-07-14');
  await expect(page.getByRole('button', { name: `${room.name} 09:30-10:00 예약 신청` })).toBeEnabled();
  await expect(page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` })).toBeEnabled();
  await expect(page.getByRole('button', { name: `${room.name} 16:30-17:00 예약 신청` })).toBeEnabled();
  await expect(page.getByRole('button', { name: `${room.name} 17:00-17:30 예약 신청` })).toBeEnabled();

  await page.goto('/timetable?view=date&date=2026-07-12');
  await expect(page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` })).toHaveCount(0);
  const publicOperatingColumn = page.locator('.timetable-room-column.availability-operating-unavailable');
  await expect(publicOperatingColumn).toHaveCSS('background-color', 'rgb(247, 231, 229)');
  const publicOperatingSlots = publicOperatingColumn.locator(
    '.timetable-unavailable-slot.availability-operating-unavailable',
  );
  expect(await publicOperatingSlots.count()).toBeGreaterThan(0);
  expect(await publicOperatingSlots.evaluateAll((elements) => elements.every(
    (element) => getComputedStyle(element, '::after').content === 'none',
  ))).toBe(true);

  await page.goto('/admin/timetable?view=date&date=2026-07-13');
  await expect(page.getByText('선택한 날짜의 공간 예약 현황을 시간순으로 보여줍니다.')).toBeVisible();
  const adminDateSummary = page.getByTestId('reservation-date-timetable').locator('.timetable-summary');
  await expect(adminDateSummary).toContainText('운영 시간 09:00–18:00');
  await expect(adminDateSummary).toContainText('특별 허가 필요');
  await expect(adminDateSummary).not.toContainText('활성 공간');
  await expect(adminDateSummary).not.toContainText(/예약 \d+건/);
  const adminSpecialApproval = page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` });
  await expect(adminSpecialApproval).toBeEnabled();
  await expect(adminSpecialApproval).toHaveClass(/availability-special-approval/);
  await expect(adminSpecialApproval).toHaveCSS('background-color', 'rgb(255, 249, 234)');

  await page.goto(`/admin/timetable?view=room&roomViewRoomId=${room.id}&weekStart=2026-07-13`);
  const adminSpecialDayHeader = page.locator('.timetable-day-header.availability-special-approval').first();
  const adminSpecialDayColumn = page.locator('.timetable-room-column.availability-special-approval').first();
  await expect(adminSpecialDayHeader).toHaveCSS('background-color', 'rgb(255, 249, 234)');
  await expect(adminSpecialDayColumn).toHaveCSS('background-color', 'rgb(255, 249, 234)');
  await expect(adminSpecialDayColumn.getByRole('button', { name: /09:00-09:30 예약 신청/ })).toBeEnabled();

  await page.goto('/admin/timetable?view=date&date=2026-07-12');
  await expect(page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` })).toHaveCount(0);
  const adminOperatingColumn = page.locator('.timetable-room-column.availability-operating-unavailable');
  await expect(adminOperatingColumn).toHaveCount(1);
  await expect(adminOperatingColumn).toHaveCSS('background-color', 'rgb(247, 231, 229)');
  expect(await adminOperatingColumn.locator('.timetable-unavailable-slot.availability-operating-unavailable')
    .evaluateAll((elements) => elements.every(
      (element) => getComputedStyle(element, '::after').content === 'none',
    ))).toBe(true);
});

test('public special approval submission creates immediately without an extra confirmation', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-13T00:00:00Z')); // 09:00 Asia/Seoul
  await mockReservationApis(page, '2026-07-31', {
    specialApprovalStartTime: '10:00',
    specialApprovalEndTime: '17:00',
    specialApprovalDaysOfWeek: ['TUESDAY', 'WEDNESDAY', 'THURSDAY'],
  });
  let createRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/public/reservations' && request.method() === 'POST') {
      createRequests += 1;
    }
  });

  await page.goto('/timetable?view=date&date=2026-07-13');
  await page.getByRole('button', { name: `${room.name} 10:00-10:30 예약 신청` }).click();
  await fillPublicRequestPanel(page, 'exception');
  const responsePromise = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/api/public/reservations'
    && response.request().method() === 'POST'
  ));
  await page.getByTestId('public-request-submit-button').click();
  const response = await responsePromise;
  expect((await response.json() as { status: string }).status).toBe('REQUESTED');
  expect(createRequests).toBe(1);
  await expect(page.getByTestId('public-reservation-exception-dialog')).toHaveCount(0);
  await expect(page.getByTestId('public-quick-request-panel')).toHaveCount(0);

  await page.goto('/timetable?view=date&date=2026-07-14');
  await page.getByRole('button', { name: `${room.name} 09:30-10:00 예약 신청` }).click();
  await fillPublicRequestPanel(page, 'special-weekday');
  await page.getByTestId('public-request-submit-button').click();
  await expect.poll(() => createRequests).toBe(2);
  await expect(page.getByTestId('public-reservation-exception-dialog')).toHaveCount(0);
  await expect(page.getByTestId('public-quick-request-panel')).toHaveCount(0);
});

test('public general reservation submission does not show an extra confirmation', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-13T00:00:00Z')); // 09:00 Asia/Seoul
  await mockReservationApis(page, '2026-07-31', {
    specialApprovalStartTime: '10:00',
    specialApprovalEndTime: '17:00',
    specialApprovalDaysOfWeek: ['TUESDAY', 'WEDNESDAY', 'THURSDAY'],
  });

  await page.goto('/timetable?view=date&date=2026-07-13');
  await page.getByRole('button', { name: `${room.name} 09:30-10:00 예약 신청` }).click();
  await fillPublicRequestPanel(page, 'general');
  const responsePromise = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/api/public/reservations'
    && response.request().method() === 'POST'
  ));
  await page.getByTestId('public-request-submit-button').click();
  await responsePromise;
  await expect(page.getByTestId('public-reservation-exception-dialog')).toHaveCount(0);
});

for (const view of ['date', 'room'] as const) {
  for (const finish of ['cancel', 'unchanged', 'save'] as const) {
    test(`public edit navigation returns once from ${view} view after ${finish}`, async ({ page }, testInfo) => {
      const width = view === 'date' ? 1440 : 390;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const flow = await mockPublicEditNavigation(page);
      const timetablePath = `/timetable?view=${view}&date=2026-07-13&weekStart=2026-07-13&roomViewRoomId=${room.id}`;
      await page.goto('/');
      await page.goto(timetablePath);
      await page.getByText(flow.current().purpose, { exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
      const detailIndex = await page.evaluate(() => history.state.idx);
      await openPublicEditFromDetail(page);
      await expect.poll(() => page.evaluate(() => history.state.usr)).toEqual({
        timetableReturn: { url: timetablePath, index: detailIndex - 1 },
      });
      expect(await page.evaluate(() => history.state.idx)).toBe(detailIndex);

      if (finish === 'save') await page.getByTestId('public-edit-purpose-input').fill('testing-reservation-navigation-updated');
      if (finish === 'cancel') await page.getByRole('button', { name: '취소', exact: true }).click();
      else await page.getByTestId('public-edit-save-button').click();
      await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
      expect(await page.evaluate(() => history.state.idx)).toBe(detailIndex);
      expect(flow.updates()).toBe(finish === 'save' ? 1 : 0);
      const toast = page.getByTestId('public-edit-success-toast');
      if (finish === 'save') {
        await expect(page.locator('.reservation-detail-main')).toContainText('testing-reservation-navigation-updated');
        await expect(page.locator('.status-badge')).toHaveText('승인 대기');
        await expect(toast).toHaveText('수정 완료. 승인 대기 상태를 유지합니다.');
        await expect(toast).toHaveAttribute('role', 'status');
        await expect(toast).toHaveAttribute('aria-live', 'polite');
        await expect(toast).toHaveAttribute('aria-atomic', 'true');
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.getByTestId('public-detail-timetable-link')).toBeInViewport();
        await expect(toast).toHaveCSS('opacity', '1');
        const toastBox = await toast.boundingBox();
        expect(toastBox!.x).toBeGreaterThanOrEqual(0);
        expect(toastBox!.x + toastBox!.width).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await testInfo.attach(`public-edit-complete-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        await expect(toast).toBeHidden({ timeout: 8_000 });
        await page.reload();
        await expect(page.getByTestId('public-detail-timetable-link')).toBeVisible();
      }
      await expect(toast).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${timetablePath.replace('?', '\\?')}$`));
      await page.goForward();
      await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
      await expect(page.getByTestId('public-detail-timetable-link')).toBeVisible();
      await expect(toast).toHaveCount(0);
      await page.getByTestId('public-detail-timetable-link').click();
      await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(timetablePath);
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
    });
  }
}

for (const entry of ['detail', 'edit'] as const) {
  for (const finish of ['cancel', 'save'] as const) {
    test(`public edit navigation safely replaces direct ${entry} entry after ${finish}`, async ({ page }) => {
      const flow = await mockPublicEditNavigation(page);
      await page.goto('/');
      await page.goto(`${flow.detailPath}${entry === 'edit' ? '/edit' : ''}`);
      if (entry === 'detail') await page.getByTestId('public-reservation-edit-link').click();
      await verifyPublicEditPassword(page);
      const index = await page.evaluate(() => history.state.idx);
      if (finish === 'cancel') await page.getByRole('button', { name: '취소', exact: true }).click();
      else {
        await page.getByTestId('public-edit-purpose-input').fill('testing-reservation-direct-updated');
        await page.getByTestId('public-edit-save-button').click();
      }
      await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
      expect(await page.evaluate(() => history.state.idx)).toBe(index);
      if (finish === 'save') await expect(page.getByTestId('public-edit-success-toast')).toBeVisible();
      else await expect(page.getByTestId('public-edit-success-toast')).toHaveCount(0);
      await page.getByTestId('public-detail-timetable-link').click();
      await expect(page.getByTestId('public-timetable-room-select')).toHaveValue(room.id);
      const params = new URL(page.url()).searchParams;
      expect(params.get('date')).toBe('2026-07-13');
      expect(params.get('view')).toBe('room');
      expect(params.get('roomViewRoomId')).toBe(room.id);
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await page.goForward();
      await expect(page.getByTestId('public-timetable-room-select')).toBeVisible();
      await expect(page.getByTestId('public-edit-success-toast')).toHaveCount(0);
    });
  }
}

test('public edit navigation preserves return context across reload and failed saves', async ({ page }) => {
  const flow = await mockPublicEditNavigation(page);
  const timetablePath = `/timetable?view=room&date=2026-07-13&weekStart=2026-07-13&roomViewRoomId=${room.id}`;
  await page.goto(timetablePath);
  await page.getByText(flow.current().purpose, { exact: true }).click();
  await openPublicEditFromDetail(page);
  await expect.poll(() => page.evaluate(() => history.state.usr?.reservationPassword)).toBeUndefined();
  await page.reload();
  await expect(page.getByTestId('public-edit-password-input')).toHaveValue('');
  await verifyPublicEditPassword(page);
  await page.getByTestId('public-edit-purpose-input').fill('testing-reservation-failed-edit');
  await page.route(`**/api/public/reservations/${flow.current().id}`, (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 409, json: { code: 'TIME_SLOT_CONFLICT', message: 'testing-edit-conflict' } })
    : route.fallback());
  await page.getByTestId('public-edit-save-button').click();
  await expect(page.getByRole('alert')).toHaveText('같은 공간의 동일 시간대에 이미 예약이 있습니다.');
  await expect(page).toHaveURL(new RegExp(`${flow.detailPath}/edit$`));
  await expect(page.getByTestId('public-edit-purpose-input')).toHaveValue('testing-reservation-failed-edit');
  await expect(page.getByTestId('public-edit-success-toast')).toHaveCount(0);
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
  await page.getByTestId('public-detail-timetable-link').click();
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(timetablePath);
});

test('public edit navigation password cancellation and cancelled detail have safe destinations', async ({ page }) => {
  const flow = await mockPublicEditNavigation(page);
  await page.goto(`${flow.detailPath}/edit`);
  await page.getByRole('button', { name: '돌아가기', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${flow.detailPath}$`));
  await expect(page.getByTestId('public-edit-success-toast')).toHaveCount(0);
  await page.route(`**/api/public/reservations/${flow.current().id}`, (route) => route.fulfill({
    json: { ...flow.current(), status: 'CANCELLED', editable: false, cancellable: false },
  }));
  await page.reload();
  await expect(page.locator('.status-badge')).toHaveText('취소');
  await page.getByTestId('public-detail-timetable-link').click();
  await expect(page.getByTestId('public-timetable-room-select')).toHaveValue(room.id);
});

test('public edit saves special approval times without an extra confirmation', async ({ page }) => {
  const reservationId = '00000000-0000-4000-8000-000000000302';
  await page.clock.setFixedTime(new Date('2026-07-13T00:00:00Z')); // 09:00 Asia/Seoul
  await mockReservationApis(page, '2026-07-31', {
    specialApprovalStartTime: '10:00',
    specialApprovalEndTime: '17:00',
  });
  let currentReservation = mockedPublicReservation(reservationId);
  let updateRequests = 0;
  await page.route(`**/api/public/reservations/${reservationId}**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `/api/public/reservations/${reservationId}/edit`) {
      return route.fulfill({ json: currentReservation });
    }
    if (url.pathname === `/api/public/reservations/${reservationId}` && route.request().method() === 'PUT') {
      updateRequests += 1;
      const payload = route.request().postDataJSON() as {
        applicantName: string;
        applicantEmail: string;
        applicantPhone: string;
        purpose: string;
        startAt: string;
        endAt: string;
      };
      currentReservation = { ...currentReservation, ...payload };
      return route.fulfill({ json: currentReservation });
    }
    return route.fulfill({ json: currentReservation });
  });

  await page.goto(`/reservations/${reservationId}/edit`);
  const savedInput = publicRequestInputForTest('separate-from-edit');
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, JSON.stringify(value)), { key: publicRequestInputStorageKey, value: savedInput });
  await page.getByTestId('public-edit-password-input').fill('Aa1!');
  await page.getByTestId('public-edit-verify-button').click();
  await expect(page.getByTestId('public-edit-purpose-input')).toHaveValue(currentReservation.purpose);
  await expect(page.getByTestId('public-request-clear-input-button')).toHaveCount(0);
  await page.getByTestId('public-edit-start-input').selectOption('09:00');
  await page.getByTestId('public-edit-end-input').selectOption('09:30');
  await page.getByTestId('public-edit-save-button').click();
  await expect.poll(() => updateRequests).toBe(1);
  await expect(page.getByTestId('public-edit-exception-dialog')).toHaveCount(0);

  await expect(page).toHaveURL(new RegExp(`/reservations/${reservationId}$`));
  await page.getByTestId('public-reservation-edit-link').click();
  await page.getByTestId('public-edit-password-input').fill('Aa1!');
  await page.getByTestId('public-edit-verify-button').click();
  await page.getByTestId('public-edit-purpose-input').fill('testing-reservation-edit-purpose-only');
  await page.getByTestId('public-edit-save-button').click();
  await expect.poll(() => updateRequests).toBe(2);
  await expect(page.getByTestId('public-edit-exception-dialog')).toHaveCount(0);
  expect(await storedPublicRequestInput(page)).toEqual(savedInput);
});

test('admin approval rechecks the latest settings before confirming an exceptional reservation', async ({ page }) => {
  const reservationId = '00000000-0000-4000-8000-000000000301';
  await mockReservationApis(page, '2026-07-31');
  let settingsRequests = 0;
  let approveRequests = 0;
  let reservationStatus = 'REQUESTED';
  await page.unroute('**/api/admin/settings');
  await page.route('**/api/admin/settings', (route) => {
    settingsRequests += 1;
    return route.fulfill({ json: mockedSettings({
      specialApprovalStartTime: '16:00',
      specialApprovalEndTime: '18:00',
      specialApprovalDaysOfWeek: settingsRequests === 1
        ? ['TUESDAY']
        : ['MONDAY'],
    }) });
  });
  await page.unroute('**/api/admin/reservations**');
  await page.route('**/api/admin/reservations**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `/api/admin/reservations/${reservationId}/histories`) return route.fulfill({ json: [] });
    if (url.pathname === `/api/admin/reservations/${reservationId}/approve`) {
      approveRequests += 1;
      reservationStatus = 'CONFIRMED';
      return route.fulfill({ json: { ...mockedAdminReservation(reservationId), status: reservationStatus } });
    }
    if (url.pathname === `/api/admin/reservations/${reservationId}`) {
      return route.fulfill({ json: { ...mockedAdminReservation(reservationId), status: reservationStatus } });
    }
    return route.fulfill({ json: { items: [], page: 0, size: 1, totalItems: 0, totalPages: 0 } });
  });

  await page.goto(`/admin/reservations/${reservationId}`);
  await page.getByRole('button', { name: '승인', exact: true }).click();
  const dialog = page.getByTestId('reservation-status-form');
  await expect(dialog).toContainText('이 예약은 특별 허가 시간 또는 요일에 해당합니다. 이용 가능 여부를 확인한 뒤 승인해 주세요.');
  expect(settingsRequests).toBeGreaterThanOrEqual(2);
  expect(approveRequests).toBe(0);
  await dialog.getByRole('button', { name: '돌아가기' }).click();
  await expect(page.getByText('승인 대기', { exact: true }).first()).toBeVisible();
  expect(approveRequests).toBe(0);

  await page.getByRole('button', { name: '승인', exact: true }).click();
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect.poll(() => approveRequests).toBe(1);
  await expect(page.locator('.status-badge').first()).toContainText('승인');
});

test('admin approval inside the general reservation schedule requires inline confirmation without a special warning', async ({ page }) => {
  const reservationId = '00000000-0000-4000-8000-000000000303';
  await mockReservationApis(page, '2026-07-31');
  let approveRequests = 0;
  await page.unroute('**/api/admin/reservations**');
  await page.route('**/api/admin/reservations**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `/api/admin/reservations/${reservationId}/histories`) return route.fulfill({ json: [] });
    if (url.pathname === `/api/admin/reservations/${reservationId}/approve`) {
      approveRequests += 1;
      return route.fulfill({ json: { ...mockedAdminReservation(reservationId), status: 'CONFIRMED' } });
    }
    if (url.pathname === `/api/admin/reservations/${reservationId}`) {
      return route.fulfill({ json: mockedAdminReservation(reservationId) });
    }
    return route.fulfill({ json: { items: [], page: 0, size: 1, totalItems: 0, totalPages: 0 } });
  });

  await page.goto(`/admin/reservations/${reservationId}`);
  await page.getByRole('button', { name: '승인', exact: true }).click();
  expect(approveRequests).toBe(0);
  await expect(page.getByTestId('reservation-status-form')).toBeVisible();
  await expect(page.getByText('이 예약은 특별 허가 시간 또는 요일에 해당합니다.', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect.poll(() => approveRequests).toBe(1);
  await expect(page.getByTestId('reservation-approve-modal')).toHaveCount(0);
});

test.describe('public timetable in a UTC browser', () => {
  test.use({ timezoneId: 'UTC' });

  test('a Sunday UTC reservation appears on Seoul Monday in both views', async ({ page }) => {
    const monday = '2026-12-14';
    const purpose = 'testing-reservation-seoul-monday';
    await mockReservationApis(page, '2026-12-31', { openTime: '08:00' });
    await page.route(`**/api/public/rooms/${room.id}/weekly-reservations?weekStart=${monday}`, route => route.fulfill({
      json: {
        room, weekStart: monday, weekEnd: '2026-12-20',
        reservations: [{
          id: 'testing-reservation-seoul-monday', roomId: room.id, roomName: room.name,
          purpose, applicantName: 'testing-applicant', status: 'CONFIRMED',
          startAt: '2026-12-13T23:00:00Z', endAt: '2026-12-13T23:30:00Z',
        }],
      },
    }));

    await page.goto(`/timetable?view=date&date=${monday}`);
    await expect(page.getByTestId('reservation-timetable-block').filter({ hasText: purpose })).toBeVisible();

    await page.getByTestId('public-timetable-view-room').click();
    const mondayColumn = page.getByTestId('reservation-room-timetable').getByLabel('월 예약 가능', { exact: true });
    await expect(mondayColumn.getByTestId('reservation-room-timetable-block').filter({ hasText: purpose })).toBeVisible();
  });
});

test('public timetable date queries follow the selected date across view switches and history', async ({ page }) => {
  const weeks = await mockPublicTimetableWeeks(page);
  const dateInput = page.getByTestId('public-timetable-date-input');
  const dateBlocks = page.getByTestId('reservation-timetable-block');
  const roomBlocks = page.getByTestId('reservation-room-timetable-block');
  await page.goto('/timetable?view=date&date=2026-07-14');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-13/);
  expect(weeks.requests).toEqual(['2026-07-13']);
  await page.getByTestId('public-timetable-view-room').click();
  await expect(page.getByTestId('public-timetable-week-input')).toHaveValue('2026-07-13');
  await page.getByTestId('public-timetable-view-date').click();
  await dateInput.fill('2026-07-21');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-20/);
  expect(weeks.requests).toContain('2026-07-20');
  await expect(page).toHaveURL(/weekStart=2026-07-13/);
  await dateInput.fill('2026-07-07');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-06/);
  expect(weeks.requests).toContain('2026-07-06');
  await page.goBack();
  await expect(dateInput).toHaveValue('2026-07-21');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-20/);
  await page.goForward();
  await expect(dateInput).toHaveValue('2026-07-07');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-06/);
  await page.getByTestId('public-timetable-view-room').click();
  await expect(page.getByTestId('public-timetable-week-input')).toHaveValue('2026-07-13');
  await expect(roomBlocks).toHaveText(/testing-reservation-week-2026-07-13/);
  await page.getByRole('button', { name: '다음 주', exact: true }).click();
  await expect(page.getByTestId('public-timetable-week-input')).toHaveValue('2026-07-20');
  await expect(roomBlocks).toHaveText(/testing-reservation-week-2026-07-20/);
  await page.getByRole('button', { name: '이전 주', exact: true }).click();
  await expect(roomBlocks).toHaveText(/testing-reservation-week-2026-07-13/);
  await page.getByTestId('public-timetable-week-input').fill('2026-07-07');
  await expect(page.getByTestId('public-timetable-week-input')).toHaveValue('2026-07-06');
  await expect(roomBlocks).toHaveText(/testing-reservation-week-2026-07-06/);
  expect(weeks.requests).toEqual(['2026-07-13', '2026-07-20', '2026-07-06']);
});

test('public timetable direct date URL and reload ignore the preserved room week', async ({ page }) => {
  const weeks = await mockPublicTimetableWeeks(page);
  const url = `/timetable?view=date&date=2026-07-21&weekStart=2026-07-13&roomViewRoomId=${room.id}`;
  for (const reload of [false, true]) {
    weeks.requests.length = 0;
    if (reload) await page.reload();
    else await page.goto(url);
    await expect(page.getByTestId('reservation-timetable-block')).toHaveText(/testing-reservation-week-2026-07-20/);
    await expect(page).toHaveURL(url);
    expect(weeks.requests).toContain('2026-07-20');
  }
  await page.getByTestId('public-timetable-view-room').click();
  await expect(page.getByTestId('public-timetable-week-input')).toHaveValue('2026-07-13');
  await expect(page.getByTestId('reservation-room-timetable-block')).toHaveText(/testing-reservation-week-2026-07-13/);
  expect(weeks.requests).toContain('2026-07-13');
});

test('public timetable late weekly responses stay isolated during rapid date and view switches', async ({ page }) => {
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const weeks = await mockPublicTimetableWeeks(page, async week => {
    if (week === '2026-07-20') await delayed;
  });
  await page.goto(`/timetable?view=date&date=2026-07-14&weekStart=2026-07-13&roomViewRoomId=${room.id}`);
  const dateInput = page.getByTestId('public-timetable-date-input');
  const dateBlocks = page.getByTestId('reservation-timetable-block');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-13/);
  await dateInput.fill('2026-07-21');
  await expect.poll(() => weeks.requests).toContain('2026-07-20');
  await expect(dateBlocks).toHaveCount(0);
  await dateInput.fill('2026-07-07');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-06/);
  await page.getByTestId('public-timetable-view-room').click();
  const response = page.waitForResponse(value => value.url().includes('/weekly-reservations?weekStart=2026-07-20'));
  release();
  await (await response).finished();
  await expect(page.getByTestId('reservation-room-timetable-block')).toHaveText(/testing-reservation-week-2026-07-13/);
  await page.getByTestId('public-timetable-view-date').click();
  await expect(dateInput).toHaveValue('2026-07-07');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-06/);
  await dateInput.fill('2026-07-21');
  await expect(dateBlocks).toHaveText(/testing-reservation-week-2026-07-20/);
  await expect(page).toHaveURL(/weekStart=2026-07-13/);
  expect(weeks.requests).toEqual(['2026-07-13', '2026-07-20', '2026-07-06']);
});

async function mockPublicTimetableWeeks(page: Page, beforeResponse?: (week: string) => Promise<void>) {
  await page.clock.setFixedTime(fixedInstant);
  await mockReservationApis(page, '2026-07-31');
  const requests: string[] = [];
  const dates: Record<string, string> = { '2026-07-06': '2026-07-07', '2026-07-13': '2026-07-14', '2026-07-20': '2026-07-21' };
  await page.route('**/api/public/rooms/*/weekly-reservations?**', async route => {
    const weekStart = new URL(route.request().url()).searchParams.get('weekStart') || '';
    requests.push(weekStart);
    await beforeResponse?.(weekStart);
    const date = dates[weekStart];
    return route.fulfill({ json: {
      room, weekStart,
      weekEnd: new Date(Date.parse(`${weekStart}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10),
      reservations: date ? [{
        id: `testing-reservation-${weekStart}`, roomId: room.id, roomName: room.name,
        purpose: `testing-reservation-week-${weekStart}`, applicantName: 'testing-applicant', status: 'CONFIRMED',
        startAt: `${date}T10:00:00+09:00`, endAt: `${date}T11:00:00+09:00`,
      }] : [],
    } });
  });
  return { requests };
}

async function mockReservationApis(
  page: Page,
  semesterEndDate: string,
  overrides: Partial<{
    reservationEnabled: boolean;
    reservationDisabledMessage: string | null;
    minReservationMinutes: number;
    maxReservationMinutes: number;
    openTime: string;
    specialApprovalStartTime: string;
    specialApprovalEndTime: string;
    availableDaysOfWeek: string[];
    specialApprovalDaysOfWeek: string[];
    publicNotice: string | null;
    completionMessage: string | null;
  }> = {},
) {
  const settings = {
    organizationName: 'testing-organization',
    publicNotice: null,
    reservationEnabled: true,
    reservationDisabledMessage: null,
    semesterStartDate: '2026-07-01',
    semesterEndDate,
    openTime: '09:00',
    closeTime: '18:00',
    specialApprovalStartTime: '16:00',
    specialApprovalEndTime: '18:00',
    slotMinutes: 5,
    availableDaysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
    specialApprovalDaysOfWeek: ['SATURDAY', 'SUNDAY'],
    minReservationMinutes: 30,
    maxReservationMinutes: 240,
    adminContactEmail: null,
    adminContactPhone: null,
    completionMessage: null,
    version: 1,
    ...overrides,
  };
  const emptyPage = { items: [], page: 0, size: 500, totalItems: 0, totalPages: 0 };

  await page.route('**/api/auth/admin/me', (route) => route.fulfill({
    json: { id: '00000000-0000-4000-8000-000000000001', username: 'admin', role: 'ADMIN' },
  }));
  await page.route('**/api/admin/settings', (route) => route.fulfill({ json: settings }));
  await page.route('**/api/public/settings', (route) => {
    const { version: _version, ...publicSettings } = settings;
    return route.fulfill({ json: publicSettings });
  });
  await page.route('**/api/admin/rooms**', (route) => route.fulfill({
    json: { ...emptyPage, items: [room], totalItems: 1, totalPages: 1 },
  }));
  await page.route('**/api/admin/reservations**', (route) => route.fulfill({ json: emptyPage }));
  await page.route('**/api/admin/timetable/reservations?**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/public/rooms', (route) => route.fulfill({
    json: [{
      id: room.id,
      name: room.name,
      location: room.location,
      capacity: room.capacity,
      description: room.description,
    }],
  }));
  await page.route('**/api/public/rooms/*/weekly**', (route) => {
    const weekStart = new URL(route.request().url()).searchParams.get('weekStart') || '2026-07-13';
    return route.fulfill({
      json: {
        room: { id: room.id, name: room.name, location: room.location },
        weekStart,
        weekEnd: '2026-07-19',
        reservations: [],
      },
    });
  });
  await page.route('**/api/public/reservations', (route) => route.fulfill({
    status: 201,
    json: { id: '00000000-0000-0000-0000-000000000201', status: 'REQUESTED', message: null },
  }));
}

async function fillPublicRequestPanel(page: Page, suffix: string) {
  await page.getByTestId('public-request-purpose-input').fill(`testing-reservation-${suffix}`);
  await page.getByTestId('public-request-applicant-name-input').fill(`testing-applicant-${suffix}`);
  await page.getByTestId('public-request-phone-input').fill('010-1234-5678');
  await page.getByTestId('public-request-email-input').fill(`testing-${suffix}@example.test`);
  await page.getByTestId('public-request-cancel-password-input').fill('Aa1!');
}

const emptyPublicRequestInput = { purpose: '', applicantName: '', applicantEmail: '', applicantPhone: '' };

function publicRequestInputForTest(suffix: string) {
  return {
    purpose: `testing-reservation-${suffix}`,
    applicantName: `testing-applicant-${suffix}`,
    applicantEmail: `testing-${suffix}@example.test`,
    applicantPhone: '010-1234-5678',
  };
}

async function expectPublicRequestInput(page: Page, values: typeof emptyPublicRequestInput) {
  await expect(page.getByTestId('public-request-purpose-input')).toHaveValue(values.purpose);
  await expect(page.getByTestId('public-request-applicant-name-input')).toHaveValue(values.applicantName);
  await expect(page.getByTestId('public-request-email-input')).toHaveValue(values.applicantEmail);
  await expect(page.getByTestId('public-request-phone-input')).toHaveValue(values.applicantPhone);
}

async function storedPublicRequestInput(page: Page) {
  return page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || 'null'), publicRequestInputStorageKey);
}

async function refetchPublicTimetable(page: Page, now: Date) {
  await page.clock.setFixedTime(now);
  const refresh = page.waitForResponse((response) => response.url().includes('/weekly-reservations'));
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await (await refresh).finished();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

function mockedSettings(overrides: Record<string, unknown> = {}) {
  return {
    organizationName: 'testing-organization',
    publicNotice: null,
    reservationEnabled: true,
    reservationDisabledMessage: null,
    semesterStartDate: '2026-07-01',
    semesterEndDate: '2026-07-31',
    openTime: '09:00',
    closeTime: '18:00',
    specialApprovalStartTime: '16:00',
    specialApprovalEndTime: '18:00',
    slotMinutes: 5,
    availableDaysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
    specialApprovalDaysOfWeek: ['SATURDAY', 'SUNDAY'],
    minReservationMinutes: 30,
    maxReservationMinutes: 240,
    adminContactEmail: null,
    adminContactPhone: null,
    completionMessage: null,
    version: 1,
    ...overrides,
  };
}

function mockedAdminReservation(id: string) {
  return {
    id,
    room: { id: room.id, name: room.name, location: room.location },
    recurrenceId: null,
    series: null,
    recurrenceException: false,
    applicantName: 'testing-applicant-approval',
    applicantEmail: 'testing-approval@example.test',
    applicantPhone: '01012345678',
    showApplicantName: false,
    purpose: 'testing-reservation-approval',
    startAt: '2026-07-13T01:00:00Z',
    endAt: '2026-07-13T01:30:00Z',
    status: 'REQUESTED',
    source: 'PUBLIC_FORM',
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
  };
}

function mockedPublicReservation(id: string) {
  return {
    id,
    room: { id: room.id, name: room.name, location: room.location },
    applicantName: 'testing-applicant-edit',
    applicantEmail: 'testing-edit@example.test',
    applicantPhone: '01012345678',
    purpose: 'testing-reservation-edit',
    startAt: '2026-07-13T01:00:00Z',
    endAt: '2026-07-13T01:30:00Z',
    status: 'REQUESTED',
    cancellable: true,
    editable: true,
  };
}

async function mockPublicEditNavigation(page: Page) {
  await page.clock.setFixedTime(new Date('2026-07-13T00:00:00Z'));
  await mockReservationApis(page, '2026-07-31');
  let current = mockedPublicReservation('00000000-0000-4000-8000-000000000303');
  let updates = 0;
  await page.route(`**/api/public/reservations/${current.id}**`, (route) => {
    if (route.request().method() === 'PUT') {
      const { cancelPassword: _password, roomId: _roomId, ...fields } = route.request().postDataJSON() as PublicReservationUpdatePayload;
      updates += 1;
      current = { ...current, ...fields, status: 'REQUESTED' };
    }
    return route.fulfill({ json: current });
  });
  await page.route('**/api/public/rooms/*/weekly**', (route) => route.fulfill({
    json: { room: current.room, weekStart: '2026-07-13', weekEnd: '2026-07-19',
      reservations: [{ ...current, roomId: room.id, roomName: room.name }] },
  }));
  return { detailPath: `/reservations/${current.id}`, current: () => current, updates: () => updates };
}

async function verifyPublicEditPassword(page: Page) {
  await page.getByTestId('public-edit-password-input').fill('Aa1!');
  await page.getByTestId('public-edit-verify-button').click();
  await expect(page.getByTestId('public-edit-purpose-input')).toBeVisible();
}

async function openPublicEditFromDetail(page: Page) {
  await page.getByTestId('public-reservation-edit-link').click();
  await verifyPublicEditPassword(page);
}
