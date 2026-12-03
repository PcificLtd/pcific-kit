/**
 * The building blocks every tool frame draws with. Colours, corners, font
 * and spacing all come from the shop's theme (--pt-* in theme.ts), so one
 * set of parts looks native on any shop. Motion follows the visitor's
 * reduced-motion setting (MotionConfig in host.tsx).
 */

import { useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { AlertTriangle, ChevronDown, RotateCcw, X } from "lucide-react";
import classNames from "classnames";
import css from "../../shared/frame/ui.module.css";

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"> & {
  variant?: "primary" | "secondary" | "ghost";
  pending?: boolean;
  icon?: ReactNode;
  wide?: boolean;
};

export function Button({ variant = "primary", pending = false, icon, wide = false, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <motion.button
      {...rest}
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={classNames(css.button, css[variant], wide && css.wide, className)}
      whileTap={{ scale: 0.97 }}
      layout="position"
    >
      <AnimatePresence initial={false}>
        {pending ? (
          <motion.span key="pending" className={css.icon} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}>
            <span className={css.spinner} aria-hidden="true" />
          </motion.span>
        ) : icon ? (
          <motion.span key="icon" className={css.icon} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}>
            {icon}
          </motion.span>
        ) : null}
      </AnimatePresence>
      <span>{children}</span>
    </motion.button>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <p className={css.loadingLine} role="status">
      <span className={css.spinner} aria-hidden="true" />
      {label}
    </p>
  );
}

type FieldProps = { label: string; hint?: string; children: (id: string, describedBy: string | undefined) => ReactNode };

export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={css.field}>
      <label htmlFor={id} className={css.label}>{label}</label>
      {hint ? <p id={hintId} className={css.hint}>{hint}</p> : null}
      {children(id, hint ? hintId : undefined)}
    </div>
  );
}

export const inputClass = css.input;

/** Lines that shimmer where text is about to arrive. */
export function Shimmer({ lines = 3, label }: { lines?: number; label: string }) {
  return (
    <div className={css.shimmer} role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} style={{ width: `${index === lines - 1 ? 58 : 100 - index * 9}%` }} />
      ))}
    </div>
  );
}

export type StepStatus = "done" | "active" | "waiting" | "failed";

export type StepItem = { id: string; label: string; status: StepStatus; detail?: string };

/**
 * One step's mark: a ring that turns at a steady speed while the step works,
 * then sweeps closed while still turning, fills, and draws its tick. The ring
 * only stops turning once it is a full circle, where stopping cannot be seen,
 * so nothing ever snaps back. Every scale and fade runs on plain HTML boxes,
 * which always grow from their centre.
 */
function StepMark({ status }: { status: StepStatus }) {
  const finished = status === "done" || status === "failed";
  const [closedAs, setClosedAs] = useState<StepStatus | null>(finished ? status : null);
  const spinning = status === "active" || (finished && closedAs !== status);
  const ease = [0.22, 1, 0.36, 1] as const;

  return (
    <span className={css.stepMark} data-status={status} aria-hidden="true">
      <span className={css.markSpin} data-spinning={spinning || undefined}>
        <svg viewBox="0 0 24 24" className={css.markSvg}>
          <circle cx="12" cy="12" r="10.5" className={css.markTrack} />
          <motion.circle
            cx="12"
            cy="12"
            r="10.5"
            className={css.markArc}
            initial={false}
            animate={{ pathLength: status === "waiting" ? 0 : status === "active" ? 0.3 : 1, opacity: status === "waiting" ? 0 : 1 }}
            transition={{ duration: finished ? 0.5 : 0.35, ease }}
            onAnimationComplete={() => finished && setClosedAs(status)}
          />
        </svg>
      </span>
      <motion.span className={css.markFill} initial={false} animate={{ opacity: finished ? 1 : 0, scale: finished ? 1 : 0.5 }} transition={{ duration: 0.4, delay: finished ? 0.35 : 0, ease }} />
      <svg viewBox="0 0 24 24" className={css.markSvg}>
        {status === "failed" ? (
          <motion.path d="M8.5 8.5l7 7M15.5 8.5l-7 7" className={css.markTick} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.55, ease }} />
        ) : (
          <motion.path d="M7.5 12.4l3 3 6-6.4" className={css.markTick} initial={false} animate={{ pathLength: finished ? 1 : 0, opacity: finished ? 1 : 0 }} transition={{ pathLength: { duration: 0.35, delay: finished ? 0.55 : 0, ease }, opacity: { duration: 0.1, delay: finished ? 0.55 : 0 } }} />
        )}
      </svg>
      {status === "waiting" ? <span className={css.markDot} /> : null}
    </span>
  );
}

