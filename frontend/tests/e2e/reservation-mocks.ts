import type { Page } from '@playwright/test';
import { publicRequestInputStorageKey } from '../../shared/utils/publicRequestInput';

export const fixedInstant = new Date('2026-07-13T15:45:00Z'); // 2026-07-14 00:45 Asia/Seoul

export const room = {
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

export async function mockReservationApis(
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

export async function fillPublicRequestPanel(page: Page, suffix: string) {
  await page.getByTestId('public-request-purpose-input').fill(`testing-reservation-${suffix}`);
  await page.getByTestId('public-request-applicant-name-input').fill(`testing-applicant-${suffix}`);
  await page.getByTestId('public-request-phone-input').fill('010-1234-5678');
  await page.getByTestId('public-request-email-input').fill(`testing-${suffix}@example.test`);
  await page.getByTestId('public-request-cancel-password-input').fill('Aa1!');
}

export function publicRequestInputForTest(suffix: string) {
  return {
    purpose: `testing-reservation-${suffix}`,
    applicantName: `testing-applicant-${suffix}`,
    applicantEmail: `testing-${suffix}@example.test`,
    applicantPhone: '010-1234-5678',
  };
}

export async function storedPublicRequestInput(page: Page) {
  return page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || 'null'), publicRequestInputStorageKey);
}
