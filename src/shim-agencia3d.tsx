/* Agencia3D real do interno (Three.js), carregada sob demanda para o
   bundle caber na publicação: a cena é exatamente a mesma, só chega
   num pedaço separado do arquivo. */
import { lazy, Suspense } from "react";

const RealAgencia3D = lazy(async () => {
  const mod = await import("../../../../ts-spaces/painel-de-pautas-hard/client/src/Agencia3D");
  return { default: mod.Agencia3D };
});

export function Agencia3D(props: Record<string, unknown>) {
  return (
    <Suspense fallback={<div className="flex h-full min-h-[320px] items-center justify-center text-sm font-black text-[#7a5a34]">Carregando a Agência…</div>}>
      <RealAgencia3D {...(props as never)} />
    </Suspense>
  );
}
