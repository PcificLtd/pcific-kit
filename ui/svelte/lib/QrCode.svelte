<script lang="ts">
  import QRCode from "qrcode";

  export type QrCodeProps = {
    value: string;
    alt: string;
    size?: number;
    /** Quiet zone around the code, in modules. The QR standard asks for four. */
    margin?: number;
    class?: string;
    className?: string;
  };

  let { value, alt, size = 180, margin = 1, class: classProp, className }: QrCodeProps = $props();

  let src = $state<string | null>(null);

  $effect(() => {
    let active = true;

    if (!value) {
      src = null;
      return;
    }

    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin,
      width: size,
      // Fixed high contrast: a QR has to scan in either theme.
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (active) src = dataUrl;
      })
      .catch(() => {
        if (active) src = null;
      });

    return () => {
      active = false;
    };
  });
</script>

{#if src}
  <img {src} {alt} width={size} height={size} class={classProp ?? className} />
{/if}
