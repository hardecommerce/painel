/* Entrada do painel EXTERNO (v4.0): monta o App.tsx real do painel
   interno — Agência abrindo no login e todas as abas transplantadas
   exatamente, sem reconstrução. Só a camada de dados muda
   (src/apiExterna.ts, Supabase atrás do login) mais a aba Acessos e
   o envio de PDF, que são do externo e vivem no shell js/app.js. */
import { Component, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "../../../../ts-spaces/painel-de-pautas-hard/client/src/App";
import { setExternoCtx } from "./apiExterna";
import "../../../../ts-spaces/painel-de-pautas-hard/client/src/theme.css";
import "../../../../ts-spaces/painel-de-pautas-hard/client/src/agencia-externa.css";

class PainelBoundary extends Component<{ children: ReactNode }, { error: string }> {
  override state = { error: "" };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black px-6 text-center text-white">
        <p className="text-lg font-black">O painel não abriu neste navegador.</p>
        <p className="max-w-md text-sm font-semibold text-white/70">{this.state.error}</p>
        <button type="button" onClick={() => location.reload()}
          className="rounded-full bg-[#da0c18] px-5 py-2.5 text-sm font-black text-white">
          Recarregar
        </button>
      </div>
    );
  }
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15000 } },
});
let root: Root | null = null;

const HardPainel = {
  mount(el: HTMLElement, ctx: { supabase: unknown; me: { email: string; name: string; role: string } }) {
    setExternoCtx(ctx as never);
    root?.unmount();
    root = createRoot(el);
    root.render(
      <PainelBoundary>
        <QueryClientProvider client={queryClient}>
          <div className="hard-painel-interno hard-agencia-interna hard-agentes-interna">
            <App />
          </div>
        </QueryClientProvider>
      </PainelBoundary>,
    );
  },
  refresh() {
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  },
  unmount() {
    root?.unmount();
    root = null;
  },
};

(window as unknown as { HardPainel: typeof HardPainel }).HardPainel = HardPainel;
