<script lang="ts">
  import { flip } from "svelte/animate";
  import { X } from "@lucide/svelte";
  import { EASINGS, SPRINGS, motionFade, shouldAnimate } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";
  import type { Photo } from "./types";

  let {
    photos,
    onRemove,
    label,
  }: {
    photos: Photo[];
    onRemove?: (id: string) => void;
    label: string;
  } = $props();
</script>

<ul class={css.photos} aria-label={label}>
  {#each photos as photo (photo.id)}
    <li
      animate:flip={{ duration: shouldAnimate(true) ? 260 : 0, easing: EASINGS.frameSmooth }}
      transition:motionFade={{ spring: SPRINGS.frame, scale: 0.85, opacity: 0, systemOnly: true }}
    >
      <img src={photo.src} alt={photo.alt} />
      {#if onRemove}
        <button
          type="button"
          class={css.photoRemove}
          onclick={() => onRemove(photo.id)}
          aria-label="Remove {photo.alt}"
        >
          <X size={14} aria-hidden="true" />
        </button>
      {/if}
    </li>
  {/each}
</ul>
