"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { attachReportPhoto, createReport } from "@/features/dorm/backend";
import { resizeImage } from "@/features/dorm/lib/resize-image";
import {
  REPORT_CATEGORIES,
  type CreateReportError,
  type MaintenanceReport,
  type ReportCategory,
} from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

// Same limits as the maintenance_reports checks in TODO-46.
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 1000;
export const LOCATION_MAX = 200;

export interface ReportFormValues {
  category: ReportCategory | null;
  inMyRoom: boolean;
  location: string;
  description: string;
}

export type ReportFormErrors = Partial<
  Record<"category" | "descriptionShort" | "descriptionLong" | "location" | "locationLong", true>
>;

/** What is wrong with the form, field by field; an empty object means it can be sent. */
export function validateReport(values: ReportFormValues): ReportFormErrors {
  const errors: ReportFormErrors = {};
  const description = values.description.trim();
  const location = values.location.trim();
  if (!values.category) errors.category = true;
  if (description.length < DESCRIPTION_MIN) errors.descriptionShort = true;
  if (description.length > DESCRIPTION_MAX) errors.descriptionLong = true;
  if (!values.inMyRoom && !location) errors.location = true;
  if (!values.inMyRoom && location.length > LOCATION_MAX) errors.locationLong = true;
  return errors;
}

const TOUCH = "min-h-11";

type Sent = { report: MaintenanceReport; photo: Blob; retrying: boolean; attached: boolean };

