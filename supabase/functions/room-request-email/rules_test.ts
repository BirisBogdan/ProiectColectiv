import { assertEquals } from "jsr:@std/assert@1";
import { planNotification } from "./rules.ts";

const staff = "a0000000-0000-4000-8000-000000000009";

Deno.test("a new pending request is emailed to the faculty", () => {
  assertEquals(planNotification({ status: "pending", decided_by: null, notified_status: null }), { send: "faculty" });
});

Deno.test("the faculty is emailed once: a second call for the same pending request sends nothing", () => {
  assertEquals(planNotification({ status: "pending", decided_by: null, notified_status: "pending" }), {
    skip: "already_notified",
  });
});

for (const status of ["approved", "rejected", "cancelled"] as const) {
  Deno.test(`the ${status} decision of staff is emailed to the student`, () => {
    assertEquals(planNotification({ status, decided_by: staff, notified_status: "pending" }), {
      send: "student",
      status,
    });
  });

  Deno.test(`a second call for the same ${status} status sends nothing`, () => {
    assertEquals(planNotification({ status, decided_by: staff, notified_status: status }), {
      skip: "already_notified",
    });
  });
}

Deno.test("taking back an approval is a new change of status, so it is emailed again", () => {
  assertEquals(planNotification({ status: "cancelled", decided_by: staff, notified_status: "approved" }), {
    send: "student",
    status: "cancelled",
  });
});

Deno.test("the student's own cancellation sends nothing", () => {
  assertEquals(planNotification({ status: "cancelled", decided_by: null, notified_status: null }), {
    skip: "not_decided_by_staff",
  });
});

Deno.test("a status that is not stored sends nothing", () => {
  assertEquals(planNotification({ status: "expired", decided_by: null, notified_status: null }), {
    skip: "unknown_status",
  });
});
