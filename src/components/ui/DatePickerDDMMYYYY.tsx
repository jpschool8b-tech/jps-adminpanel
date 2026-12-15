import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { parseDateParts } from '../../lib/erpHelpers';

interface DatePickerDDMMYYYYProps {
  value: string;
  onChange: (ddmmyyyy: string) => void;
  placeholder?: string;
  id?: string;
  required?: boolean;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function formatAutoSlashes(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function DatePickerDDMMYYYY({
  value,
  onChange,
  placeholder = 'DD/MM/YYYY',
  id,
  required = false,
}: DatePickerDDMMYYYYProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const currentYear = new Date().getFullYear();
  const parsed = useMemo(() => parseDateParts(value), [value]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(parsed?.year ?? currentYear - 10);
  const [viewMonth, setViewMonth] = useState<number>(parsed ? parsed.month - 1 : 0);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month - 1);
    }
  }, [parsed]);

  const updatePopoverPosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverHeight = 310;
    const popoverWidth = 280;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= popoverHeight || rect.top < popoverHeight
        ? Math.min(rect.bottom + 6, window.innerHeight - popoverHeight - 8)
        : Math.max(8, rect.top - popoverHeight - 6);
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - popoverWidth - 8),
    );
    setPopoverPos({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const handleReposition = () => updatePopoverPosition();

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = currentYear + 1; y >= 1985; y--) {
      list.push(y);
    }
    return list;
  }, [currentYear]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const handleSelectDay = (day: number) => {
    const dd = String(day).padStart(2, '0');
    const mm = String(viewMonth + 1).padStart(2, '0');
    const yyyy = String(viewYear).padStart(4, '0');
    onChange(`${dd}/${mm}/${yyyy}`);
    setOpen(false);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => Math.max(1985, y - 1));
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => Math.min(currentYear + 1, y + 1));
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className="relative mt-1">
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          maxLength={10}
          required={required}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            if (!next) {
              onChange('');
              return;
            }
            if (/^[\d/]*$/.test(next)) {
              // Preserve user backspace when deleting a slash cleanly
              if (next.length < value.length) {
                onChange(next);
              } else {
                onChange(formatAutoSlashes(next));
              }
            }
          }}
          placeholder={placeholder}
          aria-label="Date of Birth in DD/MM/YYYY format"
          className="w-full rounded-lg border border-erp-border bg-erp-surface py-2 pl-3 pr-16 font-mono text-sm text-erp-ink placeholder:font-sans placeholder:text-erp-muted focus:border-erp-accent focus:outline-none"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="rounded p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
              title="Clear date"
              aria-label="Clear date"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!open) updatePopoverPosition();
              setOpen((prev) => !prev);
            }}
            className="rounded p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Open date picker"
            aria-label="Open date picker"
          >
            <Calendar className="h-4 w-4" />
          </button>
        </div>
      </div>

      {open && (
        <div
          ref={popoverRef}
          style={{ top: popoverPos.top, left: popoverPos.left }}
          className="fixed z-60 w-[280px] rounded-xl border border-erp-border bg-erp-surface p-3 text-erp-ink shadow-xl"
        >
          <div className="mb-2.5 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="rounded-lg p-1.5 text-erp-ink-2 hover:bg-erp-surface-hover"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                aria-label="Select month"
                className="rounded-md border border-erp-border bg-erp-surface px-2 py-1 text-xs font-medium text-erp-ink focus:border-erp-accent focus:outline-none"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name.slice(0, 3)}
                  </option>
                ))}
              </select>
              <select
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                aria-label="Select year"
                className="rounded-md border border-erp-border bg-erp-surface px-2 py-1 font-mono text-xs font-medium text-erp-ink focus:border-erp-accent focus:outline-none"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              className="rounded-lg p-1.5 text-erp-ink-2 hover:bg-erp-surface-hover"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-erp-muted">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {calendarCells.map((day, idx) => {
              if (day === null) {
                return <div key={`empty-${idx}`} className="h-8" />;
              }
              const isSelected =
                parsed?.year === viewYear &&
                parsed?.month === viewMonth + 1 &&
                parsed?.day === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`flex h-8 w-full items-center justify-center rounded-lg font-mono tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-erp-accent font-semibold text-erp-accent-fg'
                      : 'text-erp-ink-2 hover:bg-erp-surface-hover'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-erp-border-subtle pt-2 text-xs">
            <span className="font-mono text-erp-muted">DD/MM/YYYY</span>
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="font-medium text-erp-muted hover:text-erp-accent-text"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
