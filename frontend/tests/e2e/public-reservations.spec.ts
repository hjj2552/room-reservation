import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { publicRequestInputStorageKey } from '../../shared/utils/publicRequestInput';
import type { PublicReservationUpdatePayload } from '../../shared/api/types';
import { mockReservationApis, publicRequestInputForTest, room, storedPublicRequestInput } from './reservation-mocks';
import {
  approveReservationByApi,
  csrfHeaders,
  expectTestIdPairsOnSameRow,
  expectTestIdsInDomOrder,
  getSettingsByApi,
  loginByApi,
  moveFocusOutsidePanel,
  nextWeekdayRecurrenceInputs,
  nextWeekdayReservationLocalInputs,
  updateSettingsByApi,
} from './helpers';

function maskName(value: string) {
  const chars = Array.from(value);
  if (chars.length === 1) return '*';
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}*${chars[chars.length - 1]}`;
}

function maskEmail(value: string) {
  const [localPart, domain] = value.split('@');
  if (!domain) return maskName(value);
  if (localPart.length === 1) return `*@${domain}`;
  return `${localPart.slice(0, 2)}${'*'.repeat(Math.max(1, localPart.length - 2))}@${domain}`;
}

function maskPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length <= 1) return '*';
  if (digits.length <= 5) return `${digits[0]}${'*'.repeat(Math.max(1, digits.length - 2))}${digits.at(-1)}`;
  return `${digits.slice(0, 4)}${'*'.repeat(digits.length - 5)}${digits.at(-1)}`;
}

test('legacy public routes fall through to the current root fallback', async ({ page }) => {
  const legacyPaths = [
    '/reserve',
    '/public',
    '/cancel',
    '/cancel/legacy-reservation',
    '/public/reservations/legacy-reservation',
    '/public/reservations/legacy-reservation/edit',
  ];

  for (const path of legacyPaths) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
  }
});

test('public timetable exposes room information without changing timetable context', async ({ page, e2eData }) => {
  const description = [
    '프로젝터와 HDMI 케이블을 사용할 수 있습니다.',
    '음식물 반입은 허용되지 않습니다.',
    '퇴실 전 냉난방기 전원을 확인해 주세요.',
  ].join('\n');
  const informedRoom = await e2eData.createTestRoom('public-room-info', {
    location: '본관 2층',
    capacity: 0,
    description,
  });
  const blankRoom = await e2eData.createTestRoom('public-room-info-blank', {
    description: '   ',
  });

  await page.goto('/timetable?view=date&date=2026-09-10');
  const timetableScroll = page.getByRole('region', { name: '2026-09-10 날짜별 예약 시간표' });
  const informedHeader = page.locator('.timetable-room-header').filter({ hasText: informedRoom.name });
  const infoTrigger = informedHeader.getByRole('button', { name: `${informedRoom.name} 공간 정보 보기` });
  const blankHeader = page.locator('.timetable-room-header').filter({ hasText: blankRoom.name });

  await expect(infoTrigger).toBeVisible();
  await expect(blankHeader.getByRole('button')).toHaveCount(0);
  await infoTrigger.scrollIntoViewIfNeeded();
  await timetableScroll.evaluate((element) => {
    element.scrollTop = 120;
  });
  const urlBeforeModal = page.url();
  const scrollBeforeModal = await timetableScroll.evaluate((element) => ({
    left: element.scrollLeft,
    top: element.scrollTop,
  }));

  await infoTrigger.click();
  const dialog = page.getByRole('dialog', { name: '공간 정보' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(informedRoom.name);
  await expect(dialog).toContainText('본관 2층');
  await expect(dialog).toContainText('수용 인원 0명');
  await expect(dialog.locator('.room-info-description')).toHaveCSS('white-space', 'pre-wrap');
  await expect(dialog.locator('.room-info-description')).toContainText('음식물 반입은 허용되지 않습니다.');
  await expect(dialog.getByRole('button', { name: '접기' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '공간 정보 닫기' })).toBeFocused();
  await page.getByRole('button', { name: '공간 정보 닫기' }).click();
  await expect(dialog).toBeHidden();
  await expect(infoTrigger).toBeFocused();
  expect(page.url()).toBe(urlBeforeModal);
  expect(await timetableScroll.evaluate((element) => ({ left: element.scrollLeft, top: element.scrollTop })))
    .toEqual(scrollBeforeModal);

  await infoTrigger.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(infoTrigger).toBeFocused();

  await infoTrigger.click();
  await page.getByTestId('room-info-backdrop').click({ position: { x: 4, y: 4 } });
  await expect(dialog).toBeHidden();

  await page.getByTestId('public-timetable-view-room').click();
  await page.getByTestId('public-timetable-room-select').selectOption(informedRoom.id);
  const roomTimetable = page.getByTestId('reservation-room-timetable');
  await expect(roomTimetable.locator('.timetable-room-summary-title')).toContainText(informedRoom.name);
  const moreButton = page.getByTestId('room-info-more-button');
  await expect(moreButton).toBeVisible();
  await moreButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('본관 2층');
  await page.getByRole('button', { name: '공간 정보 닫기' }).click();
  await expect(dialog).toBeHidden();
  await expect(moreButton).toBeFocused();

  await page.getByTestId('public-timetable-room-select').selectOption(blankRoom.id);
  await expect(page.getByTestId('room-info-more-button')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('public-timetable-room-select').selectOption(informedRoom.id);
  await expect(page.getByTestId('room-info-more-button')).toBeVisible();
  await page.getByTestId('room-info-more-button').click();
  await expect(dialog).toContainText('퇴실 전 냉난방기 전원을 확인해 주세요.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('public toolbar request opens the shared panel without slot room context', async ({ page, request, e2eData }) => {
  const originalSettings = await getSettingsByApi(request);
  await updateSettingsByApi(request, {
    ...originalSettings,
    reservationEnabled: true,
    reservationDisabledMessage: originalSettings.reservationDisabledMessage || 'Reservation is currently disabled.',
  });
  const room = await e2eData.createTestRoom('public-toolbar-request-room');

  try {
    await page.goto('/timetable');
    await page.getByTestId('public-timetable-view-room').click();
    await page.getByTestId('public-timetable-room-select').selectOption(room.id);
    const newRequestButton = page.getByTestId('public-new-request-button');
    await newRequestButton.click();

    await expect(page.getByTestId('public-quick-request-panel')).toBeVisible();
    await expectTestIdsInDomOrder(page, [
      'public-request-purpose-input',
      'public-request-room-select',
      'public-request-start-input-date',
      'public-request-start-input',
      'public-request-end-input',
      'public-request-applicant-name-input',
      'public-request-phone-input',
      'public-request-email-input',
      'public-request-cancel-password-input',
    ]);
    await expectTestIdPairsOnSameRow(page, [
      ['public-request-room-select', 'public-request-start-input-date'],
      ['public-request-start-input', 'public-request-end-input'],
      ['public-request-applicant-name-input', 'public-request-phone-input'],
      ['public-request-email-input', 'public-request-cancel-password-input'],
    ]);
    await expect(page.getByTestId('public-request-purpose-input').locator('..')).toContainText('신청 목적');
    await expect(page.getByTestId('public-request-room-select').locator('..')).toContainText('예약 공간');
    await expect(page.getByTestId('public-request-applicant-name-input').locator('..')).toContainText('신청자');
    await expect(page.getByTestId('public-request-status-select')).toHaveCount(0);
    await expect(page.getByTestId('public-request-cancel-password-input').locator('..'))
      .toContainText('수정 및 취소용 비밀번호');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByTestId('public-request-room-select')).toHaveValue('');
    await expect(page.getByTestId('public-request-start-input')).not.toHaveValue('');
    await expect(page.getByTestId('public-request-end-input')).not.toHaveValue('');
    await expect(page.getByTestId('public-request-applicant-name-input')).toHaveValue('');
    await expect(page.getByTestId('public-request-email-input')).toHaveValue('');
    const phoneInput = page.getByTestId('public-request-phone-input');
    await expect(phoneInput).toHaveAttribute('placeholder', '- 제외하고 입력');
    await expect(phoneInput).toHaveAttribute('type', 'tel');
    await expect(phoneInput).toHaveAttribute('inputmode', 'tel');
    await expect(phoneInput).toHaveAttribute('maxlength', '50');
    await phoneInput.fill('010-12ab-5678');
    await page.getByTestId('public-request-submit-button').click();
    await expect(phoneInput.locator('..')).toContainText('전화번호는 숫자, 하이픈(-), 공백만 입력해 주세요.');
    await phoneInput.fill('010-1234 5678');
    await expect(phoneInput).toHaveValue('010-1234 5678');
    await expect(page.getByTestId('public-request-cancel-password-input')).toHaveAttribute(
      'placeholder',
      '4자리 이상, 수정 및 취소 시 사용',
    );
    const passwordInput = page.getByTestId('public-request-cancel-password-input');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await expect(passwordInput).toHaveAttribute('minlength', '4');
    await expect(passwordInput).toHaveAttribute('maxlength', '64');
    await passwordInput.fill('Aa1!');
    await expect(passwordInput).toHaveValue('Aa1!');
    await passwordInput.fill('한글');
    await expect(passwordInput).toHaveValue('Aa1!');
    await expect(passwordInput.locator('..')).toContainText('한글과 공백은 사용할 수 없습니다.');
    await passwordInput.fill(`A${'b'.repeat(61)}1!`);
    await expect(passwordInput).toHaveValue(`A${'b'.repeat(61)}1!`);
    const draftPurpose = e2eData.name('public-backdrop-draft');
    await page.getByTestId('public-request-purpose-input').fill(draftPurpose);
    await page.getByTestId('public-quick-request-panel-backdrop').click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId('public-quick-request-panel')).toBeVisible();
    await expect(page.getByTestId('public-request-purpose-input')).toHaveValue(draftPurpose);
    await moveFocusOutsidePanel(page, 'public-quick-request-panel');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
    await expect(newRequestButton).toBeFocused();
  } finally {
    const latestSettings = await getSettingsByApi(request);
    await updateSettingsByApi(request, { ...originalSettings, version: latestSettings.version });
  }
});

test('public date timetable preserves its URL context after browser back from detail', async ({ page, e2eData }) => {
  const room = await e2eData.createTestRoom('public-history-room');
  const reservationTime = nextWeekdayReservationLocalInputs({ daysAhead: 42, startHour: 14, endHour: 15 });
  const reservation = await e2eData.createTestPublicReservation(room.id, 'public-history-reservation', {
    startAt: `${reservationTime.startAt}:00+09:00`,
    endAt: `${reservationTime.endAt}:00+09:00`,
  });

  await page.goto('/timetable');
  await page.getByTestId('public-timetable-date-input').fill(reservationTime.date);
  await expect(page).toHaveURL(new RegExp(`date=${reservationTime.date}`));
  await expect(page.getByText(reservation.purpose || '')).toBeVisible();

  await page.getByText(reservation.purpose || '').click();
  await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}$`));

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/timetable\\?.*date=${reservationTime.date}`));
  await expect(page.getByTestId('public-timetable-date-input')).toHaveValue(reservationTime.date);
  await expect(page.getByText(reservation.purpose || '')).toBeVisible();
});

test('public timetables reuse recurrence tag colors without exposing private applicant data', async ({
  page,
  request,
  e2eData,
}) => {
  await loginByApi(request);
  const originalSettings = await getSettingsByApi(request);
  try {
    const room = await e2eData.createTestRoom('public-recurrence-tag-room');
    const tag = await e2eData.createTestTag('public-recurrence-tag', { color: '#b5453f' });
    const recurrenceTime = nextWeekdayRecurrenceInputs({ daysAhead: 42, startHour: 10, endHour: 11 });
    const recurrence = await e2eData.createTestRecurringReservation(room.id, 'public-recurrence-tag', {
      startDate: recurrenceTime.startDate,
      endDate: recurrenceTime.endDate,
      dayOfWeek: recurrenceTime.dayOfWeek,
      startTime: recurrenceTime.startTime,
      endTime: recurrenceTime.endTime,
      tagId: tag.id,
    });
    expect(recurrence.createdCount).toBe(1);
    const untagged = await e2eData.createTestReservation(room.id, 'public-untagged', {
      startAt: `${recurrenceTime.startDate}T12:00:00+09:00`,
      endAt: `${recurrenceTime.startDate}T13:00:00+09:00`,
    });
    const weekStart = mondayOf(recurrenceTime.startDate);

    await page.goto(`/timetable?view=date&date=${recurrenceTime.startDate}`);
    const publicDateBlock = page.getByTestId('reservation-timetable-block').filter({ hasText: tag.name });
    const publicUntaggedBlock = page.getByTestId('reservation-timetable-block').filter({ hasText: untagged.purpose });
    const publicDateCard = publicDateBlock.locator('.reservation-block-card');
    const publicUntaggedCard = publicUntaggedBlock.locator('.reservation-block-card');
    await expect(publicDateBlock).toBeVisible();
    await expect(publicDateBlock.locator('.reservation-block-series')).toHaveText(tag.name);
    await expect(publicDateBlock.locator('.status-badge')).toContainText('승인');
    await expect(publicDateCard).toHaveCSS('border-color', 'rgb(181, 69, 63)');
    await expect(publicDateCard).toHaveCSS('background-color', 'rgb(240, 229, 230)');
    await expect(publicDateCard).toHaveCSS('color', 'rgb(23, 32, 42)');
    await expect(publicDateBlock).not.toContainText('testing-recurring-admin');
    await expect(publicDateBlock).not.toContainText(recurrence.recurrenceId);
    await expect(publicUntaggedBlock.locator('.reservation-block-series')).toHaveCount(0);
    expect(await inlineTimetableColors(publicUntaggedCard)).toEqual({
      borderColor: '',
      backgroundColor: '',
    });
    const publicDateColors = await computedTimetableColors(publicDateCard);

    await page.getByTestId('public-timetable-view-room').click();
    await page.getByTestId('public-timetable-room-select').selectOption(room.id);
    await page.getByTestId('public-timetable-week-input').fill(weekStart);
    const publicRoomBlock = page.getByTestId('reservation-room-timetable-block').filter({ hasText: tag.name });
    const publicRoomCard = publicRoomBlock.locator('.reservation-block-card');
    await expect(publicRoomBlock).toBeVisible();
    await expect(publicRoomBlock.locator('.reservation-block-series')).toHaveText(tag.name);
    expect(await computedTimetableColors(publicRoomCard)).toEqual(publicDateColors);
    await expect(publicRoomBlock).not.toContainText('testing-recurring-admin');

    await updateSettingsByApi(request, {
      ...originalSettings,
      specialApprovalStartTime: '11:00',
    });
    await page.goto(`/timetable?view=date&date=${recurrenceTime.startDate}`);
    await expect(page.locator('.timetable-empty-slot.availability-available').first()).toBeVisible();
    const unavailablePublicBlock = page.getByTestId('reservation-timetable-block').filter({ hasText: tag.name });
    expect(await computedTimetableColors(unavailablePublicBlock.locator('.reservation-block-card')))
      .toEqual(publicDateColors);

    await page.goto(`/admin/timetable?view=date&date=${recurrenceTime.startDate}&roomId=${room.id}`);
    await expect(page.locator('.timetable-empty-slot.availability-special-approval').first()).toBeVisible();
    const adminDateBlock = page.getByTestId('reservation-timetable-block').filter({ hasText: tag.name });
    const adminDateCard = adminDateBlock.locator('.reservation-block-card');
    await expect(adminDateBlock).toBeVisible();
    await expect(adminDateBlock.locator('.reservation-block-series')).toHaveText(tag.name);
    expect(await computedTimetableColors(adminDateCard)).toEqual(publicDateColors);
    await adminDateBlock.click();
    await expect(page).toHaveURL(/\/admin\/reservations\/[0-9a-f-]+$/);
  } finally {
    const latestSettings = await getSettingsByApi(request);
    await updateSettingsByApi(request, { ...originalSettings, version: latestSettings.version });
  }
});

test('public timetable supports slot-based request, masked detail page, and password cancellation', async ({ page, request, e2eData }) => {
  const originalSettings = await getSettingsByApi(request);
  await updateSettingsByApi(request, {
    ...originalSettings,
    reservationEnabled: true,
    reservationDisabledMessage: originalSettings.reservationDisabledMessage || 'Reservation is currently disabled.',
    completionMessage: '  testing-public-completion-message\n두 번째 완료 안내  ',
  });
  const room = await e2eData.createTestRoom('public-request-room');
  const reservationTime = nextWeekdayReservationLocalInputs({ daysAhead: 21, startHour: 10, endHour: 11 });
  const selectedWeekStart = mondayOf(reservationTime.date);
  const applicantName = e2eData.name('public-applicant');
  const purpose = e2eData.name('public-purpose');
  const email = `${e2eData.name('public-email')}@example.test`;
  const phone = '010-3333-4444';
  const cancelPassword = 'testing-public-password';

  try {
    await page.goto('/timetable');
    await page.getByTestId('public-timetable-view-room').click();
    await page.getByTestId('public-timetable-room-select').selectOption(room.id);
    await page.getByTestId('public-timetable-week-input').fill(reservationTime.date);

    await page.getByTestId('timetable-empty-slot').first().click();
    await expect(page.getByTestId('public-quick-request-panel')).toBeVisible();
    await expect(page.getByTestId('public-request-room-select')).toHaveValue(room.id);
    await expect(page.getByTestId('public-request-start-input-date')).toHaveValue(selectedWeekStart);
    await expect(page.getByTestId('public-request-start-input')).toHaveValue('09:00');
    await expect(page.getByTestId('public-request-end-input')).toHaveValue('09:30');

    await page.getByTestId('public-request-applicant-name-input').fill(applicantName);
    await page.getByTestId('public-request-email-input').fill(email);
    await page.getByTestId('public-request-phone-input').fill(phone);
    await page.getByTestId('public-request-purpose-input').fill(purpose);
    await page.getByTestId('public-request-cancel-password-input').fill(cancelPassword);

    const createResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/api/public/reservations') &&
      response.request().method() === 'POST' &&
      !response.url().includes('/cancel'),
    );
    await page.getByTestId('public-request-submit-button').click();
    const createResponse = await createResponsePromise;
    const createResponseBody = await createResponse.text();
    expect(createResponse.ok(), createResponseBody).toBeTruthy();
    const created = JSON.parse(createResponseBody) as { id: string; status: string };
    expect(created.status).toBe('REQUESTED');
    e2eData.registerReservation(created.id);

    await expect(page.getByTestId('public-quick-request-panel')).toBeHidden();
    const completionToast = page.getByTestId('public-reservation-success-toast');
    await expect(completionToast).toBeVisible();
    await expect(completionToast).toHaveAttribute('role', 'status');
    await expect(completionToast).toHaveAttribute('aria-live', 'polite');
    await expect(completionToast).toHaveAttribute('aria-atomic', 'true');
    await expect(completionToast.locator('span')).toHaveText('testing-public-completion-message\n두 번째 완료 안내');
    await expect(completionToast).toHaveCSS('white-space', 'pre-wrap');
    await expect(page.getByTestId('public-reservation-success-icon')).toBeVisible();
    await expect(completionToast.getByRole('button')).toHaveCount(0);
    await expect(page.getByTestId('public-reservation-completion-dialog')).toHaveCount(0);
    await expect(page.locator('.modal-backdrop')).toHaveCount(0);
    await expect(page.getByText(purpose)).toBeVisible();
    const timetableBlock = page.locator('.reservation-block').filter({ hasText: purpose });
    await expect(timetableBlock).not.toHaveClass(/reservation-block-highlighted/);
    await expect(timetableBlock).toContainText(maskName(applicantName));
    await expect(timetableBlock).not.toContainText(applicantName);
    await page.getByText(purpose).click();

    const detailPanel = page.locator('.reservation-detail-main');
    await expect(page).toHaveURL(new RegExp(`/reservations/${created.id}$`));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '예약 상세', exact: true })).toBeVisible();
    await expect(detailPanel.locator('dt')).toHaveCount(6);
    await expect(detailPanel.locator('.status-badge')).toContainText('승인 대기');
    await expect(detailPanel).toContainText('예약 정보');
    await expect(detailPanel).toContainText('신청 목적');
    await expect(detailPanel).toContainText('공간');
    await expect(detailPanel).toContainText('날짜/시간');
    const publicDateTime = await detailPanel.locator('dt', { hasText: '날짜/시간' })
      .locator('xpath=following-sibling::dd').innerText();
    expect(publicDateTime.match(/\([월화수목금토일]\)/g)).toHaveLength(2);
    await expect(detailPanel).toContainText('신청자 이름');
    await expect(detailPanel).toContainText('전화번호');
    await expect(detailPanel).toContainText('이메일');
    await expect(detailPanel.locator('dt')).toHaveText([
      '신청 목적',
      '공간',
      '날짜/시간',
      '신청자 이름',
      '전화번호',
      '이메일',
    ]);
    await expect(detailPanel).toContainText(purpose);
    await expect(detailPanel).toContainText(maskName(applicantName));
    await expect(detailPanel).toContainText(maskEmail(email));
    await expect(detailPanel).toContainText(maskPhone(phone));
    await expect(detailPanel).not.toContainText(applicantName);
    await expect(detailPanel).not.toContainText(email);
    await expect(detailPanel).not.toContainText(phone);
    await expect(detailPanel).not.toContainText('신청 경로');
    await expect(detailPanel).not.toContainText('반복 예약');
    await expect(detailPanel).not.toContainText('예약 요약');
    await expect(page.getByRole('heading', { name: '감사 이력' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '이전으로', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '시간표로 돌아가기', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('public-detail-action-buttons').getByRole('button')).toHaveText(['취소', '수정']);

    const cancelButton = page.getByRole('button', { name: '취소', exact: true });
    await cancelButton.click();
    const passwordDialog = page.getByRole('dialog', { name: '수정 및 취소용 비밀번호 확인' });
    await expect(passwordDialog).toBeVisible();
    await expect(passwordDialog.locator('.modal-close-button')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(passwordDialog).toBeHidden();
    await expect(cancelButton).toBeFocused();

    await cancelButton.click();
    await expect(passwordDialog).toBeVisible();
    await page.getByTestId('public-cancel-password-input').fill('wrong-password');
    await page.getByTestId('public-cancel-submit-button').click();
    await expect(page.getByRole('alert')).toContainText('수정 및 취소용 비밀번호가 일치하지 않습니다');

    await page.getByTestId('public-cancel-password-input').fill(cancelPassword);
    await page.getByTestId('public-cancel-submit-button').click();
    await expect(page.getByRole('dialog', { name: '취소할까요?' })).toBeVisible();
    await expect(page.getByTestId('public-cancel-confirm-button')).toHaveText('취소');
    await page.getByTestId('public-cancel-confirm-button').click();
    await expect(page.getByRole('status')).toContainText('예약을 취소했습니다');

    await page.goto('/timetable');
    await page.getByTestId('public-timetable-view-room').click();
    await page.getByTestId('public-timetable-room-select').selectOption(room.id);
    await page.getByTestId('public-timetable-week-input').fill(reservationTime.date);
    await expect(page.getByText(purpose)).toHaveCount(0);
  } finally {
    const latestSettings = await getSettingsByApi(request);
    await updateSettingsByApi(request, { ...originalSettings, version: latestSettings.version });
  }
});

function mondayOf(dateString: string) {
  const date = new Date(`${dateString}T00:00:00Z`);
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diff);
  return date.toISOString().slice(0, 10);
}

async function computedTimetableColors(block: Locator) {
  return block.evaluate((element) => {
    const styles = window.getComputedStyle(element);
    return {
      borderColor: styles.borderColor,
      backgroundColor: styles.backgroundColor,
    };
  });
}

async function inlineTimetableColors(block: Locator) {
  return block.evaluate((element) => ({
    borderColor: (element as HTMLElement).style.borderColor,
    backgroundColor: (element as HTMLElement).style.backgroundColor,
  }));
}

test('public edit re-requires contacts after an administrator clears them', async ({ page, request, e2eData }) => {
  const room = await e2eData.createTestRoom('public-cleared-contact-room');
  const reservation = await e2eData.createTestPublicReservation(room.id, 'public-cleared-contact', {
    cancelPassword: 'testing-cleared-contact-password',
  });
  await loginByApi(request);
  const detailResponse = await request.get(`/api/admin/reservations/${reservation.id}`);
  expect(detailResponse.ok(), await detailResponse.text()).toBeTruthy();
  const detail = await detailResponse.json() as {
    room: { id: string };
    applicantName: string;
    purpose: string;
    startAt: string;
    endAt: string;
    status: string;
  };
  const eraseResponse = await request.put(`/api/admin/reservations/${reservation.id}`, {
    headers: await csrfHeaders(request),
    data: {
      roomId: detail.room.id,
      applicantName: detail.applicantName,
      applicantEmail: null,
      applicantPhone: null,
      purpose: detail.purpose,
      startAt: detail.startAt,
      endAt: detail.endAt,
      status: detail.status,
      memo: 'testing-clear-public-contacts',
    },
  });
  expect(eraseResponse.ok(), await eraseResponse.text()).toBeTruthy();

  await page.goto(`/reservations/${reservation.id}`);
  await expect(page.locator('.reservation-detail-main')).toBeVisible();
  await page.getByTestId('public-reservation-edit-link').click();
  await page.getByTestId('public-edit-password-input').fill(reservation.cancelPassword);
  await page.getByTestId('public-edit-verify-button').click();

  const emailInput = page.getByTestId('public-edit-email-input');
  const phoneInput = page.getByTestId('public-edit-phone-input');
  await expect(phoneInput).toHaveAttribute('type', 'tel');
  await expect(phoneInput).toHaveAttribute('inputmode', 'tel');
  await expect(emailInput).toHaveValue('');
  await expect(phoneInput).toHaveValue('');
  await page.getByTestId('public-edit-save-button').click();
  await expect(page.getByText('이메일을 입력해 주세요.')).toBeVisible();
  await expect(page.getByText('전화번호를 입력해 주세요.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}/edit$`));
});

