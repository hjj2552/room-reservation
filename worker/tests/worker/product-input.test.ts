import { describe, expect, it } from "vitest";
import { normalizeDays, optionalString, optionalTrimmedString, parseInstant } from "../../src/core/domain";
import {
  parseAdminReservation,
  parseAvailability,
  parseHistoryList,
  parsePublicReservation,
  parseRecurrenceCreate,
  parseRecurrencePreview,
  parseRecurrenceList,
  parseReservationFilter,
  parseReservationList,
  parseReservationTimetable,
  parseRoomList,
  parseSaveRoom,
  parseSaveRoomOrder,
  parseSaveTag,
  parseTagList,
  parseUpdateSettings,
} from "../../src/http/product-input";

const ROOM_ID = "11111111-1111-4111-8111-111111111111";

describe("search field validation", () => {
  const cases = [
    { parse: parseRoomList, fields: ["name", "location", "description"], unsupported: "purpose" },
    { parse: parseReservationList, fields: ["purpose", "applicantName", "applicantEmail", "applicantPhone", "memo"], unsupported: "roomName" },
    { parse: parseHistoryList, fields: ["purpose", "applicantName", "applicantEmail", "applicantPhone", "roomName", "actor", "memo"], unsupported: "tagName" },
    { parse: parseRecurrenceList, fields: ["purpose", "applicantName", "roomName", "tagName"], unsupported: "applicantEmail" },
  ];
  for (const { parse, fields, unsupported } of cases) {
    it(`validates fields for ${parse.name} even with an empty keyword`, () => {
      expect(parse(new URLSearchParams()).searchField).toBeUndefined();
      for (const searchField of ["all", ...fields]) {
        expect(parse(new URLSearchParams({ searchField, keyword: "   " }))).toMatchObject({ searchField, keyword: undefined });
      }
      for (const searchField of [unsupported, "ALL", "purpose) OR TRUE --"]) {
        expect(() => parse(new URLSearchParams({ searchField })))
          .toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
      }
    });
  }
});

function publicBody(overrides: Record<string, unknown> = {}) {
  return {
    roomId: ROOM_ID,
    applicantName: "Applicant",
    applicantEmail: "applicant@example.test",
    applicantPhone: "010-0000-0000",
    purpose: "Purpose",
    startAt: "2026-08-03T10:00:00+09:00",
    endAt: "2026-08-03T11:00:00+09:00",
    cancelPassword: "Aa1!",
    ...overrides,
  };
}

