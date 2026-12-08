import { AdminPageState, AdminPageTitle } from '../components/AdminPageTitle';
import { CalendarDays, Check, Copy, PenLine, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { ReservationHistory } from '../../shared/api/types';
import { ApiError, errorMessage } from '../../shared/api/http';
import { ReservationToast } from '../../shared/components/ReservationToast';
import { ModalDialog } from '../../shared/components/ModalDialog';
import { ReservationDetailView, reservationCoreSections } from '../../shared/components/ReservationDetailView';
import { ErrorState, LoadingState } from '../../shared/components/StateViews';
import {
  useDeleteReservation,
  useReservation,
  useReservationAction,
  useReservationHistories,
} from '../hooks/useReservations';
import { useSettings } from '../hooks/useSettings';
import { formatDateTime } from '../../shared/utils/date';
import { historyActionLabel, statusLabels } from '../../shared/utils/labels';
import { timetableDuplicateReservationUrl, timetableReservationUrl } from '../utils/timetable';
import { reservationScheduleState, toServiceDateTimeLocal } from '../../shared/utils/reservationTime';

export function AdminReservationDetailPage() {
  const { reservationId = '' } = useParams();
  return <ReservationDetail key={reservationId} reservationId={reservationId} />;
}

function ReservationDetail({ reservationId }: { reservationId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const reservation = useReservation(reservationId);
  const histories = useReservationHistories(reservationId, { enabled: Boolean(reservation.data) });
  const approve = useReservationAction(reservationId, 'approve');
  const cancel = useReservationAction(reservationId, 'cancel');
  const deleteReservation = useDeleteReservation(reservationId);
  const settings = useSettings();
  const [memo, setMemo] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [selectedAction, setSelectedAction] = useState<'approve' | 'cancel' | null>(null);
  const [reasons, setReasons] = useState({ approve: '', cancel: '' });
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [specialApproval, setSpecialApproval] = useState(false);
  const [completionToast, setCompletionToast] = useState<{ message: string } | null>(null);
  const submitting = useRef(false);
  const actionPending = checkingApproval || approve.isPending || cancel.isPending;
  const [approvalPolicyError, setApprovalPolicyError] = useState('');

  function performAction(action: 'approve' | 'cancel') {
    if (submitting.current || actionPending || approvalPolicyError) return;
    if (!reservation.data || reservation.data.status === 'CANCELLED'
      || (action === 'approve' && reservation.data.status === 'CONFIRMED')) return;
    submitting.current = true;
    const mutation = action === 'approve' ? approve : cancel;
    mutation.mutate(reasons[action] || undefined, {
      onSuccess: () => {
        setReasons(current => ({ ...current, [action]: '' }));
        setSelectedAction(null);
        setCompletionToast({ message: action === 'approve' ? '예약이 승인되었습니다.' : '예약이 취소되었습니다.' });
      },
      onSettled: () => { submitting.current = false; },
    });
  }

  function performDelete() {
    deleteReservation.mutate(memo || undefined, {
      onSuccess: () => {
        setShowDeleteModal(false);
        navigate(`/admin/audit?reservationId=${reservationId}&action=DELETED`);
      },
    });
  }

  if (reservation.isLoading) return <AdminPageState title="예약 상세"><LoadingState /></AdminPageState>;
  if (reservation.isError && isReservationNotFound(reservation.error)) {
    return <DeletedReservationState reservationId={reservationId} />;
  }
  if (reservation.isError) return <AdminPageState title="예약 상세"><ErrorState error={reservation.error} /></AdminPageState>;
  if (!reservation.data) return null;

  const detail = reservation.data;
  const isCancelled = detail.status === 'CANCELLED';
  async function selectAction(action: 'approve' | 'cancel') {
    if (actionPending) return;
    approve.reset();
    cancel.reset();
    setApprovalPolicyError('');
    setSpecialApproval(false);
    setSelectedAction(action);
    if (action !== 'approve') return;
    setCheckingApproval(true);
    try {
      const latestSettings = await settings.refetch();
      if (!latestSettings.data || latestSettings.error) {
        setApprovalPolicyError('최신 운영 설정을 불러오지 못했습니다. 다시 시도해 주세요.');
        return;
      }
      setSpecialApproval(reservationScheduleState(
        toServiceDateTimeLocal(detail.startAt),
        toServiceDateTimeLocal(detail.endAt),
        latestSettings.data,
      ) === 'special-approval');
    } finally {
      setCheckingApproval(false);
    }
  }
  const coreSections = reservationCoreSections({
    room: detail.room,
    startAt: detail.startAt,
    endAt: detail.endAt,
    applicantName: detail.applicantName,
    applicantEmail: detail.applicantEmail,
    applicantPhone: detail.applicantPhone,
    purpose: <span data-testid="reservation-purpose">{detail.purpose}</span>,
    publicVisibility: {
      showApplicantName: detail.showApplicantName,
    },
  });
  if (detail.series) {
    coreSections.push({
      title: '반복 예약',
      fields: [
        {
          label: '태그',
          value: detail.series.label ? (
            <span
              className="series-chip"
              style={detail.series.color ? { borderColor: detail.series.color, color: detail.series.color } : undefined}
            >
              {detail.series.label}
            </span>
          ) : '-',
        },
        { label: '수정 여부', value: detail.recurrenceException ? '개별 수정됨' : '수정 없음' },
        {
          label: '반복 예약 상세',
          value: (
            <Link className="text-link" to={`/admin/recurrences/${detail.series.id}`}>
              상세 보기
            </Link>
          ),
        },
      ],
    });
  }

  return (
    <section className="page-section" aria-labelledby="reservation-detail-title">
      <div className="page-header reservation-detail-page-header">
        <div>
          <AdminPageTitle id="reservation-detail-title">예약 상세</AdminPageTitle>
        </div>
        <div className="header-actions reservation-navigation-actions" aria-label="예약 상세 이동">
          <Link
            className="secondary-button"
            to={timetableReservationUrl({ startAt: detail.startAt, roomId: detail.room.id })}
            data-testid="reservation-detail-timetable-link"
          >
            <CalendarDays size={16} aria-hidden="true" />
            시간표에서 보기
          </Link>
        </div>
      </div>

      <div className="detail-grid reservation-detail-grid admin-reservation-detail-stack">
        <ReservationDetailView
          status={detail.status}
          sections={coreSections}
        />

        <section className="panel reservation-action-panel" aria-labelledby="actions-title">
          <div>
            <h2 id="actions-title">상태 처리</h2>
          </div>
          {selectedAction ? (
            <form className="form-stack" data-testid="reservation-status-form" onSubmit={(event) => {
              event.preventDefault();
              performAction(selectedAction);
            }}>
              <h3>{selectedAction === 'approve' ? '예약 승인' : '예약 취소'}</h3>
              <p data-testid="reservation-status-transition">
                {statusLabels[detail.status]} → {selectedAction === 'approve' ? '승인' : '취소'}
              </p>
              {specialApproval ? <p className="muted">이 예약은 특별 허가 시간 또는 요일에 해당합니다. 이용 가능 여부를 확인한 뒤 승인해 주세요.</p> : null}
              <label>
                {selectedAction === 'approve' ? '승인 사유' : '취소 사유'}
                <textarea
                  key={selectedAction}
                  autoFocus
                  value={reasons[selectedAction]}
                  onChange={(event) => setReasons(current => ({ ...current, [selectedAction]: event.target.value }))}
                  disabled={actionPending}
                  maxLength={1000}
                  rows={4}
                />
              </label>
              {approve.isError ? <div className="inline-error" role="alert">{errorMessage(approve.error)}</div> : null}
              {approvalPolicyError ? <div className="inline-error" role="alert">{approvalPolicyError}</div> : null}
              {cancel.isError ? <div className="inline-error" role="alert">{errorMessage(cancel.error)}</div> : null}
              <div className="button-row">
                <button type="button" className="secondary-button" disabled={actionPending} onClick={() => setSelectedAction(null)}>돌아가기</button>
                <button type="submit" className={selectedAction === 'approve' ? 'primary-button' : 'danger-button'}
                  disabled={actionPending || Boolean(approvalPolicyError)
                    || isCancelled || (selectedAction === 'approve' && detail.status === 'CONFIRMED')}>
                  확인
                </button>
              </div>
            </form>
          ) : (
            <div className="reservation-primary-actions" data-testid="reservation-primary-actions">
              <div className="button-row" aria-label="주요 상태 처리">
                <button
                  type="button"
                  onClick={() => void selectAction('approve')}
                  className="primary-button"
                  disabled={approve.isPending || settings.isFetching || detail.status === 'CONFIRMED' || isCancelled}
                >
                  <Check size={16} aria-hidden="true" />
                  승인
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={cancel.isPending || isCancelled}
                  onClick={() => void selectAction('cancel')}
                >
                  <X size={16} aria-hidden="true" />
                  예약 취소
                </button>
              </div>
              <div className="button-row reservation-management-actions" aria-label="예약 관리">
                <Link
                  className="secondary-button reservation-edit-action"
                  data-testid="reservation-edit-link"
                  to={`/admin/reservations/${detail.id}/edit`}
                >
                  <PenLine size={16} aria-hidden="true" />
                  수정
                </Link>
                <Link
                  className="secondary-button reservation-edit-action"
                  data-testid="reservation-duplicate-link"
                  to={timetableDuplicateReservationUrl(detail.id, location.state?.timetableView === 'room')}
                >
                  <Copy size={16} aria-hidden="true" />
                  복제
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="panel" aria-labelledby="history-title">
        <h2 id="history-title">감사 이력</h2>
        {histories.isLoading ? <LoadingState message="감사 이력을 불러오는 중입니다." /> : null}
        {histories.isError ? <ErrorState error={histories.error} /> : null}
        {histories.data?.length ? (
          <ol className="timeline">
            {histories.data.map((history) => {
              const diffItems = updatedHistoryDiffs(history);

              return (
              <li key={history.id}>
                <strong>{historyActionLabel(history.action)}</strong>
                <span>
                  {history.beforeStatus ? statusLabels[history.beforeStatus] : '-'} →{' '}
                  {history.afterStatus ? statusLabels[history.afterStatus] : '-'}
                </span>
                <span className="muted">{formatDateTime(history.createdAt)} / {history.actorId}</span>
                {diffItems.length ? (
                  <dl className="timeline-diff" aria-label="수정된 필드">
                    {diffItems.map((item) => (
                      <div className="timeline-diff-row" key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>
                          <span className="timeline-diff-value">{item.before}</span>
                          <span className="timeline-diff-arrow" aria-hidden="true">→</span>
                          <span className="timeline-diff-value">{item.after}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {history.memo ? (
                  <p className="timeline-memo processing-memo">
                    <span className="timeline-memo-label">처리 메모:</span> {history.memo}
                  </p>
                ) : null}
              </li>
              );
            })}
          </ol>
        ) : null}
      </section>

      <div className="reservation-delete-action">
        <button
          type="button"
          className="danger-button"
          disabled={deleteReservation.isPending}
          onClick={() => setShowDeleteModal(true)}
          data-testid="reservation-delete-button"
        >
          <Trash2 size={16} aria-hidden="true" />
          예약 삭제
        </button>
        {deleteReservation.isError ? <div className="inline-error" role="alert">{errorMessage(deleteReservation.error)}</div> : null}
      </div>

      {showDeleteModal ? (
        <ModalDialog
          title="예약을 영구 삭제할까요?"
          titleId="reservation-delete-modal-title"
          ariaDescribedBy="reservation-delete-modal-description"
          className="reservation-delete-modal"
          onClose={() => setShowDeleteModal(false)}
          closeDisabled={deleteReservation.isPending}
          testId="reservation-delete-modal"
        >
          <p id="reservation-delete-modal-description" className="danger-copy">
            삭제하면 이 예약의 상세 정보는 더 이상 조회할 수 없습니다. 감사 로그에는 삭제 기록과 처리 메모가 남습니다.
          </p>
          <label>
            처리 메모
            <textarea value={memo} onChange={(event) => setMemo(event.target.value)} rows={4} disabled={deleteReservation.isPending} />
          </label>
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={() => setShowDeleteModal(false)} autoFocus>
              돌아가기
            </button>
            <button
              type="button"
              className="danger-button"
              disabled={deleteReservation.isPending}
              onClick={performDelete}
              data-testid="reservation-delete-confirm-button"
            >
              <Trash2 size={16} aria-hidden="true" />
              {deleteReservation.isPending ? '삭제 중...' : '예약 삭제'}
            </button>
          </div>
        </ModalDialog>
      ) : null}
      <ReservationToast toast={completionToast} onClose={setCompletionToast} testId="admin-reservation-success-toast" />
    </section>
  );
}

function isReservationNotFound(error: unknown) {
  return error instanceof ApiError && error.status === 404;
}

interface TimelineDiffItem {
  label: string;
  before: string;
  after: string;
}

function updatedHistoryDiffs(history: ReservationHistory): TimelineDiffItem[] {
  if (history.action !== 'UPDATED' || !hasBeforeSnapshot(history)) {
    return [];
  }

  const items: TimelineDiffItem[] = [];
  appendDiff(items, '공간', history.beforeReservationRoomName, history.reservationRoomName);
  appendDiff(items, '신청자 이름', history.beforeReservationApplicantName, history.reservationApplicantName);
  appendDiff(items, '전화번호', history.beforeReservationApplicantPhone, history.reservationApplicantPhone);
  appendDiff(items, '이메일', history.beforeReservationApplicantEmail, history.reservationApplicantEmail);
  appendDiff(
    items,
    '신청자 이름 보이기',
    visibilityLabel(history.beforeReservationShowApplicantName),
    visibilityLabel(history.reservationShowApplicantName),
  );
  appendDiff(items, '예약 목적', history.beforeReservationPurpose, history.reservationPurpose);
  appendDiff(items, '시작 시간', formatOptionalDateTime(history.beforeReservationStartAt), formatOptionalDateTime(history.reservationStartAt));
  appendDiff(items, '종료 시간', formatOptionalDateTime(history.beforeReservationEndAt), formatOptionalDateTime(history.reservationEndAt));
  return items;
}

function hasBeforeSnapshot(history: ReservationHistory) {
  return Boolean(
    history.beforeReservationRoomName
      || history.beforeReservationPurpose
      || history.beforeReservationStartAt
      || history.beforeReservationEndAt
      || history.beforeReservationApplicantName
      || history.beforeReservationApplicantEmail
      || history.beforeReservationApplicantPhone
      || history.beforeReservationShowApplicantName !== null
  );
}

function visibilityLabel(value: boolean | null | undefined) {
  if (value === null || value === undefined) return null;
  return value ? '보이기' : '숨기기';
}

function appendDiff(items: TimelineDiffItem[], label: string, before: string | null | undefined, after: string | null | undefined) {
  const beforeValue = displayValue(before);
  const afterValue = displayValue(after);
  if (beforeValue === afterValue) {
    return;
  }
  items.push({ label, before: beforeValue, after: afterValue });
}

function formatOptionalDateTime(value: string | null | undefined) {
  return value ? formatDateTime(value) : null;
}

function displayValue(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : '-';
}

function DeletedReservationState({ reservationId }: { reservationId: string }) {
  const navigate = useNavigate();

  return (
    <section className="page-section narrow" aria-labelledby="deleted-reservation-title">
      <div className="state-box error">
        <AdminPageTitle id="deleted-reservation-title">삭제된 예약입니다</AdminPageTitle>
        <p>이 예약은 이미 삭제되어 상세 정보를 볼 수 없습니다. 감사 로그에서 삭제 기록은 계속 확인할 수 있습니다.</p>
        <div className="button-row">
          <button type="button" className="ghost-button" onClick={() => navigate(-1)}>
            이전 페이지로 돌아가기
          </button>
          <Link className="secondary-button" to="/admin/reservations">
            예약 목록으로 돌아가기
          </Link>
          <Link className="secondary-button" to={`/admin/audit?reservationId=${reservationId}`}>
            감사 로그로 이동
          </Link>
        </div>
      </div>
    </section>
  );
}