export function ReportForm() {
  const t = useMessages();
  const router = useRouter();
  const id = useId();
  const [values, setValues] = useState<ReportFormValues>({
    category: null,
    inMyRoom: true,
    location: "",
    description: "",
  });
  const [touched, setTouched] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoState, setPhotoState] = useState<"idle" | "preparing" | "unreadable">("idle");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<CreateReportError | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);

  const [inputKey, setInputKey] = useState(0);

  // The preview is a blob: URL; free it when it is replaced or the form goes away.
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const errors = validateReport(values);
  const show = (key: keyof ReportFormErrors) => touched && errors[key];
  const set = (patch: Partial<ReportFormValues>) =>
    setValues((current) => ({ ...current, ...patch }));

  async function pickPhoto(file: File | undefined) {
    setPhoto(null);
    setPreview(null);
    if (!file) return setPhotoState("idle");
    setPhotoState("preparing");
    try {
      const resized = await resizeImage(file);
      setPhoto(resized);
      setPreview(URL.createObjectURL(resized));
      setPhotoState("idle");
    } catch {
      setPhotoState("unreadable");
    }
  }

  async function submit() {
    setTouched(true);
    if (Object.keys(errors).length > 0 || !values.category) return;
    setPending(true);
    setError(null);
    const result = await createReport(
      {
        category: values.category,
        description: values.description,
        inMyRoom: values.inMyRoom,
        location: values.inMyRoom ? null : values.location,
      },
      photo,
    ).catch(() => ({ ok: false as const, error: "failed" as const }));
    setPending(false);
    if (!result.ok) return setError(result.error);
    if (result.data.photoError && photo) {
      // The report is sent; only the photo is missing. Stay here and offer to retry it.
      setSent({ report: result.data.report, photo, retrying: false, attached: false });
    } else {
      router.push("/dorm/reports?sent=1");
    }
  }

  async function retryPhoto() {
    if (!sent) return;
    setSent({ ...sent, retrying: true });
    const result = await attachReportPhoto(sent.report.id, sent.photo).catch(() => ({
      ok: false as const,
    }));
    setSent({ ...sent, retrying: false, attached: result.ok });
  }

  if (sent) {
    return (
      <div className="panel space-y-3 px-4 py-4">
        <p role="status" className="text-sm font-semibold">
          {t.dorm.reports.sent}
        </p>
        {sent.attached ? (
          <p role="status" className="text-sm text-free">
            {t.dorm.reports.photoAttached}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="error-text">
              {t.dorm.reports.photoFailed}
            </p>
            <button
              type="button"
              disabled={sent.retrying}
              onClick={() => void retryPhoto()}
              className={`btn-secondary ${TOUCH}`}
            >
              {sent.retrying ? t.dorm.reports.photoRetrying : t.dorm.reports.photoRetry}
            </button>
          </div>
        )}
        <Link href="/dorm/reports" className="link text-sm">
          {t.dorm.reports.toList}
        </Link>
      </div>
    );
  }

  const descriptionLength = values.description.trim().length;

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
        <legend className="mb-2 text-sm font-semibold">{t.dorm.reports.categoryLabel}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {REPORT_CATEGORIES.map((category) => (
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
              {t.dorm.reports.categories[category]}
            </label>
          ))}
        </div>
        {show("category") && (
          <p role="alert" className="error-text">
            {t.dorm.reports.errors.category}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">{t.dorm.reports.whereLabel}</legend>
        <div className="flex flex-wrap gap-2">
          {[true, false].map((inMyRoom) => (
            <label
              key={String(inMyRoom)}
              className={`flex ${TOUCH} cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-sm has-checked:border-fg-subtle has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg`}
            >
              <input
                type="radio"
                name={`${id}-where`}
                checked={values.inMyRoom === inMyRoom}
                onChange={() => set({ inMyRoom })}
                className="accent-fg"
              />
              {inMyRoom ? t.dorm.reports.inMyRoom : t.dorm.reports.commonSpace}
            </label>
          ))}
        </div>
        {!values.inMyRoom && (
          <label className="block space-y-1.5">
            <span className="field-label">{t.dorm.reports.location}</span>
            <input
              value={values.location}
              onChange={(event) => set({ location: event.target.value })}
              placeholder={t.dorm.reports.locationPlaceholder}
              aria-invalid={Boolean(show("location") || show("locationLong"))}
              className={`field ${TOUCH}`}
            />
            {show("location") && (
              <span className="error-text block">{t.dorm.reports.errors.location}</span>
            )}
            {show("locationLong") && (
              <span className="error-text block">
                {t.dorm.reports.errors.locationLong(LOCATION_MAX)}
              </span>
            )}
          </label>
        )}
      </fieldset>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">{t.dorm.reports.description}</span>
        <textarea
          value={values.description}
          onChange={(event) => set({ description: event.target.value })}
          rows={4}
          placeholder={t.dorm.reports.descriptionPlaceholder}
          aria-invalid={Boolean(show("descriptionShort") || errors.descriptionLong)}
          aria-describedby={`${id}-count`}
          className="field h-auto py-2"
        />
        <span
          id={`${id}-count`}
          className={`block text-xs tabular-nums ${show("descriptionShort") || errors.descriptionLong ? "text-busy" : "text-fg-subtle"}`}
        >
          {show("descriptionShort")
            ? t.dorm.reports.errors.descriptionShort(DESCRIPTION_MIN)
            : errors.descriptionLong
              ? t.dorm.reports.errors.descriptionLong(DESCRIPTION_MAX)
              : t.dorm.reports.count(descriptionLength, DESCRIPTION_MAX)}
        </span>
      </label>

      <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">{t.dorm.reports.photo}</span>
          <input
            key={inputKey}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => void pickPhoto(event.target.files?.[0])}
            className="block w-full text-sm text-fg-muted file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line-strong file:bg-surface-2 file:px-4 file:text-sm file:font-semibold file:text-fg hover:file:bg-surface-3"
          />
        </label>
        <p className="note">{t.dorm.reports.photoNote}</p>
        {photoState === "preparing" && <p className="note">{t.dorm.reports.preparing}</p>}
        {photoState === "unreadable" && (
          <p role="alert" className="error-text">
            {t.dorm.reports.photoUnreadable}
          </p>
        )}
        {preview && (
          <div className="flex items-end gap-3">
            {/* A local blob preview: next/image cannot optimise it, and does not need to. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview}
              alt=""
              className="h-24 w-auto rounded-md border border-line object-cover"
            />
            <button
              type="button"
              onClick={() => {
                setPhoto(null);
                setPreview(null);
                setInputKey((value) => value + 1);
              }}
              className="link text-sm"
            >
              {t.dorm.reports.removePhoto}
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="error-text">
          {t.dorm.reports.errors[error]}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || photoState === "preparing"}
        className={`btn-primary w-full sm:w-auto ${TOUCH}`}
      >
        {pending ? t.dorm.reports.submitting : t.dorm.reports.submit}
      </button>
    </form>
  );
}
