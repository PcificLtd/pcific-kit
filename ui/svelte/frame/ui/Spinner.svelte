<script lang="ts">
  import css from "../../../shared/frame/ui.module.css";

  let { label }: { label: string } = $props();
</script>

<p class={css.loadingLine} role="status">
  <span class={css.spinner} aria-hidden="true"></span>
  {label}
</p>
