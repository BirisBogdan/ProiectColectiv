"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { postAnnouncement } from "@/features/dorm/backend";
import { BODY_MAX, TITLE_MAX, TITLE_MIN } from "@/features/dorm/mock/announcements";
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_DURATIONS,
  type AnnouncementCategory,
  type AnnouncementDuration,
  type MyDorm,
  type PostAnnouncementError,
} from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

export interface AnnouncementFormValues {
  category: AnnouncementCategory | null;
  wholeDorm: boolean;
  title: string;
  body: string;
  durationDays: AnnouncementDuration;
  isOfficial: boolean;
}

export type AnnouncementFormErrors = Partial<
  Record<"category" | "titleShort" | "titleLong" | "bodyLong", true>
>;

/** What is wrong with the form, field by field; an empty object means it can be sent. */
export function validateAnnouncement(values: AnnouncementFormValues): AnnouncementFormErrors {
  const errors: AnnouncementFormErrors = {};
  const title = values.title.trim();
  if (!values.category) errors.category = true;
  if (title.length < TITLE_MIN) errors.titleShort = true;
  if (title.length > TITLE_MAX) errors.titleLong = true;
  if (values.body.trim().length > BODY_MAX) errors.bodyLong = true;
  return errors;
}

const TOUCH = "min-h-11";
const CHOICE = `flex ${TOUCH} cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-sm has-checked:border-fg-subtle has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg`;

export function AnnouncementForm({ dorm }: { dorm: MyDorm }) {
  const t = useMessages();
  const router = useRouter();
  const id = useId();
  const [values, setValues] = useState<AnnouncementFormValues>({
    category: null,
    wholeDorm: false,
    title: "",
    body: "",
    durationDays: 3,
    isOfficial: false,
  });
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PostAnnouncementError | null>(null);

  const errors = validateAnnouncement(values);
  const show = (key: keyof AnnouncementFormErrors) => touched && errors[key];
  const set = (patch: Partial<AnnouncementFormValues>) =>
    setValues((current) => ({ ...current, ...patch }));

  async function submit() {
    setTouched(true);
    if (Object.keys(errors).length > 0 || !values.category) return;
    setPending(true);
    setError(null);
    const result = await postAnnouncement({
      category: values.category,
      wholeDorm: values.wholeDorm,
      title: values.title,
      body: values.body,
      durationDays: values.durationDays,
      // Only a dorm_admin sees the box; the backend checks it again either way.
      isOfficial: dorm.isDormAdmin && values.isOfficial,
    }).catch(() => ({ ok: false as const, error: "failed" as const }));
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.push("/dorm/announcements?posted=1");
  }

  const titleLength = values.title.trim().length;
  const bodyLength = values.body.trim().length;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="space-y-6"
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">
          {t.dorm.announcements.categoryLabel}
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ANNOUNCEMENT_CATEGORIES.map((category) => (
            <label
              key={category}
              className="flex min-h-14 cursor-pointer items-center justify-center rounded-md border border-line bg-surface px-2 text-center text-sm font-medium transition-colors hover:border-line-strong has-checked:border-fg has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg"
            >
              <input
                type="radio"
                name={`${id}-category`}
                value={category}
                checked={values.category === category}
                onChange={() => set({ category })}
                className="sr-only"
              />
              {t.dorm.announcements.categories[category]}
            </label>
          ))}
        </div>
        {show("category") && (
          <p role="alert" className="error-text">
            {t.dorm.announcements.errors.category}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">{t.dorm.announcements.scopeLabel}</legend>
        <div className="flex flex-wrap gap-2">
          {[false, true].map((wholeDorm) => (
            <label key={String(wholeDorm)} className={CHOICE}>
              <input
                type="radio"
                name={`${id}-scope`}
                checked={values.wholeDorm === wholeDorm}
                onChange={() => set({ wholeDorm })}
                className="accent-fg"
              />
              {wholeDorm
                ? t.dorm.announcements.scopeDorm
                : t.dorm.announcements.scopeMyFloor(t.dorm.home.floor(dorm.room.floor))}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">{t.dorm.announcements.titleLabel}</span>
        <input
          value={values.title}
          onChange={(event) => set({ title: event.target.value })}
          placeholder={t.dorm.announcements.titlePlaceholder}
          aria-invalid={Boolean(show("titleShort") || errors.titleLong)}
          aria-describedby={`${id}-title-count`}
          className={`field ${TOUCH}`}
        />
        <span
          id={`${id}-title-count`}
          className={`block text-xs tabular-nums ${show("titleShort") || errors.titleLong ? "text-busy" : "text-fg-subtle"}`}
        >
          {show("titleShort")
            ? t.dorm.announcements.errors.titleShort(TITLE_MIN)
            : errors.titleLong
              ? t.dorm.announcements.errors.titleLong(TITLE_MAX)
              : t.dorm.announcements.count(titleLength, TITLE_MAX)}
        </span>
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">{t.dorm.announcements.bodyLabel}</span>
        <textarea
          value={values.body}
          onChange={(event) => set({ body: event.target.value })}
          rows={4}
          placeholder={t.dorm.announcements.bodyPlaceholder}
          aria-invalid={Boolean(errors.bodyLong)}
          aria-describedby={`${id}-body-count`}
          className="field h-auto py-2"
        />
        <span
          id={`${id}-body-count`}
          className={`block text-xs tabular-nums ${errors.bodyLong ? "text-busy" : "text-fg-subtle"}`}
        >
          {errors.bodyLong
            ? t.dorm.announcements.errors.bodyLong(BODY_MAX)
            : t.dorm.announcements.count(bodyLength, BODY_MAX)}
        </span>
      </label>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">
          {t.dorm.announcements.durationLabel}
        </legend>
        <div className="flex flex-wrap gap-2">
          {ANNOUNCEMENT_DURATIONS.map((days) => (
            <label key={days} className={CHOICE}>
              <input
                type="radio"
                name={`${id}-duration`}
                checked={values.durationDays === days}
                onChange={() => set({ durationDays: days })}
                className="accent-fg"
              />
              {t.dorm.announcements.duration(days)}
            </label>
          ))}
        </div>
      </fieldset>

      {dorm.isDormAdmin && (
        <label className={`${CHOICE} w-fit py-2`}>
          <input
            type="checkbox"
            checked={values.isOfficial}
            onChange={(event) => set({ isOfficial: event.target.checked })}
            className="accent-fg"
          />
          <span>
            <span className="block font-semibold">{t.dorm.announcements.officialLabel}</span>
            <span className="block text-xs text-fg-subtle">
              {t.dorm.announcements.officialHint}
            </span>
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="error-text">
          {t.dorm.announcements.errors[error]}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className={`btn-primary w-full sm:w-auto ${TOUCH}`}
      >
        {pending ? t.dorm.announcements.submitting : t.dorm.announcements.submit}
      </button>
    </form>
  );
}
