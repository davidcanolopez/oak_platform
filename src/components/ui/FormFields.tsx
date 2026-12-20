"use client";

import { useId, useState } from "react";
import type { InputHTMLAttributes, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { OakIcon } from "@/components/icons/OakIcons";

interface BaseFieldMetaProps {
  id?: string;
  label: string;
  required?: boolean;
  optionalLabel?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  disabledReason?: string;
  readOnly?: boolean;
  verifying?: boolean;
  verifyingText?: string;
  className?: string;
}

function resolveFieldBorderClass(hasError: boolean, disabled: boolean): string {
  if (disabled) {
    return "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed";
  }
  if (hasError) {
    return "border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-text-primary)]";
  }
  return "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] focus:border-[var(--oak-border-control-strong)]";
}

function FieldHeader({
  htmlFor,
  label,
  required,
  optionalLabel,
  readOnly,
}: {
  htmlFor: string;
  label: string;
  required?: boolean;
  optionalLabel?: boolean;
  readOnly?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="flex flex-wrap items-baseline gap-1.5 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]"
    >
      <span>{label}</span>
      {required ? (
        <span className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
          (obligatorio)
        </span>
      ) : optionalLabel ? (
        <span className="text-[12px] font-normal text-[var(--oak-text-primary)]">(opcional)</span>
      ) : null}
      {readOnly ? (
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--oak-status-disabled-fg-on-light)]">
          <OakIcon name="status-disabled" size={16} />
          <span>(Solo lectura)</span>
        </span>
      ) : null}
    </label>
  );
}

