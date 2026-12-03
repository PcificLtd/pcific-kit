<script lang="ts">
  import { asRefusal, Refusal } from "../../../shared/frame/api";
  import { FormProblem, getFrame, useSimulation } from "../frameContext.svelte";
  import { Lead, ProblemNote, Stage } from "../ui/index";
  import PhoneCapture from "./PhoneCapture.svelte";
  import type { Captured, Jump } from "./pixelTraceTypes";

  const STATES = [
    { id: "start", label: "Ready to take photos" },
    { id: "waiting", label: "Waiting for the phone" },
    { id: "photos", label: "Photos arriving" },
    { id: "ready", label: "Seller confirmed" },
    { id: "done", label: "Photos attached" },
    { id: "expired", label: "Session expired" },
  ];

  const ACTS = [
    { id: "start-session", label: "Start a camera session" },
    { id: "attach", label: "Use the photos" },
  ];

  const frame = getFrame();

  let reference = $state("");
  let jump = $state<Jump | null>(null);
  let problem = $state<Refusal | null>(null);
  let counter = 0;

  $effect(() => {
    frame.read().then(
      (values) => {
        reference = values.reference ?? "";
      },
      (failure) => {
        if (failure instanceof FormProblem) problem = new Refusal(failure.message, "", "FORM", 0);
      },
    );
  });

  function captured(result: Captured) {
    frame.fill({ photos: result.photos, pixelTraceCode: result.code }).catch((failure) => {
      problem =
        failure instanceof FormProblem
          ? new Refusal(failure.message, "", "FORM", 0)
          : asRefusal(
              failure instanceof Error ? failure : new Error(),
              "The photos could not be added to the form.",
            );
    });
  }

  useSimulation(
    () => STATES,
    () => ACTS,
    (action) => {
      counter += 1;
      const [, name] = action.split(":");
      const nonce = counter;

      if (action === "play") jump = { name: "start-session", nonce };
      else if (action === "reset") jump = { name: "start", nonce };
      else if (name) jump = { name, nonce };
    },
  );
</script>

<Stage id="pixel-trace">
  <Lead>
    Take the photos live on your phone. PixelTrace fingerprints each one, so a copied photo can be spotted later. No gallery uploads.
  </Lead>
  {#if problem}
    <ProblemNote problem={{ message: problem.message, tryThis: problem.tryThis }} />
  {/if}
  <PhoneCapture {reference} onCaptured={captured} {jump} />
</Stage>
