"use client";

import { useEffect, useRef } from "react";
import {
  loadPcificKit,
  onPcificEvent,
  type PcificKitElement,
  type PcificKitFont,
  type PcificKitLauncher,
  type PcificKitThemeMode,
  type PcificProblemEventDetail,
  type PcificResultEventDetail,
  type PcificStateEventDetail,
} from "@pcific/sdk/kit";

export interface PcificSafeguardProps {
  session?: string;
  read?: string;
  fill?: string;
  form?: string;
  accent?: string;
  mode?: PcificKitThemeMode;
  radius?: number | string;
  font?: PcificKitFont;
  theme?: string;
  logo?: string;
  launcher?: PcificKitLauncher;
  title?: string;
  className?: string;
  baseUrl?: string;
  onResult?: (detail: PcificResultEventDetail) => void;
  onState?: (detail: PcificStateEventDetail) => void;
  onProblem?: (detail: PcificProblemEventDetail) => void;
}

export function PcificSafeguard(props: PcificSafeguardProps) {
  const elementRef = useRef<PcificKitElement | null>(null);

  useEffect(() => {
    void loadPcificKit({ baseUrl: props.baseUrl, ignoreSsr: true });
  }, [props.baseUrl]);

  useEffect(() => {
    const el = elementRef.current;

    if (!el) return undefined;

    const cleanups: Array<() => void> = [];

    if (props.onResult) cleanups.push(onPcificEvent(el, "pcific:result", props.onResult));

    if (props.onState) cleanups.push(onPcificEvent(el, "pcific:state", props.onState));

    if (props.onProblem) cleanups.push(onPcificEvent(el, "pcific:problem", props.onProblem));

    return () => {
      for (const off of cleanups) off();
    };
  }, [props.onResult, props.onState, props.onProblem]);

  return (
    <pcific-safeguard
      ref={elementRef}
      className={props.className}
      session={props.session}
      read={props.read}
      fill={props.fill}
      form={props.form}
      accent={props.accent}
      mode={props.mode}
      radius={props.radius}
      font={props.font}
      theme={props.theme}
      logo={props.logo}
      launcher={props.launcher}
      title={props.title}
    />
  );
}
