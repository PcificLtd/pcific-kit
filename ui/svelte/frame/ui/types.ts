import css from "../../../shared/frame/ui.module.css";

export type StepStatus = "done" | "active" | "waiting" | "failed";

export type StepItem = { id: string; label: string; status: StepStatus; detail?: string };

export type Tone = "good" | "warn" | "bad" | "neutral";

export type ProblemLike = { message: string; tryThis?: string };

export type Photo = { id: string; src: string; alt: string };

export const inputClass = css.input;
