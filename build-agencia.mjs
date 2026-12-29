/* Compila a Agência e a aba Agentes do painel INTERNO para o
   externo — transplante de código real, sem reconstrução (decisão
   de Hard em 29/12/2026: "exatamente o que temos aqui lá").

   Fonte única: client/src/AgenciaScreen.tsx (+ Agencia3D, agencyChat,
   agencyAlerts, assets e áudios) e client/src/AgentesScreen.tsx
   (crachás com os funcionários corretos) do painel interno, via
   client/src/agenciaExternaEntry.tsx (só o adaptador de dados do
   Supabase para o formato interno e o adaptador do conselho para o
   motor local js/agentes-motor.js). Saída:
     js/interno.js   (React + Three.js + telas, minificado)
     css/interno.css (Tailwind das telas + regras da Agência/Agentes)

   Uso:  bun build-agencia.mjs        (nesta pasta)
   Depois: testar local e só publicar com liberação de Hard,
   atualizando o cache-busting (?v=) no index.html. */
import { rmSync, renameSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const interno = join(here, "../../../ts-spaces/painel-de-pautas-hard");
const entry = join(interno, "client/src/agenciaExternaEntry.tsx");
const tailwind = (await import(join(interno, "node_modules/bun-plugin-tailwind/index.js"))).default;


/* Assets embutidos como data URL: o conector GitHub só publica
   texto, binário solto não sobe — bundle autossuficiente. */
const mime = { mp3: "audio/mpeg", webp: "image/webp", png: "image/png" };
const embedAssets = {
  name: "embed-assets",
  setup(build) {
    build.onLoad({ filter: /\.(mp3|webp|png)$/ }, (args) => {
      const ext = args.path.split(".").pop();
      const b64 = readFileSync(args.path).toString("base64");
      return { contents: `export default "data:${mime[ext]};base64,${b64}";`, loader: "js" };
    });
  },
};

const assetsDir = join(here, "js/assets-agencia");
if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true });

const result = await Bun.build({
  entrypoints: [entry],
  outdir: join(here, "js"),
  naming: {
    entry: "interno.[ext]",
    asset: "assets-agencia/[name]-[hash].[ext]",
  },
  /* URLs dos assets relativos à página (/painel/), não ao script. */
  publicPath: "js/",
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind, embedAssets],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

/* O CSS sai ao lado do JS; a casa dele é css/. */
const cssOut = join(here, "js/interno.css");
if (existsSync(cssOut)) renameSync(cssOut, join(here, "css/interno.css"));

for (const out of result.outputs) {
  console.log(out.path.replace(here + "/", ""), `${Math.round(out.size / 1024)} KB`);
}
console.log("Agência + Agentes internos compilados para o externo.");
