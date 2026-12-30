/* Shim do @hatch/space-sdk/client para o externo: o App.tsx só usa o
   SafeAreaTopScrim (margem do aparelho no Muse). No navegador da
   equipe não há essa margem — renderiza nada, sem mudar o layout. */
export function SafeAreaTopScrim(_props: { backgroundColor?: string }) {
  return null;
}
