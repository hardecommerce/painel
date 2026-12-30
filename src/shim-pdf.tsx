/* PdfViewer real do SDK interno, carregado sob demanda: o pdf.js é
   pesado e só a aba Boletim usa. A exibição continua sendo o mesmo
   componente e o mesmo arquivo do download. */
import { lazy, Suspense } from "react";

const RealPdfViewer = lazy(async () => {
  const mod = await import("@hatch/space-sdk/pdf");
  return { default: mod.PdfViewer };
});

export function PdfViewer(props: Record<string, unknown>) {
  const labels = (props.labels ?? {}) as { loading?: string };
  return (
    <Suspense fallback={<p className="px-4 py-10 text-center text-sm font-bold text-white/70">{labels.loading ?? "Carregando…"}</p>}>
      <RealPdfViewer {...(props as never)} />
    </Suspense>
  );
}