test('public edit closes a true no-op save without sending an update request', async ({ page, e2eData }) => {
  const room = await e2eData.createTestRoom('public-edit-no-op-room');
  const reservation = await e2eData.createTestPublicReservation(room.id, 'public-edit-no-op');
  let updateRequests = 0;
  page.on('request', (requestEvent) => {
    if (
      requestEvent.method() === 'PUT'
      && requestEvent.url().includes(`/api/public/reservations/${reservation.id}`)
    ) updateRequests += 1;
  });

  await page.goto(`/reservations/${reservation.id}`);
  await page.getByTestId('public-reservation-edit-link').click();
  await page.getByTestId('public-edit-password-input').fill(reservation.cancelPassword);
  await page.getByTestId('public-edit-verify-button').click();
  await expect(page.getByTestId('public-edit-save-button')).toBeVisible();
  await page.getByTestId('public-edit-save-button').click();

  await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}$`));
  expect(updateRequests).toBe(0);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('public edit replaces an inactive current room without getting stuck loading', async ({ page, request, e2eData }) => {
  const inactiveRoom = await e2eData.createTestRoom('public-edit-inactive-current');
  const replacementRoom = await e2eData.createTestRoom('public-edit-active-replacement');
  const reservation = await e2eData.createTestPublicReservation(inactiveRoom.id, 'public-edit-inactive-room');
  await loginByApi(request);
  await e2eData.setTestRoomEnabled(inactiveRoom.id, false);

  await page.goto(`/reservations/${reservation.id}/edit`);
  await page.getByTestId('public-edit-password-input').fill(reservation.cancelPassword);
  await page.getByTestId('public-edit-verify-button').click();

  const roomSelect = page.getByTestId('public-edit-room-select');
  await expect(roomSelect).toBeVisible();
  await expect(roomSelect).toHaveValue(inactiveRoom.id);
  await expect(roomSelect.locator(`option[value="${inactiveRoom.id}"]`)).toHaveAttribute('disabled', '');
  await expect(page.getByText('현재 공간은 예약 대상에서 제외되었습니다. 수정하려면 다른 공간을 선택해 주세요.')).toBeVisible();
  await expect(page.getByTestId('public-edit-save-button')).toBeDisabled();

  await roomSelect.selectOption(replacementRoom.id);
  await expect(page.getByTestId('public-edit-save-button')).toBeEnabled();
  await page.getByTestId('public-edit-save-button').click();

  await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}$`));
  await expect(page.locator('.reservation-detail-main')).toContainText(replacementRoom.name);
  await expect(page.getByText('현재 공간은 예약 대상에서 제외되었습니다. 수정하려면 다른 공간을 선택해 주세요.')).toHaveCount(0);
  await expect(page.getByTestId('public-edit-success-toast')).toContainText('승인 대기');
});

