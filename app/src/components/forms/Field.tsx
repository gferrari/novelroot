import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";
import type {
  EntitySchema,
  EntityValue,
  EntityValues,
  FieldSpec,
  RefOptions,
  SectionSpec,
  SelectOption,
} from "../../lib/schema/types";

function asText(value: EntityValue | undefined): string {
  if (Array.isArray(value)) return value.join(", ");
  return value ?? "";
}

function asList(value: EntityValue | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}

type FieldShellProps = {
  label: string;
  help?: string;
  children: ReactNode;
  wide?: boolean;
};

function FieldShell({ label, help, children, wide }: FieldShellProps) {
  return (
    <div className={`field${wide ? " field--wide" : ""}`}>
      <span className="field__label">{label}</span>
      {children}
      {help && <span className="field__help">{help}</span>}
    </div>
  );
}

type TextFieldProps = {
  label: string;
  value: EntityValue | undefined;
  onChange: (value: string) => void;
  help?: string;
  placeholder?: string;
  type?: "text" | "number";
  wide?: boolean;
  autoFocus?: boolean;
};

export function TextField({
  label,
  value,
  onChange,
  help,
  placeholder,
  type = "text",
  wide,
  autoFocus,
}: TextFieldProps) {
  return (
    <FieldShell label={label} help={help} wide={wide}>
      <input
        className="input"
        type={type}
        value={asText(value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldShell>
  );
}

type TextAreaFieldProps = {
  label: string;
  value: EntityValue | undefined;
  onChange: (value: string) => void;
  help?: string;
  placeholder?: string;
  rows?: number;
  wide?: boolean;
};

export function TextAreaField({
  label,
  value,
  onChange,
  help,
  placeholder,
  rows = 4,
  wide = true,
}: TextAreaFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = asText(value);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.max(72, element.scrollHeight + 2)}px`;
  }, [text]);

  return (
    <FieldShell label={label} help={help} wide={wide}>
      <textarea
        ref={ref}
        className="textarea"
        rows={rows}
        value={text}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldShell>
  );
}

type SelectFieldProps = {
  label: string;
  value: EntityValue | undefined;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  help?: string;
  placeholder?: string;
};

export function SelectField({
  label,
  value,
  options,
  onChange,
  help,
  placeholder,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const text = asText(value);
  const selected = options.find((option) => option.value === text);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <FieldShell label={label} help={help}>
      <div className="select" ref={rootRef}>
        <button
          type="button"
          className="select__trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {selected?.tone && <i className={`dot dot--${selected.tone}`} />}
          <span className="select__value">
            {selected?.label || text || placeholder || "—"}
          </span>
          <ChevronDown size={12} />
        </button>
        {open && (
          <div className="select__menu" role="listbox">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === text}
                className="select__option"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span className="select__check">
                  {option.value === text && <Check size={12} />}
                </span>
                {option.tone && <i className={`dot dot--${option.tone}`} />}
                <span className="select__option-text">
                  <span>{option.label}</span>
                  {option.description && (
                    <small className="select__option-hint">
                      {option.description}
                    </small>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </FieldShell>
  );
}

type ListFieldProps = {
  label: string;
  value: EntityValue | undefined;
  onChange: (value: string[]) => void;
  help?: string;
  placeholder?: string;
};

export function ListField({
  label,
  value,
  onChange,
  help,
  placeholder,
}: ListFieldProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const addPlaceholder = placeholder ?? t.forms.listAddPlaceholder;
  const items = asList(value);

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onChange([...items, text]);
    setDraft("");
  };

  return (
    <FieldShell label={label} help={help} wide>
      <div className="chips">
        {items.map((item, index) => (
          <span className="chip" key={`${item}-${index}`}>
            {item}
            <button
              type="button"
              className="chip__remove"
              title={t.common.remove}
              aria-label={t.common.remove}
              onClick={() => onChange(items.filter((_, position) => position !== index))}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        {items.length === 0 && <span className="chips__empty">{t.forms.listEmpty}</span>}
      </div>
      <div className="chips__add">
        <input
          className="input"
          value={draft}
          placeholder={addPlaceholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
        />
        <button type="button" className="btn" onClick={add} title={t.common.add} aria-label={t.common.add}>
          <Plus />
        </button>
      </div>
    </FieldShell>
  );
}

type FieldRendererProps = {
  field: FieldSpec;
  value: EntityValue | undefined;
  onChange: (value: EntityValue) => void;
  refOptions: RefOptions;
};

function FieldRenderer({ field, value, onChange, refOptions }: FieldRendererProps) {
  const { t } = useI18n();
  if (field.type === "select") {
    return (
      <SelectField
        label={field.label}
        value={value}
        options={field.options ?? []}
        onChange={onChange}
        help={field.help}
        placeholder={field.placeholder}
      />
    );
  }

  if (field.type === "ref") {
    const options = (field.ref && refOptions[field.ref]) || [];
    const text = asText(value);
    if (options.length === 0) {
      return (
        <TextField
          label={field.label}
          value={value}
          onChange={onChange}
          help={field.help ?? t.forms.refOptionsEmpty}
          placeholder={field.placeholder}
        />
      );
    }
    const merged = options.some((option) => option.value === text)
      ? options
      : text
        ? [{ value: text, label: t.forms.refValueMissing(text) }, ...options]
        : options;
    return (
      <SelectField
        label={field.label}
        value={value}
        options={merged}
        onChange={onChange}
        help={field.help}
      />
    );
  }

  if (field.type === "readonly") {
    return (
      <FieldShell label={field.label} help={field.help} wide={field.wide}>
        <span className="field__readonly">{asText(value) || "—"}</span>
      </FieldShell>
    );
  }

  if (field.type === "textarea") {
    return (
      <TextAreaField
        label={field.label}
        value={value}
        onChange={onChange}
        help={field.help}
        placeholder={field.placeholder}
        rows={field.rows}
        wide={field.wide ?? true}
      />
    );
  }

  return (
    <TextField
      label={field.label}
      value={value}
      onChange={onChange}
      help={field.help}
      placeholder={field.placeholder}
      type={field.type === "number" ? "number" : "text"}
      wide={field.wide}
    />
  );
}

function SectionRenderer({
  section,
  value,
  onChange,
}: {
  section: SectionSpec;
  value: EntityValue | undefined;
  onChange: (value: EntityValue) => void;
}) {
  if (section.type === "list") {
    return (
      <ListField
        label={section.label}
        value={value}
        onChange={onChange}
        help={section.help}
        placeholder={section.placeholder}
      />
    );
  }
  return (
    <TextAreaField
      label={section.label}
      value={value}
      onChange={onChange}
      help={section.help}
      placeholder={section.placeholder}
      rows={section.rows}
    />
  );
}

type EntityFormProps = {
  schema: EntitySchema;
  values: EntityValues;
  onChange: (key: string, value: EntityValue) => void;
  refOptions?: RefOptions;
};

export function EntityForm({
  schema,
  values,
  onChange,
  refOptions = {},
}: EntityFormProps) {
  const { t } = useI18n();
  const fields = schema.fields.filter((field) => !field.derived && !field.hidden);

  const renderField = (field: FieldSpec) => (
    <FieldRenderer
      key={field.key}
      field={field}
      value={values[field.key]}
      onChange={(value) => onChange(field.key, value)}
      refOptions={refOptions}
    />
  );

  const renderSection = (section: SectionSpec) => (
    <div
      className={`form-section${section.custom ? " form-section--custom" : ""}`}
      key={section.key}
    >
      {section.custom && (
        <span className="form-section__badge">{t.forms.customBadge}</span>
      )}
      <SectionRenderer
        section={section}
        value={values[section.key]}
        onChange={(value) => onChange(section.key, value)}
      />
    </div>
  );

  if (!schema.layout) {
    return (
      <div className="entity-form">
        {fields.length > 0 && (
          <div className="form-grid">{fields.map(renderField)}</div>
        )}
        <div className="form-sections">{schema.sections.map(renderSection)}</div>
      </div>
    );
  }

  const fieldByKey = new Map(fields.map((field) => [field.key, field]));
  const sectionByKey = new Map(
    schema.sections.map((section) => [section.key, section]),
  );

  return (
    <div className="entity-form">
      {schema.layout.map((item, index) => {
        if (item.type === "row") {
          const rowFields = item.keys
            .map((key) => fieldByKey.get(key))
            .filter((field): field is FieldSpec => Boolean(field));
          if (rowFields.length === 0) return null;
          return (
            <div
              className={`form-row form-row--${rowFields.length}${
                item.variant ? ` form-row--${item.variant}` : ""
              }`}
              key={`row-${index}`}
            >
              {rowFields.map(renderField)}
            </div>
          );
        }

        if (item.type === "section") {
          const section = sectionByKey.get(item.key);
          return section ? renderSection(section) : null;
        }

        const field = fieldByKey.get(item.key);
        return field ? renderField(field) : null;
      })}
    </div>
  );
}