/** Work in progress, one line per part, each ticking off as it finishes. */
export function Steps({ steps, label }: { steps: StepItem[]; label: string }) {
  return (
    <ol className={css.steps} aria-label={label}>
      {steps.map((step) => (
        <motion.li key={step.id} className={css.step} data-status={step.status} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
          <StepMark status={step.status} />
          <span>
            <span className={css.stepLabel}>{step.label}</span>
            {step.detail ? <span className={css.stepDetail}>{step.detail}</span> : null}
          </span>
          <span className="sr-only">{step.status === "done" ? "done" : step.status === "active" ? "in progress" : step.status === "failed" ? "failed" : "waiting"}</span>
        </motion.li>
      ))}
    </ol>
  );
}

export type Tone = "good" | "warn" | "bad" | "neutral";

/** A score out of ten that fills its ring and counts up as it arrives. */
export function ScoreRing({ score, max = 10, tone, label }: { score: number; max?: number; tone: Tone; label: string }) {
  const progress = useMotionValue(0);
  const dash = useTransform(progress, (value) => `${(value / max) * 100} 100`);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const controls = animate(progress, score, { duration: 1.1, ease: [0.2, 0.8, 0.2, 1], onUpdate: (value) => setShown(Math.round(value)) });

    return () => controls.stop();
  }, [progress, score]);

  return (
    <div className={css.ring} data-tone={tone} role="img" aria-label={`${label}: ${score} out of ${max}`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="15.9155" pathLength="100" className={css.ringTrack} />
        <motion.circle cx="20" cy="20" r="15.9155" pathLength="100" className={css.ringFill} style={{ strokeDasharray: dash }} />
      </svg>
      <span className={css.ringScore} aria-hidden="true">
        {shown}
        <small>/{max}</small>
      </span>
    </div>
  );
}

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={css.pill} data-tone={tone}>{children}</span>;
}

type ProblemLike = { message: string; tryThis?: string };

/** What went wrong and what to do next, with a way to try again. */
export function ProblemNote({ problem, onRetry, retryLabel = "Try again" }: { problem: ProblemLike; onRetry?: () => void; retryLabel?: string }) {
  return (
    <motion.div className={css.problem} role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
      <AlertTriangle aria-hidden="true" size={18} className={css.problemIcon} />
      <div>
        <p className={css.problemText}>{problem.message}</p>
        {problem.tryThis ? <p className={css.problemNext}>{problem.tryThis}</p> : null}
        {onRetry ? (
          <Button variant="secondary" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={onRetry} className={css.problemRetry}>
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </motion.div>
  );
}

export type Photo = { id: string; src: string; alt: string };

export function Photos({ photos, onRemove, label }: { photos: Photo[]; onRemove?: (id: string) => void; label: string }) {
  return (
    <ul className={css.photos} aria-label={label}>
      <AnimatePresence initial={false}>
        {photos.map((photo) => (
          <motion.li key={photo.id} layout initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }}>
            <img src={photo.src} alt={photo.alt} />
            {onRemove ? (
              <button type="button" className={css.photoRemove} onClick={() => onRemove(photo.id)} aria-label={`Remove ${photo.alt}`}>
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** One step of a flow. Steps slide and fade into each other. */
export function Stage({ id, children }: { id: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.section key={id} className={css.stage} initial={{ opacity: 0, y: 10, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -8, filter: "blur(4px)" }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
        {children}
      </motion.section>
    </AnimatePresence>
  );
}

/** Text that fades in as it arrives, a paragraph at a time. */
export function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.75, delay, ease: [0.16, 1, 0.3, 1] }}>
      {children}
    </motion.div>
  );
}

export function Lead({ children }: { children: ReactNode }) {
  return <p className={css.lead}>{children}</p>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className={css.actions}>{children}</div>;
}

/** Questions that open one at a time, smoothly. */
export function Accordion({ items, label }: { items: Array<{ question: string; answer: string }>; label: string }) {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <div className={css.accordion} role="list" aria-label={label}>
      {items.map((item, index) => (
        <div key={item.question} className={css.accordionItem} role="listitem">
          <button type="button" aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}>
            <span>{item.question}</span>
            <motion.span className={css.chevron} animate={{ rotate: open === index ? 180 : 0 }} aria-hidden="true"><ChevronDown size={18} /></motion.span>
          </button>
          <AnimatePresence initial={false}>
            {open === index ? (
              <motion.div className={css.accordionBody} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}>
                <p>{item.answer}</p>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={classNames(css.card, className)}>{children}</div>;
}