describe("typed HTTP product input", () => {
  it.each(["applicantName", "applicantEmail", "purpose", "cancelPassword"])("rejects NUL in public %s", field => {
    expect(() => parsePublicReservation(publicBody({ [field]: "testing-Aa1!\0@example.test" })))
      .toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("rejects NUL across shared text and search boundaries without stripping allowed characters", () => {
    for (const parse of [parseRoomList, parseTagList, parseReservationList, parseHistoryList, parseRecurrenceList, parseReservationFilter]) {
      expect(() => parse(new URLSearchParams({ keyword: "검색\0어" })))
        .toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
      expect(parse(new URLSearchParams({ keyword: " 검색\n어 " })).keyword).toBe("검색\n어");
    }
    for (const parse of [optionalString, optionalTrimmedString]) {
      expect(() => parse({ text: "내용\0" }, "text", 100)).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
      expect(parse({ text: "내용\n줄" }, "text", 100)).toBe("내용\n줄");
    }
    expect(() => parseSaveTag({ name: "태그\0", color: "#123456" })).toThrow();
    expect(() => parseAdminReservation({ ...publicBody(), status: "REQUESTED", memo: "메모\0" })).toThrow();
  });

  it.each([".000001", ".000000001", ".001", ".1"])("rejects nonzero reservation fraction %s before Date truncates it", fraction => {
    for (const field of ["startAt", "endAt"]) {
      const payload = publicBody({ [field]: `2026-08-03T10:00:00${fraction}+09:00` });
      expect(() => parsePublicReservation(payload)).toThrowError(expect.objectContaining({ code: "INVALID_SLOT_UNIT" }));
      expect(() => parseAvailability(new URLSearchParams(payload))).toThrowError(expect.objectContaining({ code: "INVALID_SLOT_UNIT" }));
    }
  });

  it("accepts semantically zero reservation fractions and preserves precise generic query timestamps", () => {
    for (const fraction of ["", ".0", ".000", ".000000000"]) {
      expect(() => parsePublicReservation(publicBody({ startAt: `2026-08-03T01:00:00${fraction}Z` }))).not.toThrow();
    }
    expect(() => parseInstant("2026-08-03T23:59:59.999999+09:00")).not.toThrow();
  });

  it("bounds timetable queries to one Seoul day or one room's seven days without pagination", () => {
    expect(parseReservationTimetable(new URLSearchParams({ view: "date", date: "2026-12-31", size: "1", page: "9" })))
      .toMatchObject({ from: "2026-12-31T00:00:00+09:00", to: "2026-12-31T23:59:59.999999+09:00" });
    const week = parseReservationTimetable(new URLSearchParams({
      view: "room", date: "2026-12-28", roomId: ROOM_ID,
      from: "2000-01-01T00:00:00Z", to: "2099-01-01T00:00:00Z",
      status: "CANCELLED", excludeCancelled: "true", keyword: "010-1234",
    }));
    expect(week).toMatchObject({
      from: "2026-12-28T00:00:00+09:00", to: "2027-01-03T23:59:59.999999+09:00",
      roomId: ROOM_ID, status: "CANCELLED", excludeCancelled: true, phoneKeyword: "0101234",
    });
    expect(week).not.toHaveProperty("size");
    expect(week).not.toHaveProperty("offset");
    expect(parseReservationList(new URLSearchParams("size=500&page=1")))
      .toMatchObject({ size: 100, page: 1, offset: 100 });
  });

  it.each([
    "", "view=date", "date=2026-07-13", "view=all&date=2026-07-13",
    "view=date&date=2026-02-30", "view=date&date=2026-07-13T00:00:00Z",
    "view=room&date=2026-07-13", "view=room&date=2026-07-13&roomId=bad",
    "view=date&date=2026-07-13&status=BAD", "view=date&date=2026-07-13&excludeCancelled=maybe",
    "view=room&date=9999-12-31&roomId=11111111-1111-4111-8111-111111111111",
  ])("rejects invalid or unbounded timetable query %s", (query) => {
    expect(() => parseReservationTimetable(new URLSearchParams(query)))
      .toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("normalizes room names while preserving internal whitespace and validation", () => {
    const room = {
      location: "Building A",
      capacity: 10,
      description: "Room description",
      enabled: true,
    };

    expect(parseSaveRoom({ ...room, name: " \t공간  A\r\n " }).name).toBe("공간  A");
    const maxName = "가".repeat(100);
    expect(parseSaveRoom({ ...room, name: ` ${maxName} ` }).name).toBe(maxName);
    expect(() => parseSaveRoom({ ...room, name: " \t\r\n " })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
    expect(() => parseSaveRoom({ ...room, name: "a".repeat(101) })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("normalizes weekdays without mutating input and sorts them Monday through Sunday", () => {
    const mixedDays = ["THU", "TUE", "WED"];
    const duplicateDays = ["THU", "TUE", "THU", "WED"];
    const normalizedNames = ["thursday", "tuesday", "Wednesday"];

    expect(normalizeDays(mixedDays)).toEqual(["TUE", "WED", "THU"]);
    expect(normalizeDays(duplicateDays)).toEqual(["TUE", "WED", "THU"]);
    expect(normalizeDays(normalizedNames)).toEqual(["TUE", "WED", "THU"]);
    expect(mixedDays).toEqual(["THU", "TUE", "WED"]);
    expect(duplicateDays).toEqual(["THU", "TUE", "THU", "WED"]);
    expect(normalizedNames).toEqual(["thursday", "tuesday", "Wednesday"]);
    expect(() => normalizeDays(["THU", "FUNDAY"])).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("builds typed reservation commands before service invocation", () => {
    expect(parsePublicReservation(publicBody())).toEqual({
      reservation: {
        roomId: ROOM_ID,
        applicantName: "Applicant",
        applicantEmail: "applicant@example.test",
        applicantPhone: "01000000000",
        purpose: "Purpose",
        startAt: "2026-08-03T10:00:00+09:00",
        endAt: "2026-08-03T11:00:00+09:00",
      },
      password: "Aa1!",
    });
  });

  it.each([
    ["missing field", { applicantName: undefined }],
    ["invalid UUID", { roomId: "not-a-uuid" }],
    ["nonexistent date", { startAt: "2026-02-30T10:00:00+09:00" }],
    ["invalid password", { cancelPassword: "한글1!" }],
  ])("rejects %s at the HTTP input boundary", (_label, override) => {
    expect(() => parsePublicReservation(publicBody(override))).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("rejects invalid reservation enum before service invocation", () => {
    expect(() => parseAdminReservation({ ...publicBody(), status: "UNKNOWN" })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("keeps public visibility out of commands and parses admin visibility explicitly", () => {
    expect(parsePublicReservation(publicBody({ showApplicantName: true }))).toEqual(
      parsePublicReservation(publicBody()),
    );
    expect(parseAdminReservation({ ...publicBody(), status: "CONFIRMED" }).reservation.showApplicantName)
      .toBe(false);
    expect(parseAdminReservation({
      ...publicBody(),
      status: "CONFIRMED",
      showApplicantName: true,
    }).reservation.showApplicantName).toBe(true);
    expect(() => parseAdminReservation({
      ...publicBody(),
      status: "CONFIRMED",
      showApplicantName: "true",
    })).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it.each(["applicantEmail", "applicantPhone"])(
    "keeps public %s required for missing, null, empty, and whitespace values",
    (field) => {
      for (const value of [undefined, null, "", "   "]) {
        expect(() => parsePublicReservation(publicBody({ [field]: value }))).toThrowError(
          expect.objectContaining({ code: "VALIDATION_ERROR" }),
        );
      }
    },
  );

  it("normalizes optional admin contacts and preserves validation for supplied values", () => {
    for (const value of [undefined, null, ""]) {
      const command = parseAdminReservation(publicBody({
        applicantEmail: value,
        applicantPhone: value,
        status: "CONFIRMED",
      }));
      expect(command.reservation.applicantEmail).toBeNull();
      expect(command.reservation.applicantPhone).toBeNull();
    }
    expect(parseAdminReservation(publicBody({
      applicantEmail: "  admin@example.test  ",
      applicantPhone: "  010-1234-5678  ",
      status: "CONFIRMED",
    })).reservation).toMatchObject({
      applicantEmail: "admin@example.test",
      applicantPhone: "01012345678",
    });
    expect(() => parseAdminReservation(publicBody({
      applicantEmail: "invalid-email",
      status: "CONFIRMED",
    }))).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("normalizes applicant phones for every reservation input path", () => {
    expect(parsePublicReservation(publicBody({ applicantPhone: "010 1234-5678" })).reservation.applicantPhone)
      .toBe("01012345678");
    expect(parseAdminReservation({
      ...publicBody({ applicantPhone: "010-1234 5678" }),
      status: "CONFIRMED",
    }).reservation.applicantPhone).toBe("01012345678");

    const recurrence = {
      roomId: ROOM_ID,
      startDate: "2026-08-03",
      endDate: "2026-08-10",
      daysOfWeek: ["MON"],
      startTime: "10:00",
      endTime: "11:00",
      applicantPhone: "010-1234 5678",
      conflictPolicy: "FAIL_ALL",
    };
    expect(parseRecurrencePreview(recurrence).applicantPhone).toBe("01012345678");
    expect(parseRecurrenceCreate({
      ...recurrence,
      applicantName: "Applicant",
      purpose: "Purpose",
    }).applicantPhone).toBe("01012345678");
  });

  it.each(["010-12ab-5678", "010.1234.5678", "010+12345678", "---", "   "])(
    "rejects invalid applicant phone %j at the HTTP input boundary",
    (applicantPhone) => {
      expect(() => parsePublicReservation(publicBody({ applicantPhone }))).toThrowError(
        expect.objectContaining({
          code: "VALIDATION_ERROR",
          fieldErrors: [expect.objectContaining({ field: "applicantPhone" })],
        }),
      );
      expect(() => parseAdminReservation({
        ...publicBody({ applicantPhone }),
        status: "CONFIRMED",
      })).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    },
  );

  it("parses and validates pagination and booleans", () => {
    expect(parseRoomList(new URLSearchParams("page=2&size=1000&enabled=true"))).toMatchObject({
      page: 2,
      size: 100,
      offset: 200,
      enabled: true,
      includeDeleted: false,
    });
    expect(() => parseRoomList(new URLSearchParams("page=-1"))).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
    expect(() => parseRoomList(new URLSearchParams("enabled=yes"))).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("validates room order version, array size, UUIDs and duplicates before database casts", () => {
    const secondRoomId = "22222222-2222-4222-8222-222222222222";
    expect(parseSaveRoomOrder({
      orderVersion: 3,
      roomIds: [ROOM_ID, secondRoomId],
    })).toEqual({
      orderVersion: 3,
      roomIds: [ROOM_ID, secondRoomId],
    });
    for (const invalid of [
      { orderVersion: -1, roomIds: [ROOM_ID] },
      { orderVersion: 0, roomIds: "not-an-array" },
      { orderVersion: 0, roomIds: ["not-a-uuid"] },
      { orderVersion: 0, roomIds: [ROOM_ID, ROOM_ID] },
    ]) {
      expect(() => parseSaveRoomOrder(invalid)).toThrowError(
        expect.objectContaining({ code: "VALIDATION_ERROR" }),
      );
    }
  });

  it("rejects invalid query dates and missing availability fields", () => {
    expect(() => parseAvailability(new URLSearchParams(`roomId=${ROOM_ID}`))).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
    expect(() => parseAvailability(new URLSearchParams(
      `roomId=${ROOM_ID}&startAt=2026-02-30T10:00:00%2B09:00&endAt=2026-03-01T11:00:00%2B09:00`,
    ))).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("rejects recurrence time seconds and invalid conflict policy", () => {
    const recurrence = {
      roomId: ROOM_ID,
      startDate: "2026-08-03",
      endDate: "2026-08-10",
      daysOfWeek: ["MON"],
      startTime: "10:00",
      endTime: "11:00",
      applicantPhone: "010-0000-0000",
      conflictPolicy: "FAIL_ALL",
    };
    expect(() => parseRecurrencePreview({ ...recurrence, startTime: "10:00:01" })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
    expect(() => parseRecurrencePreview({ ...recurrence, conflictPolicy: "PARTIAL" })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("allows missing contacts in recurrence preview and create commands", () => {
    const recurrence = {
      roomId: ROOM_ID,
      startDate: "2026-08-03",
      endDate: "2026-08-10",
      daysOfWeek: ["MON"],
      startTime: "10:00",
      endTime: "11:00",
      conflictPolicy: "FAIL_ALL",
    };
    expect(parseRecurrencePreview(recurrence).applicantPhone).toBeNull();
    expect(parseRecurrenceCreate({
      ...recurrence,
      applicantName: "Applicant",
      purpose: "Purpose",
    })).toMatchObject({ applicantEmail: null, applicantPhone: null, showApplicantName: false });
    expect(parseRecurrenceCreate({
      ...recurrence,
      applicantName: "Applicant",
      purpose: "Purpose",
      showApplicantName: true,
    })).toMatchObject({ showApplicantName: true });
  });

  it("rejects settings seconds before the service policy checks", () => {
    const settings = {
      organizationName: "Organization",
      publicNotice: "",
      reservationEnabled: false,
      reservationDisabledMessage: "",
      semesterStartDate: "2026-08-01",
      semesterEndDate: "2026-12-31",
      openTime: "09:00:01",
      closeTime: "18:00",
      specialApprovalStartTime: "09:00",
      specialApprovalEndTime: "18:00",
      slotMinutes: 5,
      availableDaysOfWeek: ["MON"],
      specialApprovalDaysOfWeek: ["MON"],
      minReservationMinutes: 30,
      maxReservationMinutes: 240,
      adminContactEmail: "admin@example.test",
      adminContactPhone: "",
      completionMessage: "",
      version: 0,
    };
    expect(() => parseUpdateSettings(settings)).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("allows special approval to be configured by time without a special weekday", () => {
    expect(parseUpdateSettings({
      organizationName: "Organization",
      publicNotice: "",
      reservationEnabled: true,
      reservationDisabledMessage: "",
      semesterStartDate: "2026-08-01",
      semesterEndDate: "2026-12-31",
      openTime: "09:00",
      closeTime: "21:00",
      specialApprovalStartTime: "18:00",
      specialApprovalEndTime: "21:00",
      slotMinutes: 5,
      availableDaysOfWeek: ["MON"],
      specialApprovalDaysOfWeek: [],
      minReservationMinutes: 30,
      maxReservationMinutes: 240,
      adminContactEmail: "admin@example.test",
      adminContactPhone: "",
      completionMessage: "",
      version: 0,
    }).specialApprovalDaysOfWeek).toEqual([]);
  });

  it("normalizes CSV/list filters without pagination coupling", () => {
    expect(parseReservationFilter(new URLSearchParams(
      `roomId=${ROOM_ID}&status=CONFIRMED&source=ADMIN_MANUAL&excludeCancelled=true&keyword=%20Needle%20`,
    ))).toEqual({
      roomId: ROOM_ID,
      status: "CONFIRMED",
      source: "ADMIN_MANUAL",
      excludeCancelled: true,
      keyword: "needle",
      phoneKeyword: undefined,
      from: undefined,
      to: undefined,
    });
  });

  it("normalizes phone-like reservation keywords without rejecting text search", () => {
    for (const value of ["0101234", "010-1234", "010 1234"]) {
      expect(parseReservationFilter(new URLSearchParams(`keyword=${encodeURIComponent(value)}`))).toMatchObject({
        keyword: value.toLowerCase(),
        phoneKeyword: "0101234",
      });
    }

    expect(parseReservationFilter(new URLSearchParams("keyword=010%2B1234"))).toMatchObject({
      keyword: "010+1234",
      phoneKeyword: undefined,
    });
    expect(parseReservationFilter(new URLSearchParams("keyword=---"))).toMatchObject({
      keyword: "---",
      phoneKeyword: undefined,
    });
    expect(parseReservationFilter(new URLSearchParams("keyword=Memo%20Needle"))).toMatchObject({
      keyword: "memo needle",
      phoneKeyword: undefined,
    });
  });

  it("parses audit keyword and phone search without casting keyword text as a UUID", () => {
    expect(parseHistoryList(new URLSearchParams("keyword=%20Memo%20Needle%20"))).toMatchObject({
      keyword: "memo needle",
      phoneKeyword: undefined,
      reservationId: undefined,
    });
    for (const value of ["0101234", "010-1234", "010 1234"]) {
      expect(parseHistoryList(new URLSearchParams({ keyword: value }))).toMatchObject({
        keyword: value.toLowerCase(),
        phoneKeyword: "0101234",
      });
    }
  });
});
