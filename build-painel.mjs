/* Compila o painel INTERNO inteiro para o externo (v4.0, 30/12/2026,
   liberação de Hard: "Já sobe tudo até aqui para o externo").

   Fonte única: client/src/App.tsx do painel interno (Agência abrindo
   no login + Hoje, Pautas, Agentes, Calendário, Estatísticas e
   Boletim), compilado exatamente como está — nunca reconstruído nem
   editado à mão no externo. As únicas trocas são de camada:
     - ./api (ações do servidor interno) -> src/apiExterna.ts
       (mesmas chamadas, lendo/gravando no Supabase atrás do login);
     - @hatch/space-sdk/client -> src/shim-client.tsx (só o
       SafeAreaTopScrim, margem do aparelho que não existe no
       navegador da equipe).
   O PdfViewer e o macro de campos são os reais do SDK interno.
   Saída: js/interno.js + css/interno.css (assets embutidos como
   data URL, porque o conector GitHub só publica texto).

   Uso:  bun build-painel.mjs        (nesta pasta)
   Depois: check-up local e só publicar com liberação de Hard,
   atualizando o cache-busting (?v=) no index.html. */
import { rmSync, renameSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const interno = join(here, "../../../ts-spaces/painel-de-pautas-hard");
const entry = join(here, "src/entry.tsx");
const tailwind = (await import(join(interno, "node_modules/bun-plugin-tailwind/index.js"))).default;

/* O macro de campos (@hatch/space-sdk/fields) lê server/src/actions.ts
   a partir do cwd — o build roda da raiz do painel interno. */
process.chdir(interno);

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

/* Troca de camada de dados: o App.tsx importa "./api"; no externo
   quem responde é o adaptador do Supabase. */
const externoLayer = {
  name: "externo-layer",
  setup(build) {
    build.onResolve({ filter: /^\.\/api$/ }, () => ({ path: join(here, "src/apiExterna.ts") }));
    build.onResolve({ filter: /^@hatch\/space-sdk\/client$/ }, () => ({ path: join(here, "src/shim-client.tsx") }));
    /* Pedaços sob demanda (PDF e cena 3D) para o bundle caber na
       publicação: mesmos componentes reais, arquivos separados. */
    build.onResolve({ filter: /^@hatch\/space-sdk\/pdf$/ }, (args) =>
      args.importer.endsWith("shim-pdf.tsx")
        ? { path: Bun.resolveSync(args.path, join(interno, "client/src")) }
        : { path: join(here, "src/shim-pdf.tsx") });
    build.onResolve({ filter: /^\.\/Agencia3D$/ }, () => ({ path: join(here, "src/shim-agencia3d.tsx") }));
    /* A entrada mora fora do painel interno: pacotes nus resolvem no
       node_modules dele (mesmas versões que o interno roda). */
    build.onResolve({ filter: /^(react|react-dom|@tanstack\/react-query)(\/.*)?$/ }, (args) => ({
      path: Bun.resolveSync(args.path, join(interno, "client/src")),
    }));
  },
};

const assetsDir = join(here, "js/assets-agencia");
if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true });

const result = await Bun.build({
  entrypoints: [entry],
  outdir: join(here, "js"),
  naming: {
    entry: "interno.[ext]",
    chunk: "interno-[name]-[hash].[ext]",
    asset: "assets-agencia/[name]-[hash].[ext]",
  },
  publicPath: "js/",
  target: "browser",
  format: "esm",
  splitting: true,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [externoLayer, tailwind, embedAssets],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const cssOut = join(here, "js/interno.css");
if (existsSync(cssOut)) renameSync(cssOut, join(here, "css/interno.css"));

for (const out of result.outputs) {
  console.log(out.path.replace(here + "/", ""), `${Math.round(out.size / 1024)} KB`);
}
console.log("Painel interno inteiro compilado para o externo.");
