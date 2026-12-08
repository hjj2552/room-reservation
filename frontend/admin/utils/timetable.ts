import { timetableDateValue } from '../../shared/utils/timetable';

export function timetableReservationUrl({ startAt, roomId }: { startAt: string; roomId: string }) {
  const params = new URLSearchParams({
    view: 'date',
    date: timetableDateValue(startAt),
    roomId,
  });
  return `/admin/timetable?${params.toString()}`;
}

export function timetableDuplicateReservationUrl(reservationId: string, roomView: boolean) {
  const params = new URLSearchParams({
    duplicateReservationId: reservationId,
    ...(roomView ? { view: 'room' } : {}),
  });
  return `/admin/timetable?${params.toString()}`;
}