function FieldFooter({
  hint,
  hintId,
  error,
  errorId,
  disabled,
  disabledReason,
  disabledId,
  verifying,
  verifyingText,
}: {
  hint?: string;
  hintId: string;
  error?: string;
  errorId: string;
  disabled?: boolean;
  disabledReason?: string;
  disabledId: string;
  verifying?: boolean;
  verifyingText?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      {hint ? (
        <p id={hintId} className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
          {hint}
        </p>
      ) : null}
      {verifying ? (
        <p
          aria-live="polite"
          className="m-0 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--oak-text-brand)]"
        >
          <OakIcon name="state-loading" size={16} />
          <span>{verifyingText ?? "Comprobando disponibilidad..."}</span>
        </p>
      ) : null}
      {disabled && disabledReason ? (
        <p
          id={disabledId}
          className="m-0 inline-flex items-center gap-1.5 text-[14px] text-[var(--oak-status-disabled-fg-on-light)]"
        >
          <OakIcon name="status-disabled" size={16} />
          <span>{disabledReason}</span>
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          className="m-0 inline-flex items-start gap-1.5 text-[14px] leading-[1.45] font-medium text-[var(--oak-status-danger-fg-on-light)]"
        >
          <OakIcon name="status-danger" size={16} className="mt-0.5" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export interface TextFieldProps
  extends
    BaseFieldMetaProps,
    Omit<
      InputHTMLAttributes<HTMLInputElement>,
      "id" | "required" | "disabled" | "readOnly" | "className"
    > {
  passwordToggle?: boolean;
  passwordVisible?: boolean;
  onPasswordVisibleChange?: (visible: boolean) => void;
}

/**
 * Accessible text/date/email/password input with persistent visible <label>, optional visibility toggle and non-color error feedback.
 */
export function TextField({
  id,
  label,
  required = false,
  optionalLabel = false,
  hint,
  error,
  disabled = false,
  disabledReason,
  readOnly = false,
  verifying = false,
  verifyingText,
  type = "text",
  passwordToggle = false,
  passwordVisible,
  onPasswordVisibleChange,
  className,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const disabledId = `${fieldId}-disabled`;
  const isPasswordToggleEnabled = type === "password" && passwordToggle;
  const [internalPasswordVisible, setInternalPasswordVisible] = useState(false);
  const isControlledPasswordVisible = passwordVisible !== undefined;
  const isPasswordVisible = isControlledPasswordVisible ? passwordVisible : internalPasswordVisible;
  const effectiveType = isPasswordToggleEnabled && isPasswordVisible ? "text" : type;

  const describedBy = [
    ariaDescribedBy,
    hint ? hintId : undefined,
    disabled && disabledReason ? disabledId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  const controlClass = readOnly
    ? "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] text-[var(--oak-text-primary)]"
    : resolveFieldBorderClass(Boolean(error), disabled);

  const toggleButtonClass = disabled
    ? "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed"
    : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-brand)] hover:border-[var(--oak-border-control-strong)]";

  const handleTogglePasswordVisibility = () => {
    const nextVisible = !isPasswordVisible;
    if (!isControlledPasswordVisible) {
      setInternalPasswordVisible(nextVisible);
    }
    onPasswordVisibleChange?.(nextVisible);
  };

  const inputElement = (
    <input
      id={fieldId}
      type={effectiveType}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      spellCheck={type === "password" ? false : undefined}
      autoCapitalize={type === "password" ? "none" : undefined}
      autoCorrect={type === "password" ? "off" : undefined}
      aria-required={required || undefined}
      aria-invalid={error ? true : undefined}
      aria-busy={verifying ? true : undefined}
      aria-describedby={describedBy || undefined}
      className={[
        "min-h-[48px] w-full rounded-[var(--oak-radius-md)] px-3.5 py-2.5 text-[16px] leading-[1.5] transition-colors duration-[var(--oak-motion-fast)]",
        isPasswordToggleEnabled ? "min-w-0 flex-1" : "",
        controlClass,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    />
  );

  return (
    <div className={className ? `flex flex-col gap-1.5 ${className}` : "flex flex-col gap-1.5"}>
      <FieldHeader
        htmlFor={fieldId}
        label={label}
        required={required}
        optionalLabel={optionalLabel}
        readOnly={readOnly}
      />
      {isPasswordToggleEnabled ? (
        <div className="flex items-stretch gap-2">
          {inputElement}
          <button
            type="button"
            disabled={disabled}
            aria-pressed={isPasswordVisible}
            aria-controls={fieldId}
            aria-label={isPasswordVisible ? "Ocultar contraseña" : "Mostrar contraseña"}
            onClick={handleTogglePasswordVisibility}
            className={[
              "inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-[var(--oak-radius-md)] px-3 transition-colors duration-[var(--oak-motion-fast)]",
              toggleButtonClass,
            ].join(" ")}
          >
            <OakIcon name={isPasswordVisible ? "action-eye-off" : "action-eye"} size={20} />
          </button>
        </div>
      ) : (
        inputElement
      )}
      <FieldFooter
        hint={hint}
        hintId={hintId}
        error={error}
        errorId={errorId}
        disabled={disabled}
        disabledReason={disabledReason}
        disabledId={disabledId}
        verifying={verifying}
        verifyingText={verifyingText}
      />
    </div>
  );
}

export type DateFieldProps = Omit<TextFieldProps, "type">;

/**
 * Native accessible date field enforcing persistent label and ES hint conventions.
 */
export function DateField(props: DateFieldProps) {
  return <TextField {...props} type="date" />;
}

export interface TextareaFieldProps
  extends
    BaseFieldMetaProps,
    Omit<
      TextareaHTMLAttributes<HTMLTextAreaElement>,
      "id" | "required" | "disabled" | "readOnly" | "className"
    > {}

/**
 * Accessible multi-line textarea preserving persistent label and error associations.
 */
export function TextareaField({
  id,
  label,
  required = false,
  optionalLabel = false,
  hint,
  error,
  disabled = false,
  disabledReason,
  readOnly = false,
  verifying = false,
  verifyingText,
  rows = 4,
  className,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: TextareaFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const disabledId = `${fieldId}-disabled`;

  const describedBy = [
    ariaDescribedBy,
    hint ? hintId : undefined,
    disabled && disabledReason ? disabledId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  const controlClass = readOnly
    ? "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] text-[var(--oak-text-primary)]"
    : resolveFieldBorderClass(Boolean(error), disabled);

  return (
    <div className={className ? `flex flex-col gap-1.5 ${className}` : "flex flex-col gap-1.5"}>
      <FieldHeader
        htmlFor={fieldId}
        label={label}
        required={required}
        optionalLabel={optionalLabel}
        readOnly={readOnly}
      />
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-busy={verifying ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={[
          "min-h-[96px] w-full rounded-[var(--oak-radius-md)] px-3.5 py-2.5 text-[16px] leading-[1.5] transition-colors duration-[var(--oak-motion-fast)]",
          controlClass,
        ].join(" ")}
        {...rest}
      />
      <FieldFooter
        hint={hint}
        hintId={hintId}
        error={error}
        errorId={errorId}
        disabled={disabled}
        disabledReason={disabledReason}
        disabledId={disabledId}
        verifying={verifying}
        verifyingText={verifyingText}
      />
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps
  extends
    BaseFieldMetaProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "required" | "disabled" | "className"> {
  options: readonly SelectOption[];
  placeholderOption?: string;
}

/**
 * Accessible native <select> field with >= 48px target height and explicit option list.
 */
export function SelectField({
  id,
  label,
  options,
  placeholderOption,
  required = false,
  optionalLabel = false,
  hint,
  error,
  disabled = false,
  disabledReason,
  verifying = false,
  verifyingText,
  className,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: SelectFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const disabledId = `${fieldId}-disabled`;

  const describedBy = [
    ariaDescribedBy,
    hint ? hintId : undefined,
    disabled && disabledReason ? disabledId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className ? `flex flex-col gap-1.5 ${className}` : "flex flex-col gap-1.5"}>
      <FieldHeader
        htmlFor={fieldId}
        label={label}
        required={required}
        optionalLabel={optionalLabel}
      />
      <select
        id={fieldId}
        required={required}
        disabled={disabled}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-busy={verifying ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={[
          "min-h-[48px] w-full rounded-[var(--oak-radius-md)] px-3.5 py-2.5 text-[16px] leading-[1.5] transition-colors duration-[var(--oak-motion-fast)]",
          resolveFieldBorderClass(Boolean(error), disabled),
        ].join(" ")}
        {...rest}
      >
        {placeholderOption ? <option value="">{placeholderOption}</option> : null}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      <FieldFooter
        hint={hint}
        hintId={hintId}
        error={error}
        errorId={errorId}
        disabled={disabled}
        disabledReason={disabledReason}
        disabledId={disabledId}
        verifying={verifying}
        verifyingText={verifyingText}
      />
    </div>
  );
}

export interface CheckboxFieldProps
  extends
    Omit<BaseFieldMetaProps, "readOnly" | "verifying" | "verifyingText">,
    Omit<
      InputHTMLAttributes<HTMLInputElement>,
      "id" | "type" | "required" | "disabled" | "className"
    > {}

/**
 * Accessible checkbox wrapped in a >= 48px touch-target <label> with non-color disabled/error states.
 */
export function CheckboxField({
  id,
  label,
  required = false,
  optionalLabel = false,
  hint,
  error,
  disabled = false,
  disabledReason,
  className,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: CheckboxFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const disabledId = `${fieldId}-disabled`;

  const describedBy = [
    ariaDescribedBy,
    hint ? hintId : undefined,
    disabled && disabledReason ? disabledId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  const boxClasses = disabled
    ? "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed"
    : error
      ? "border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-text-primary)]"
      : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] hover:border-[var(--oak-border-control-strong)]";

  return (
    <div className={className ? `flex flex-col gap-1.5 ${className}` : "flex flex-col gap-1.5"}>
      <label
        htmlFor={fieldId}
        className={[
          "flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[var(--oak-radius-md)] px-3.5 py-2.5",
          boxClasses,
        ].join(" ")}
      >
        <input
          id={fieldId}
          type="checkbox"
          required={required}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className="h-5 w-5 shrink-0 accent-[var(--oak-surface-brand)]"
          {...rest}
        />
        <span className="text-[14px] leading-[1.45] font-medium">
          {label}
          {required ? (
            <span className="ml-1.5 text-[12px] font-semibold text-[var(--oak-text-brand)]">
              (obligatorio)
            </span>
          ) : optionalLabel ? (
            <span className="ml-1.5 text-[12px] font-normal">(opcional)</span>
          ) : null}
        </span>
      </label>
      <FieldFooter
        hint={hint}
        hintId={hintId}
        error={error}
        errorId={errorId}
        disabled={disabled}
        disabledReason={disabledReason}
        disabledId={disabledId}
      />
    </div>
  );
}

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupFieldProps {
  name: string;
  legend: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  optionalLabel?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  disabledReason?: string;
  className?: string;
}

/**
 * Accessible native <fieldset>/<legend> radio group with >= 48px option targets and >= 8px gaps.
 */
export function RadioGroupField({
  name,
  legend,
  options,
  value,
  defaultValue,
  onChange,
  required = false,
  optionalLabel = false,
  hint,
  error,
  disabled = false,
  disabledReason,
  className,
}: RadioGroupFieldProps) {
  const groupId = useId();
  const hintId = `${groupId}-hint`;
  const errorId = `${groupId}-error`;
  const disabledId = `${groupId}-disabled`;

  const describedBy = [
    hint ? hintId : undefined,
    disabled && disabledReason ? disabledId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <fieldset
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined}
      className={
        className
          ? `m-0 flex flex-col gap-2 border-0 p-0 ${className}`
          : "m-0 flex flex-col gap-2 border-0 p-0"
      }
    >
      <legend className="mb-1 text-[14px] leading-[1.45] font-semibold text-[var(--oak-text-primary)]">
        {legend}
        {required ? (
          <span className="ml-1.5 text-[12px] font-semibold text-[var(--oak-text-brand)]">
            (obligatorio)
          </span>
        ) : optionalLabel ? (
          <span className="ml-1.5 text-[12px] font-normal">(opcional)</span>
        ) : null}
      </legend>
      <div className="flex flex-col gap-2">
        {options.map((opt) => {
          const optDisabled = disabled || Boolean(opt.disabled);
          const isChecked = value !== undefined ? value === opt.value : undefined;

          return (
            <label
              key={opt.value}
              className={[
                "flex min-h-[48px] cursor-pointer items-start gap-3 rounded-[var(--oak-radius-md)] px-3.5 py-3 transition-colors duration-[var(--oak-motion-fast)]",
                optDisabled
                  ? "cursor-not-allowed border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)]"
                  : error
                    ? "border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-text-primary)]"
                    : isChecked
                      ? "border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)]"
                      : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] hover:border-[var(--oak-border-control-strong)]",
              ].join(" ")}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={isChecked}
                defaultChecked={value === undefined ? defaultValue === opt.value : undefined}
                required={required}
                disabled={optDisabled}
                onChange={() => onChange?.(opt.value)}
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--oak-surface-brand)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] leading-[1.45] font-semibold">{opt.label}</span>
                {opt.description ? (
                  <span className="text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
                    {opt.description}
                  </span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      <FieldFooter
        hint={hint}
        hintId={hintId}
        error={error}
        errorId={errorId}
        disabled={disabled}
        disabledReason={disabledReason}
        disabledId={disabledId}
      />
    </fieldset>
  );
}

export interface FormErrorItem {
  fieldId: string;
  label: string;
  message: string;
}

export interface FormErrorSummaryProps {
  errors: readonly FormErrorItem[];
  title?: string;
  liveStatusMessage?: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Post-submit error summary region linking directly to invalid inputs without unexpected focus jumps while typing.
 */
export function FormErrorSummary({
  errors,
  title,
  liveStatusMessage,
  className,
  ref,
}: FormErrorSummaryProps) {
  const headingId = useId();
  if (errors.length === 0) {
    return null;
  }

  const defaultTitle =
    errors.length === 1
      ? "Hay 1 campo por revisar antes de continuar"
      : `Hay ${String(errors.length)} campos por revisar antes de continuar`;

  return (
    <div
      ref={ref}
      role="region"
      aria-labelledby={headingId}
      tabIndex={-1}
      className={[
        "rounded-[var(--oak-radius-md)] border-2 border-l-4 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] p-4 text-[var(--oak-status-danger-fg-on-light)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {liveStatusMessage ? (
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {liveStatusMessage}
        </p>
      ) : null}
      <div className="flex items-start gap-2.5">
        <OakIcon name="status-danger" size={20} className="mt-0.5" />
        <div className="flex flex-col gap-2">
          <h2 id={headingId} className="m-0 text-[16px] leading-[1.4] font-semibold">
            {title ?? defaultTitle}
          </h2>
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[14px]">
            {errors.map((item) => (
              <li key={item.fieldId}>
                <a
                  href={`#${item.fieldId}`}
                  className="inline-flex min-h-[48px] items-center font-semibold text-[var(--oak-status-danger-fg-on-light)] underline underline-offset-4"
                >
                  {item.label}: {item.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
