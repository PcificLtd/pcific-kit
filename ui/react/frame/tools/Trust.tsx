/**
 * The trust strip on a listing page: the Safeguard verdict and PixelTrace
 * code the shop saved with the listing, with a link buyers can follow to the
 * photos' public certificate. It follows the shop's fields as they change.
 */

import { useEffect, useState } from "react";
import { BadgeCheck, ExternalLink, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { FormProblem, useFrame, useSimulation } from "../host";
import { FIRST_REVIEW, RECORDED_PIXEL_TRACE_CODE, SECOND_REVIEW } from "../../../shared/frame/recorded";
import css from "../../../shared/frame/tools/tools.module.css";

type Checks = { verdict: string; score: string; code: string; sample: boolean };

const STATES = [
  { id: "checks", label: "Both checks saved" },
  { id: "caution", label: "Safeguard says caution" },
  { id: "empty", label: "Nothing saved yet" },
];

export function Trust() {
  const frame = useFrame();
  const [problem, setProblem] = useState("");
  const [checks, setChecks] = useState<Checks | null>(null);
  const [pinned, setPinned] = useState<Checks | null>(null);

  // The shop's fields can change at any time (PixelTrace or Safeguard filling them), so the strip keeps up.
  useEffect(() => {
    let active = true;

    const read = () => frame.read().then((values) => {
      if (!active) return;
      setProblem("");
      const saved = { verdict: values.safeguardVerdict ?? "", score: values.safeguardScore ?? "", code: values.pixelTraceCode ?? "", sample: false };
      const empty = !saved.verdict && !saved.code;
      setChecks(empty && !frame.api ? { verdict: SECOND_REVIEW.verdict.name, score: String(SECOND_REVIEW.score), code: RECORDED_PIXEL_TRACE_CODE, sample: true } : saved);
    }, (failure) => {
      if (active) setProblem(failure instanceof FormProblem ? failure.message : "The listing checks could not be read. Check the read pairs on the PCIFIC tag, then try again.");
    });

    void read();
    const timer = window.setInterval(read, 1500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [frame]);

  const shown = pinned ?? checks;

  useEffect(() => {
    const id = !shown || (!shown.verdict && !shown.code) ? "empty" : shown.verdict === FIRST_REVIEW.verdict.name ? "caution" : "checks";
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  }, [shown, frame]);

  useSimulation(STATES, [], (action) => {
    if (action === "state:checks") setPinned({ verdict: SECOND_REVIEW.verdict.name, score: String(SECOND_REVIEW.score), code: RECORDED_PIXEL_TRACE_CODE, sample: false });
    else if (action === "state:caution") setPinned({ verdict: FIRST_REVIEW.verdict.name, score: String(FIRST_REVIEW.score), code: "", sample: false });
    else if (action === "state:empty") setPinned({ verdict: "", score: "", code: "", sample: false });
    else if (action === "reset") setPinned(null);
  });

  if (problem) return <p role="alert">{problem}</p>;

  if (!shown) return null;

  if (!shown.verdict && !shown.code) return <p className={css.trustEmpty}>No checks saved with this listing yet.</p>;

  return (
    <ul className={css.trust} aria-label="Checks on this listing">
      <AnimatePresence initial={false}>
        {shown.verdict ? (
          <motion.li key={`verdict-${shown.verdict}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Safeguard: <strong>{shown.verdict}</strong>{shown.score ? ` · ${shown.score}/10` : ""}</span>
          </motion.li>
        ) : null}
        {shown.code ? (
          <motion.li key={`code-${shown.code}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <BadgeCheck size={16} aria-hidden="true" />
            <a href={`/pixel-trace/certificates/${encodeURIComponent(shown.code)}`} target="_blank" rel="noreferrer">
              Photos taken live with PixelTrace <ExternalLink size={12} aria-hidden="true" />
            </a>
          </motion.li>
        ) : null}
      </AnimatePresence>
      {shown.sample ? <li className={css.sample}>Sample</li> : null}
    </ul>
  );
}
