<script lang="ts">
  import { Steps, type StepItem } from "../ui/index";

  const CHECKING = [
    "Reading the listing",
    "Looking at the photos",
    "Thinking like a careful buyer",
    "Writing the verdict",
  ];

  let at = $state(0);

  $effect(() => {
    const timer = window.setInterval(() => {
      at = Math.min(CHECKING.length - 1, at + 1);
    }, 900);

    return () => window.clearInterval(timer);
  });

  let steps = $derived<StepItem[]>(
    CHECKING.map((label, index) => ({
      id: label,
      label,
      status: index < at ? "done" : index === at ? "active" : "waiting",
    })),
  );
</script>

<Steps {steps} label="Safeguard's progress" />