test('public can edit a CONFIRMED status reservation and it returns to REQUESTED status', async ({ page, request, e2eData }) => {
  const originalSettings = await getSettingsByApi(request);
  await updateSettingsByApi(request, {
    ...originalSettings,
    reservationEnabled: true,
    reservationDisabledMessage: originalSettings.reservationDisabledMessage || 'Reservation is currently disabled.',
  });
  const room = await e2eData.createTestRoom('public-edit-room');
  const createTime = nextWeekdayReservationLocalInputs({ daysAhead: 28, startHour: 10, endHour: 11 });
  const editTime = nextWeekdayReservationLocalInputs({ daysAhead: 28, startHour: 12, endHour: 13 });
  const reservation = await e2eData.createTestPublicReservation(room.id, 'public-edit-approved', {
    startAt: `${createTime.startAt}:00+09:00`,
    endAt: `${createTime.endAt}:00+09:00`,
    cancelPassword: 'testing-public-edit-password',
  });
  await approveReservationByApi(request, reservation.id, 'testing-approve-public-edit');
  const editedPurpose = e2eData.name('reservation-public-edit-updated');
  const editedName = e2eData.name('public-edit-applicant-updated');
  const editedEmail = `${e2eData.name('public-edit-email-updated')}@example.test`;
  const editedPhone = '010-5555-6666';

  try {
    await page.goto(`/reservations/${reservation.id}`);
    await expect(page.locator('.status-badge')).toContainText('승인');
    await page.getByTestId('public-reservation-edit-link').click();
    await expect(page.getByRole('dialog', { name: '수정 및 취소용 비밀번호 확인' })).toBeVisible();
    await page.getByTestId('public-edit-password-input').fill('wrong-password');
    await page.getByTestId('public-edit-verify-button').click();
    await expect(page.getByRole('alert')).toContainText('수정 및 취소용 비밀번호가 일치하지 않습니다');
    await page.getByTestId('public-edit-password-input').fill(reservation.cancelPassword);
    await page.getByTestId('public-edit-verify-button').click();
    await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}/edit$`));
    await expect(page.getByRole('button', { name: '이전으로', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '상세로', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '취소', exact: true })).toBeVisible();
    await expectTestIdsInDomOrder(page, [
      'public-edit-purpose-input',
      'public-edit-room-select',
      'public-edit-date-input',
      'public-edit-start-input',
      'public-edit-end-input',
      'public-edit-applicant-name-input',
      'public-edit-phone-input',
      'public-edit-email-input',
      'public-edit-status-input',
    ]);
    await expectTestIdPairsOnSameRow(page, [
      ['public-edit-room-select', 'public-edit-date-input'],
      ['public-edit-start-input', 'public-edit-end-input'],
      ['public-edit-applicant-name-input', 'public-edit-phone-input'],
      ['public-edit-email-input', 'public-edit-status-input'],
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390);
    await expect(page.getByTestId('public-edit-status-input')).not.toBeEditable();
    await expect(page.getByTestId('public-edit-save-button').locator('svg')).toHaveCount(0);
    await expect(page.getByTestId('public-edit-save-button')).toHaveText('수정 저장');
    await expect(page.getByTestId('public-edit-start-input').locator('option[value="09:05"]')).toHaveCount(1);
    await expect(page.getByTestId('public-edit-purpose-input')).toHaveValue(reservation.purpose || '');
    await expect(page.getByTestId('public-edit-email-input')).toHaveValue(reservation.applicantEmail);
    await expect(page.getByTestId('public-edit-phone-input')).toHaveAttribute('type', 'tel');
    await expect(page.getByTestId('public-edit-phone-input')).toHaveAttribute('inputmode', 'tel');

    const statusTransitionResponse = page.waitForResponse((response) =>
      response.url().includes(`/api/public/reservations/${reservation.id}`)
      && response.request().method() === 'PUT',
    );
    await page.getByTestId('public-edit-save-button').click();
    await statusTransitionResponse;
    await expect(page.getByRole('status')).toContainText('다시 승인 대기로 변경되었습니다');
    await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}$`));
    await expect(page.locator('.status-badge')).toHaveText('승인 대기');

    await page.getByTestId('public-reservation-edit-link').click();
    await page.getByTestId('public-edit-password-input').fill(reservation.cancelPassword);
    await page.getByTestId('public-edit-verify-button').click();

    await page.getByTestId('public-edit-purpose-input').fill(editedPurpose);
    await page.getByTestId('public-edit-applicant-name-input').fill(editedName);
    await page.getByTestId('public-edit-email-input').fill(editedEmail);
    await page.getByTestId('public-edit-phone-input').fill(editedPhone);
    await page.getByTestId('public-edit-date-input').fill(editTime.date);
    await page.getByTestId('public-edit-start-input').selectOption(editTime.startAt.slice(11, 16));
    await page.getByTestId('public-edit-end-input').selectOption(editTime.endAt.slice(11, 16));
    await page.getByTestId('public-edit-save-button').click();

    await expect(page.getByRole('status')).toContainText('승인 대기 상태를 유지합니다');
    await expect(page).toHaveURL(new RegExp(`/reservations/${reservation.id}$`));
    await expect(page.locator('.status-badge')).toContainText('승인 대기');
    await expect(page.locator('.reservation-detail-main')).toContainText(editedPurpose);
  } finally {
    const latestSettings = await getSettingsByApi(request);
    await updateSettingsByApi(request, { ...originalSettings, version: latestSettings.version });
  }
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
